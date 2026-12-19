const IPProviders = (() => {
  const names = { abuse: 'AbuseIPDB', spur: 'Spur' };
  const clean = (value) => IPReport.clean(value).slice(0, 180);
  const list = (a) => (Array.isArray(a) ? a.map(clean).filter(Boolean).join(', ') : '');
  const rows = (entries) => entries.map(([k, v]) => [k, clean(v)]).filter(([, v]) => v);
  function normalize(id, ip, body) {
    if (id === 'abuse') {
      const d = body?.data;
      if (
        IPLoopup.parse(d?.ipAddress) !== ip ||
        !Number.isInteger(d.abuseConfidenceScore) ||
        d.abuseConfidenceScore < 0 ||
        d.abuseConfidenceScore > 100 ||
        !Number.isInteger(d.totalReports)
      )
        return null;
      let last = '';
      if (d.lastReportedAt && Number.isFinite(Date.parse(d.lastReportedAt)))
        last = new Date(d.lastReportedAt).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
      return {
        score: d.abuseConfidenceScore,
        whitelisted: d.isWhitelisted === true,
        tor: d.isTor === true,
        totalReports: d.totalReports,
        reports: IPReport.recentReports(d.reports),
        profile: {
          isp: IPReport.clean(d.isp),
          usage: IPReport.clean(d.usageType),
          asn: IPReport.asn(d.asn),
          hostnames: IPReport.list(d.hostnames),
          domain: IPReport.clean(d.domain),
          country: IPReport.country(d.countryCode, d.countryName),
          city: IPReport.city(d.city, d.state),
        },
        rows: rows([
          [
            'Reports (90d)',
            d.totalReports +
              (Number.isInteger(d.numDistinctUsers)
                ? ' from ' +
                  d.numDistinctUsers +
                  ' reporter' +
                  (d.numDistinctUsers === 1 ? '' : 's')
                : ''),
          ],
          ['Last report', last],
        ]),
      };
    }
    if (IPLoopup.parse(body?.ip) !== ip) return null;
    const tunnels = Array.isArray(body.tunnels)
      ? body.tunnels.map((t) =>
          [t?.operator, t?.type, t?.anonymous === true ? 'anonymous' : '']
            .map(clean)
            .filter(Boolean)
            .join(' / '),
        )
      : [];
    const data = rows([
      [
        'Network',
        [IPReport.asn(body.as?.number), clean(body.as?.organization) || clean(body.organization)]
          .filter(Boolean)
          .join(' · '),
      ],
      [
        'Location',
        [
          IPReport.city(body.location?.city, body.location?.state),
          IPReport.country(body.location?.country),
        ]
          .filter(Boolean)
          .join(', '),
      ],
      ['Infrastructure', body.infrastructure],
      ['Tunnels', list(tunnels) || (Array.isArray(body.tunnels) && !body.tunnels.length ? 'None listed' : '')],
      ['Risks', list(body.risks)],
      ['Client proxies', list(body.client?.proxies)],
      ['Services', list(body.services)],
    ]);
    return data.length
      ? {
          rows: data,
          profile: {
            asn: IPReport.asn(body.as?.number),
            country: IPReport.country(body.location?.country),
            city: IPReport.city(body.location?.city, body.location?.state),
          },
        }
      : null;
  }
  async function request(id, ip, key) {
    const abuse = id === 'abuse';
    const url = abuse
      ? 'https://api.abuseipdb.com/api/v2/check?maxAgeInDays=90&verbose=true&ipAddress=' + encodeURIComponent(ip)
      : 'https://api.spur.us/v2/context/' + ip;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const res = await fetch(url, {
        headers: { Accept: 'application/json', [abuse ? 'Key' : 'Token']: key },
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        cache: 'no-store',
        redirect: 'error',
        signal: controller.signal,
      });
      if (!res.ok) {
        const error =
          {
            400: 'Invalid request',
            401: 'Check your API key',
            403: 'Check your key or plan',
            404: 'No record returned',
            422: 'Address rejected',
            429: 'Rate limit reached. Try later.',
          }[res.status] || 'Provider unavailable';
        return { error: error + ' (' + res.status + ')', limited: res.status === 429 };
      }
      return normalize(id, ip, await res.json()) || { error: 'Unexpected response' };
    } catch (e) {
      return {
        error: controller.signal.aborted
          ? 'Request timed out'
          : 'Request failed. Check connectivity and site permissions.',
      };
    } finally {
      clearTimeout(timer);
    }
  }
  // The event page can sleep. Keep successful lookups in session storage, separate from credentials.
  const pending = new Map();
  let queue = Promise.resolve();
  function serial(fn) {
    const next = queue.then(fn);
    queue = next.catch(() => {});
    return next;
  }
  async function one(id, ip, config) {
    const k = [id === 'abuse' ? 'v3' : 'v2', config.rev, id, ip].join('/');
    if (pending.has(k)) return pending.get(k);
    const task = (async () => {
      const { cache = {}, wait = {} } = await browser.storage.session.get(['cache', 'wait']);
      const old = cache[k];
      if (old && old.time + 900000 > Date.now()) return { ...old, cached: true };
      if (wait[id] > Date.now())
        return { name: names[id], error: 'Rate limit reached. Try later.' };
      const data = { ...(await request(id, ip, config[id])), time: Date.now(), name: names[id] };
      if (!data.error || data.limited)
        await serial(async () => {
          if ((await browser.storage.local.get('config')).config?.rev !== config.rev) return;
          const { cache = {}, wait = {} } = await browser.storage.session.get(['cache', 'wait']);
          if (data.limited) wait[id] = Date.now() + 60000;
          else cache[k] = data;
          const kept = Object.entries(cache)
            .filter(([, v]) => v.time + 900000 > Date.now())
            .slice(-200);
          await browser.storage.session.set({ cache: Object.fromEntries(kept), wait });
        });
      return data;
    })();
    pending.set(k, task);
    try {
      return await task;
    } finally {
      pending.delete(k);
    }
  }
  async function lookup(input) {
    const ip = IPLoopup.parse(input);
    if (!ip || !IPLoopup.isPublic(ip)) return { local: true };
    const { config = {} } = await browser.storage.local.get('config');
    const ids = Object.keys(names).filter((id) => config[id] && config[id + 'On']);
    if (!ids.length) return { setup: true };
    return { results: await Promise.all(ids.map((id) => one(id, ip, config))) };
  }
  return { lookup, clear: () => serial(() => browser.storage.session.remove(['cache', 'wait'])) };
})();
