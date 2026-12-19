// Run with node --test test/core.cjs. No browser, network, API key or dependency needed.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const read = (name) => fs.readFileSync(__dirname + '/../extension/' + name + '.js', 'utf8');
const ip = vm.runInNewContext(read('ip') + ';IPLoopup', { URL });
test('single addresses, defanged text, mapped IPv4, ports, labels and surrounding punctuation', () => {
  for (const [s, expected] of [
    ['8[.]8[.]8[.]8', '8.8.8.8'],
    ['10.0.0.2:53', '10.0.0.2'],
    ['[2606:4700::1111]:443', '2606:4700::1111'],
    ['::ffff:8.8.8.8', '8.8.8.8'],
    ['::ffff:0a00:0001', '10.0.0.1'],
    ['[::1]', '::1'],
    ['src:8.8.8.8:53', '8.8.8.8'],
    ['https://1.1.1.1:443/', '1.1.1.1'],
    ['2001:0DB8:0000::F.', '2001:db8::f'],
    ['source=1.1.1.1,', '1.1.1.1'],
  ])
    assert.equal(ip.candidates(s)[0]?.ip, expected, s);
  assert.equal(ip.candidates('[1.1.1.1,8.8.8.8]').length, 2);
  for (const s of [
    '256.8.8.8',
    '001.8.8.8',
    '10.0.0.1.8.8.8.8',
    '8.8.8.8:78901',
    '8.8.8.8.evil',
    'v8.8.8.8',
    'foo',
    'a::b::c',
    'fe80::1%eth0',
  ])
    assert.equal(ip.candidates(s).length, 0, s);
});
test('local policy', () => {
  for (const s of [
    '10.0.0.1',
    '127.0.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '0.1.2.3',
    '100.64.0.1',
    '169.254.169.254',
    '192.0.2.4',
    '198.51.100.10',
    '198.19.1.2',
    '203.0.113.1',
    '224.0.0.1',
    '255.255.255.255',
    '::1',
    '::',
    '::ffff:10.1.2.3',
    '::ffff:7f00:1',
    'fe80::2',
    'fd00::1',
    'fc00::1',
    'ff02::1',
    '2001:db8::3',
    '3fff:1::5',
    '2002:a00:1::',
  ])
    assert.equal(ip.isPublic(ip.parse(s)), false, s);
  for (const s of ['8.8.8.8', '172.32.1.2', '2606:4700:4700::1111', '2001:4860:4860::8888'])
    assert.equal(ip.isPublic(ip.parse(s)), true, s);
});
function harness(abuseDetails = {}) {
  let now = 100000;
  const requests = [],
    store = {},
    config = { rev: '1', abuseOn: true, abuse: 'A', spur: 'B', spurOn: true };
  const browser = {
    storage: {
      local: { get: async () => ({ config }) },
      session: {
        get: async () => structuredClone(store),
        set: async (x) => Object.assign(store, structuredClone(x)),
        remove: async (keys) => keys.forEach((k) => delete store[k]),
      },
    },
  };
  const fetch = async (url, init) => {
    requests.push({ url, init });
    const abuse = url.startsWith('https://api.abuseipdb.com/');
    const ip = abuse ? new URL(url).searchParams.get('ipAddress') : url.split('/').pop();
    if (ip === '9.9.9.9' && !abuse) return { ok: false, status: 429 };
    if (ip === '1.0.0.1') return { ok: false, status: 401 };
    if (ip === '4.2.2.2') throw Error('simulated offline');
    return {
      ok: true,
      json: async () =>
        abuse
          ? { data: { ipAddress: ip, abuseConfidenceScore: 0, totalReports: 0, ...abuseDetails } }
          : { ip, as: { number: 64512 }, tunnels: [] },
    };
  };
  const api = vm.runInNewContext(
    read('ip') + '\n' + read('report') + '\n' + read('providers') + ';IPProviders',
    {
      URL,
      browser,
      fetch,
      AbortController,
      setTimeout,
      clearTimeout,
      Date: class extends Date {
        static now() {
          return now;
        }
      },
    },
  );
  return {
    requests,
    config,
    api,
    advance: (ms) => {
      now += ms;
    },
  };
}
test('no requests for blocked IPs or missing keys', async () => {
  const { api, requests, config } = harness();
  for (const s of ['::ffff:192.168.1.10', 'localhost', '1.2.3.4?secret', 'fd00::34', '192.0.2.1'])
    assert.equal((await api.lookup(s)).local, true);
  config.abuse = '';
  config.spurOn = false;
  assert.equal((await api.lookup('8.8.8.8')).setup, true);
  assert.equal(requests.length, 0);
});
test('coalesced calls, exact headers, 15 minute TTL, cache clear and opt-out', async () => {
  const { api, requests, config, advance } = harness();
  const check = () => api.lookup('2606:4700:4700::1111');
  await Promise.all([check(), check(), check()]);
  assert.equal(requests.length, 2);
  assert.equal(requests[0].init.headers.Key, 'A');
  assert.equal(requests[0].init.headers.Token, undefined);
  assert.equal(requests[1].init.headers.Token, 'B');
  assert.equal(requests[1].init.headers.Key, undefined);
  assert.equal(
    requests[0].url,
    'https://api.abuseipdb.com/api/v2/check?maxAgeInDays=90&verbose=true&ipAddress=2606%3A4700%3A4700%3A%3A1111',
  );
  assert.equal(requests[1].url, 'https://api.spur.us/v2/context/2606:4700:4700::1111');
  advance(899999);
  assert.ok((await check()).results.every((r) => r.cached));
  assert.equal(requests.length, 2);
  advance(1);
  await check();
  assert.equal(requests.length, 4);
  await api.clear();
  config.spurOn = false;
  await check();
  assert.equal(requests.length, 5);
});
test('authentication errors, network failure, one-provider rate limit and recovery', async () => {
  const { api, requests, advance } = harness();
  assert.match((await api.lookup('1.0.0.1')).results[0].error, /401/);
  assert.match((await api.lookup('4.2.2.2')).results[1].error, /failed/);
  const { results } = await api.lookup('9.9.9.9');
  assert.equal(results[0].score, 0);
  assert.match(results[1].error, /429/);
  await api.lookup('9.9.9.9');
  assert.equal(requests.length, 6);
  advance(61000);
  await api.lookup('9.9.9.9');
  assert.equal(requests.length, 7);
});

const report = vm.runInNewContext(read('report') + ';IPReport', { Intl });
const sampleIP = '34.67.187.248';
const abuseURL =
  'https://www.abuseipdb.com/check/34.67.187.248?utm_source=abuseipdb&utm_medium=copy-summary&utm_content=summary';
const exampleProfile = {
  isp: 'Google LLC',
  usage: 'Data Center/Web Hosting/Transit',
  asn: 'AS396982',
  hostnames: '248.187.67.34.bc.googleusercontent.com',
  domain: 'google.com',
  country: 'United States of America',
  city: 'Council Bluffs, Iowa',
};
const exampleCopy = [
  'IP: 34.67.187.248',
  'Abuse Confidence Score: 50%',
  'ISP: Google LLC',
  'Usage Type: Data Center/Web Hosting/Transit',
  'ASN: AS396982',
  'Hostname(s): 248.187.67.34.bc.googleusercontent.com',
  'Domain Name: google.com',
  'Country: United States of America',
  'City: Council Bluffs, Iowa',
  'Source: ' + abuseURL,
].join('\n');
test('exact requested clipboard format when fields are present', () => {
  assert.equal(
    report.summary(sampleIP, [{ name: 'AbuseIPDB', score: 50, profile: exampleProfile }]),
    exampleCopy,
  );
});
test('documented API response with missing ASN and city', () => {
  const profile = { ...exampleProfile, asn: '', city: '' };
  assert.equal(
    report.summary(sampleIP, [{ name: 'AbuseIPDB', score: 50, profile }]),
    exampleCopy.replace('ASN: AS396982\n', '').replace('City: Council Bluffs, Iowa\n', ''),
  );
});
test('Spur enrichment is cited and does not change field order', () => {
  const abuse = { name: 'AbuseIPDB', score: 50, profile: { ...exampleProfile, asn: '', city: '' } };
  const spur = {
    name: 'Spur',
    profile: { asn: 'AS396982', city: 'Council Bluffs, Iowa', country: 'United States of America' },
    rows: [['Tunnels', 'None listed']],
  };
  assert.equal(
    report.summary(sampleIP, [abuse, spur]),
    exampleCopy + ' | https://spur.us/context/' + sampleIP,
  );
  assert.deepEqual([...report.fields([abuse, spur]).fromSpur], ['asn', 'city']);
  assert.equal(
    report.spurSummary(sampleIP, spur),
    'IP: ' + sampleIP + '\nTunnels: None listed\nSource: https://spur.us/context/' + sampleIP,
  );
});
test('zero score stays visible; empty hostnames and unavailable fields are omitted', () => {
  assert.equal(
    report.summary(sampleIP, [{ name: 'AbuseIPDB', score: 0, profile: { hostnamesKnown: true, hostnames: '' } }]),
    'IP: ' + sampleIP + '\nAbuse Confidence Score: 0%\nSource: ' + abuseURL,
  );
  const result = report.summary(sampleIP, [
    { name: 'AbuseIPDB', error: '429' },
    { name: 'Spur', profile: { asn: 'AS1234' } },
  ]);
  assert.equal(result, 'IP: ' + sampleIP + '\nASN: AS1234\nSource: https://spur.us/context/' + sampleIP);
  assert.match(result, /Source: https:\/\/spur.us\/context\//);
  assert.equal(report.summary(sampleIP, [{ name: 'AbuseIPDB', error: '429' }]), '');
  assert.equal(report.country('US'), 'United States of America');
  assert.equal(report.country('GB'), 'United Kingdom');
  assert.equal(report.city('London', 'England'), 'London, England');
  assert.equal(report.city('', 'England'), '');
});
test('blank and placeholder values are hidden and do not interfere with Spur fallback', () => {
  const abuse = {
    name: 'AbuseIPDB', score: 0,
    profile: { isp: 'Unavailable', usage: ' N/A ', asn: 'Unknown', hostnames: '', country: '  ', city: null, domain: '-' },
  };
  const spur = {
    name: 'Spur', profile: { asn: 'AS64496', country: 'United Kingdom', city: 'Unknown' },
    rows: [['Infrastructure', 'Unknown'], ['Risk', 'Unavailable'], ['Network', 'AS64496'], ['Tunnels', 'None listed'], ['Count', 0]],
  };
  assert.equal(report.summary(sampleIP, [abuse, spur]), [
    'IP: ' + sampleIP,
    'Abuse Confidence Score: 0%',
    'ASN: AS64496',
    'Country: United Kingdom',
    'Source: ' + abuseURL + ' | https://spur.us/context/' + sampleIP,
  ].join('\n'));
  assert.equal(report.spurSummary(sampleIP, spur), [
    'IP: ' + sampleIP, 'Network: AS64496', 'Tunnels: None listed', 'Count: 0', 'Source: https://spur.us/context/' + sampleIP,
  ].join('\n'));
  assert.equal(report.list(['', 'Unknown', 'host.example.com', null]), 'host.example.com');
});
test('verbose check retains positive flags and ten newest reports without another call', async () => {
  const reports = Array.from({ length: 12 }, (_, i) => ({
    reportedAt: new Date(Date.UTC(2026, 11, i + 1)).toISOString(),
    reporterId: i + 1,
    reporterCountryCode: 'US',
    reporterCountryName: 'United States',
    categories: [18, 22, 18, 123],
    comment: '<script>literal text</script>\u202e\n' + 'x'.repeat(1024),
  }));
  reports.push({ reportedAt: 'invalid', reporterId: 500 });
  const { api, requests, config } = harness({
    isWhitelisted: true, isTor: true, totalReports: 12, reports,
    countryName: 'United States', countryCode: 'US',
  });
  config.spurOn = false;
  const first = (await api.lookup('8.8.8.8')).results[0];
  assert.equal(first.whitelisted, true);
  assert.equal(first.tor, true);
  assert.equal(first.totalReports, 12);
  assert.equal(first.profile.country, 'United States of America');
  assert.equal(first.reports.length, 10);
  assert.equal(first.reports[0].reporterId, 12);
  assert.equal(first.reports.at(-1).reporterId, 3);
  assert.deepEqual([...first.reports[0].categories], ['Brute-Force', 'SSH', 'Category #123']);
  assert.equal(first.reports[0].country, 'United States of America');
  assert.match(first.reports[0].comment, /^<script>literal text<\/script>/);
  assert.equal(first.reports[0].comment.length, 1024);
  assert.ok(!first.reports[0].comment.includes('\u202e'));
  assert.equal((await api.lookup('8.8.8.8')).results[0].cached, true);
  assert.equal(requests.length, 1);
  assert.equal(new URL(requests[0].url).searchParams.get('verbose'), 'true');
});
test('absent reports and non-true whitelist or Tor flags are not fabricated', async () => {
  const { api, config } = harness({ isWhitelisted: null, isTor: 'true' });
  config.spurOn = false;
  const p = (await api.lookup('8.8.8.8')).results[0];
  assert.equal(p.whitelisted, false);
  assert.equal(p.tor, false);
  assert.equal(p.reports.length, 0);
  const sparse = report.recentReports([{ reportedAt: '2026-12-18T12:30:00Z' }])[0];
  assert.equal(sparse.reporterId, null);
  assert.equal(sparse.categories.length, 0);
  assert.equal(sparse.country, '');
  assert.equal(sparse.comment, '');
});
