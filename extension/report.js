// Shared formatting for the lookup card and plain-text clipboard.
const IPReport = (() => {
  const clean = (v) => {
    if (typeof v !== 'string' && typeof v !== 'number') return '';
    const value = String(v)
      .replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, ' ')
      .trim()
      .slice(0, 500);
    return /^(?:unavailable|not available|unknown|n\/?a|null|undefined|[-–—])$/i.test(value)
      ? ''
      : value;
  };
  // Hide missing values, not genuine zeroes or explicit negative results.
  const visibleRows = (rows = []) =>
    rows.map(([label, value]) => [label, clean(value)]).filter(([, value]) => value !== '');
  const list = (v) => {
    if (!Array.isArray(v)) return '';
    return clean(v.map(clean).filter(Boolean).join(', '));
  };
  function country(code, name) {
    if (clean(name)) return clean(name);
    const c = clean(code).toUpperCase();
    if (c === 'US') return 'United States of America';
    if (!/^[A-Z]{2}$/.test(c) || c === 'ZZ') return '';
    try {
      return new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' }).of(c) || c;
    } catch {
      return c;
    }
  }
  function asn(value) {
    const n = clean(value).match(/^(?:AS)?(\d+)$/i);
    return n && +n[1] > 0 && +n[1] <= 4294967295 ? 'AS' + n[1] : '';
  }
  function city(value, state) {
    const c = clean(value),
      s = clean(state);
    return c ? [c, s && s !== c ? s : ''].filter(Boolean).join(', ') : '';
  }
  const abuseURL = (ip) =>
    'https://www.abuseipdb.com/check/' +
    ip +
    '?utm_source=abuseipdb&utm_medium=copy-summary&utm_content=summary';
  const spurURL = (ip) => 'https://spur.us/context/' + ip;
  function successful(results, name) {
    return results.find((p) => p.name === name && !p.error);
  }
  function fields(results) {
    const abuse = successful(results, 'AbuseIPDB'),
      spur = successful(results, 'Spur');
    if (!abuse && !spur) return null;
    const a = abuse?.profile || {},
      s = spur?.profile || {};
    const fromSpur = new Set();
    const pick = (key, fallback) => {
      if (clean(a[key])) return clean(a[key]);
      if (clean(fallback)) {
        fromSpur.add(key);
        return clean(fallback);
      }
      return '';
    };
    return {
      abuse,
      spur,
      fromSpur,
      rows: visibleRows([
        ['Abuse Confidence Score', Number.isInteger(abuse?.score) ? abuse.score + '%' : ''],
        ['ISP', pick('isp', '')],
        ['Usage Type', pick('usage', '')],
        ['ASN', pick('asn', s.asn)],
        ['Hostname(s)', a.hostnames],
        ['Domain Name', pick('domain', '')],
        ['Country', pick('country', s.country)],
        ['City', pick('city', s.city)],
      ]),
    };
  }
  function summary(ip, results) {
    const f = fields(results);
    if (!f) return '';
    const urls = [];
    if (f.abuse) urls.push(abuseURL(ip));
    if (f.spur && (!f.abuse || f.fromSpur.size)) urls.push(spurURL(ip));
    return [
      'IP: ' + ip,
      ...f.rows.map(([label, value]) => label + ': ' + value),
      'Source: ' + urls.join(' | '),
    ].join('\n');
  }
  function spurSummary(ip, spur) {
    if (!spur || spur.error) return '';
    return [
      'IP: ' + ip,
      ...visibleRows(spur.rows).map(([label, value]) => label + ': ' + value),
      'Source: ' + spurURL(ip),
    ].join('\n');
  }
  return { clean, visibleRows, list, country, asn, city, abuseURL, spurURL, fields, summary, spurSummary };
})();
