(() => {
  'use strict';
  const send = (m) => browser.runtime.sendMessage(m);
  let point,
    card,
    shortcut = 'Ctrl+Space',
    theme = 'auto';
  browser.storage.local.get(['shortcut', 'theme']).then((r) => {
    if (r.shortcut) shortcut = r.shortcut;
    if (['auto', 'light', 'dark'].includes(r.theme)) theme = r.theme;
  });
  browser.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.shortcut) shortcut = changes.shortcut.newValue || 'Ctrl+Space';
    if (area === 'local' && changes.theme) {
      theme = ['light', 'dark'].includes(changes.theme.newValue) ? changes.theme.newValue : 'auto';
      if (card) card.panel.dataset.theme = theme;
    }
  });
  // Pointer events only record coordinates in this frame. No DOM scan or API call.
  window.addEventListener(
    'mousemove',
    (e) => {
      if (e.isTrusted) point = { x: e.clientX, y: e.clientY };
    },
    { capture: true, passive: true },
  );
  window.addEventListener(
    'mouseout',
    (e) => {
      if (e.isTrusted && !e.relatedTarget) point = null;
    },
    true,
  );
  window.addEventListener('pagehide', () => {
    point = null;
    close();
  });
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (card && e.isTrusted && !e.composedPath().includes(card.host)) close();
    },
    true,
  );
  function close() {
    if (card) {
      clearTimeout(card.timer);
      card.host.remove();
      card = null;
    }
  }
  function command(e) {
    if (e.metaKey || e.isComposing) return '';
    if (e.key === 'Escape') return 'close';
    if (!e.shiftKey && !e.ctrlKey && e.altKey) {
      if (e.code === 'KeyC') return 'summary';
      if (e.code === 'KeyX') return 'address';
      if (e.code === 'KeyQ' && shortcut === 'Alt+Q') return 'lookup';
    }
    if (
      e.code === 'Space' &&
      e.ctrlKey &&
      !e.altKey &&
      shortcut === (e.shiftKey ? 'Ctrl+Shift+Space' : 'Ctrl+Space')
    )
      return 'lookup';
    return '';
  }
  window.addEventListener(
    'keydown',
    (e) => {
      if (!e.isTrusted) return;
      const cmd = command(e);
      if (!cmd) return;
      if (cmd === 'lookup' || card) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
      if (e.repeat) return;
      if (window === window.top && !window.frames.length) receive({ command: cmd });
      else send({ type: 'shortcut', command: cmd }).catch(() => {});
    },
    true,
  );
  browser.runtime.onMessage.addListener(receive);
  function receive({ command: cmd }) {
    if (cmd === 'close') {
      close();
      return;
    }
    if (cmd === 'address' || cmd === 'summary') {
      if (card) copy(card, cmd);
      return;
    }
    if (cmd !== 'lookup') return;
    if (
      !point ||
      (window !== window.top &&
        document.compatMode === 'CSS1Compat' &&
        !document.documentElement?.matches(':hover'))
    ) {
      close();
      if (!point && document.hasFocus() && !window.frames.length) {
        const sel = selected();
        if (sel) show(sel.ip, sel.point);
      }
      return;
    }
    const { x, y } = point;
    const target = document.elementFromPoint(x, y);
    if (!target || /^(IFRAME|FRAME)$/.test(target.tagName)) {
      close();
      return;
    }
    if (card && target === card.host) return;
    close();
    const ip = atPoint(x, y, target);
    show(ip, point);
  }
  function inside(rect, x, y) {
    return x >= rect.left - 0.5 && x <= rect.right + 0.5 && y >= rect.top && y <= rect.bottom;
  }
  function selected() {
    const s = window.getSelection();
    if (!s || s.isCollapsed || !s.rangeCount) return;
    const ip = IPLens.parse(s.toString().trim());
    if (!ip) return;
    const rect = s.getRangeAt(0).getBoundingClientRect();
    return { ip, rect, point: { x: rect.left, y: rect.bottom } };
  }
  function atPoint(x, y, target) {
    if (target.closest('input,textarea,select,[contenteditable="true"]')) return null;
    const sel = selected();
    if (sel && inside(sel.rect, x, y)) return sel.ip;
    const caret = document.caretPositionFromPoint(x, y);
    const node = caret?.offsetNode;
    if (!node || node.nodeType !== Node.TEXT_NODE || !target.contains(node)) return null;
    const offset = caret.offset;
    const start = Math.max(0, offset - 120);
    const text = node.data.slice(start, offset + 120);
    for (const token of IPLens.candidates(text)) {
      if (offset < start + token.start || offset > start + token.end) continue;
      const range = document.createRange();
      range.setStart(node, start + token.start);
      range.setEnd(node, start + token.end);
      if ([...range.getClientRects()].some((r) => inside(r, x, y))) return token.ip;
    }
    return null;
  }
  const css = `
    *{box-sizing:border-box}
    .panel{
      --bg:#fff;--text:#242424;--muted:#666;--border:#aaa;--line:#dedede;
      --surface:#f3f3f3;--hover:#e7e7e7;--danger:#a42222;--warn:#945b08;--low:#276737;
      color-scheme:light;background:var(--bg);color:var(--text);border:1px solid var(--border);
      border-radius:4px;box-shadow:0 2px 9px #0003;font:13px/1.4 system-ui,sans-serif;
      width:min(365px,calc(100vw - 20px));max-height:calc(100vh - 20px);
      overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;text-align:left;direction:ltr;user-select:text}
    @media (prefers-color-scheme:dark){
      .panel:not([data-theme="light"]){
        --bg:#272727;--text:#e5e5e5;--muted:#aaa;--border:#737373;--line:#494949;
        --surface:#303030;--hover:#414141;--danger:#ff9994;--warn:#f4ce92;--low:#9dd7a3;color-scheme:dark}
    }
    .panel[data-theme="dark"]{
      --bg:#272727;--text:#e5e5e5;--muted:#aaa;--border:#737373;--line:#494949;
      --surface:#303030;--hover:#414141;--danger:#ff9994;--warn:#f4ce92;--low:#9dd7a3;color-scheme:dark}
    header,footer,.head{display:flex;align-items:center;gap:6px}
    header{background:var(--surface);padding:6px 8px 6px 10px;border-bottom:1px solid var(--border)}
    .ipline{display:flex;align-items:center;flex-wrap:wrap;gap:4px 6px;min-width:0;flex:1}
    .ip{font:650 16px/1.35 ui-monospace,monospace;overflow-wrap:anywhere;min-width:0;max-width:100%}
    .tag{border:1px solid var(--border);border-radius:3px;background:var(--bg);color:var(--muted);
      padding:1px 4px;font:10px/1.4 system-ui,sans-serif;overflow-wrap:anywhere}
    .tag.warn{color:var(--warn)}
    .panel.has-reports{width:min(745px,calc(100vw - 20px))}
    .has-reports .body{display:grid;grid-template-columns:minmax(0,365px) minmax(0,1fr);align-items:start}
    main{min-width:0}
    .reports{min-width:0;border-left:1px solid var(--border);padding:8px 10px}
    .report-heading{display:flex;align-items:center;justify-content:space-between;gap:6px;margin:0 0 4px;font-size:12px;font-weight:650}
    .report-heading a{font-size:11px;font-weight:400;color:var(--text);text-decoration:underline}
    .report-count,.report-meta{font-size:11px;color:var(--muted)}
    .report-list{max-height:min(400px,55vh);overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;margin-top:4px}
    .report-item{padding:7px 2px 7px 0;overflow-wrap:anywhere}
    .report-item+.report-item{border-top:1px solid var(--line)}
    .report-meta{display:flex;flex-wrap:wrap;gap:2px 8px}
    .report-categories{display:flex;flex-wrap:wrap;gap:3px;margin:4px 0}
    .report-comment{font:12px/1.45 system-ui,sans-serif;white-space:pre-wrap;margin-top:4px;overflow-wrap:anywhere}
    @media(max-width:650px){
      .has-reports .body{display:block}
      .panel.has-reports{width:min(365px,calc(100vw - 20px))}
      .reports{border-left:0;border-top:1px solid var(--border)}
      .report-list{max-height:235px}
    }
    section{padding:8px 10px} section+section{border-top:1px solid var(--border)}
    .head{font-weight:650;margin:0 0 5px;font-size:12px}
    .stamp{margin-left:auto;font:11px system-ui,sans-serif;color:var(--muted)}
    .row{display:grid;grid-template-columns:134px minmax(0,1fr);gap:6px;padding:2px 0;overflow-wrap:anywhere}
    .label,.note{color:var(--muted)} .err{color:var(--danger)}
    .score{font-weight:700}.low{color:var(--low)}.warn{color:var(--warn)}.high{color:var(--danger)}
    .origin{font-size:10px;color:var(--muted);margin-left:3px}
    button{border:1px solid var(--border);cursor:pointer;font:12px/1.3 system-ui,sans-serif;
      color:var(--text);background:var(--surface);border-radius:3px;padding:4px 6px;white-space:nowrap}
    button:focus-visible{outline:2px solid currentColor;outline-offset:1px}
    button:hover{background:var(--hover)}button:disabled{opacity:.45;cursor:default}
    .icon,.small{border:1px solid transparent;background:transparent;color:var(--muted);padding:2px 5px}
    .icon{font:18px/1 system-ui}.small{font:11px/1.3 system-ui}
    .icon:hover,.small:hover{border-color:var(--border)}
    kbd{font:11px ui-monospace,monospace;color:var(--muted);margin-left:5px}
    footer{padding:6px 8px;border-top:1px solid var(--border);flex-wrap:wrap;
      background:var(--surface);position:sticky;bottom:0}
    .msg{margin-left:auto;color:var(--muted);font-size:11px;max-width:100%;overflow-wrap:anywhere}.msg:empty{display:none}
    @media(max-width:320px){.row{grid-template-columns:104px minmax(0,1fr)}}
  `;
  function add(parent, tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    parent.append(n);
    return n;
  }
  function button(parent, cls, text, tip, fn) {
    const el = add(parent, 'button', cls, text);
    el.type = 'button';
    el.title = tip;
    el.setAttribute('aria-label', tip);
    el.addEventListener('click', (e) => {
      if (e.isTrusted) fn();
    });
    return el;
  }
  function position(c) {
    const pad = 10,
      { width, height } = c.host.getBoundingClientRect(),
      { x, y } = c.pos;
    const top = y + 20 + height < innerHeight ? y + 20 : y - 18 - height;
    c.host.style.setProperty(
      'left',
      Math.max(pad, Math.min(innerWidth - width - pad, x + 12)) + 'px',
      'important',
    );
    c.host.style.setProperty(
      'top',
      Math.max(pad, Math.min(innerHeight - height - pad, top)) + 'px',
      'important',
    );
  }
  function utc(ms) {
    return new Date(ms).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
  }
  function row(section, label, value, cls = '', origin = '') {
    if (!IPReport.clean(value)) return;
    const r = add(section, 'div', 'row');
    const key = add(r, 'span', 'label', label);
    if (origin) add(key, 'small', 'origin', '(' + origin + ')');
    add(r, 'span', cls, value);
  }
  function headerTags(c, abuse) {
    const tag = (text, tip, cls = '') => {
      const el = add(c.ipline, 'span', 'tag ' + cls, text);
      el.title = tip;
    };
    if (abuse?.whitelisted === true)
      tag('Whitelisted', 'AbuseIPDB whitelist flag. This does not establish safety or identify a specific subnet.');
    if (abuse?.tor === true)
      tag('Tor exit', 'AbuseIPDB reports this address as a Tor exit node.', 'warn');
    if (c.ip?.includes(':') && IPLens.isPublic(c.ip))
      tag('IPv6 SLAAC note', 'General IPv6 caveat: privacy extensions may rotate addresses. SLAAC usage is not confirmed for this IP.');
  }
  function recentReports(c, abuse) {
    if (!abuse?.reports?.length) return;
    c.panel.classList.add('has-reports');
    const pane = add(c.body, 'aside', 'reports');
    pane.setAttribute('aria-label', 'Recent AbuseIPDB reports');
    const head = add(pane, 'div', 'report-heading');
    add(head, 'span', '', 'Recent abuse reports');
    const link = add(head, 'a', '', 'View all');
    link.href = IPReport.abuseURL(c.ip);
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.referrerPolicy = 'no-referrer';
    const count = abuse.reports.length;
    const total = Math.max(count, abuse.totalReports || 0);
    add(pane, 'div', 'report-count', count + ' of ' + total + ' · Last 90 days · User reports');
    const reportList = add(pane, 'div', 'report-list');
    reportList.tabIndex = 0;
    reportList.setAttribute('aria-label', 'Abuse report details');
    for (const report of abuse.reports) {
      const item = add(reportList, 'article', 'report-item');
      const meta = add(item, 'div', 'report-meta');
      add(meta, 'span', '', utc(report.time));
      const reporter = [report.reporterId != null ? 'Reporter #' + report.reporterId : '', report.country].filter(Boolean).join(' · ');
      if (reporter) add(meta, 'span', '', reporter);
      if (report.categories.length) {
        const categories = add(item, 'div', 'report-categories');
        for (const category of report.categories) add(categories, 'span', 'tag', category);
      }
      if (report.comment) add(item, 'div', 'report-comment', report.comment);
    }
  }
  function provider(c, p, fields) {
    const section = add(c.main, 'section');
    const head = add(section, 'div', 'head', p.name);
    if (p.error) {
      add(section, 'div', 'err', p.error);
      return;
    }
    const stamp = add(head, 'span', 'stamp', (p.cached ? 'Cached · ' : '') + utc(p.time).slice(11));
    stamp.title = utc(p.time);
    if (p.name === 'AbuseIPDB' && fields) {
      const cls = p.score >= 75 ? 'score high' : p.score > 0 ? 'score warn' : 'score low';
      for (const [label, value] of fields.rows) {
        const isScore = label === 'Abuse Confidence Score';
        const originKey = { ASN: 'asn', City: 'city', Country: 'country' }[label];
        row(
          section,
          isScore ? 'Abuse confidence' : label,
          value,
          isScore ? cls : '',
          fields.fromSpur.has(originKey) ? 'Spur' : '',
        );
      }
    }
    if (p.name === 'Spur') {
      c.spurReport = IPReport.spurSummary(c.ip, p);
      button(head, 'small', 'Copy', 'Copy Spur details', () => copy(c, 'spur'));
    }
    for (const [label, value] of p.rows) row(section, label, value);
  }
  async function copy(c, mode) {
    const value = mode === 'address' ? c.ip : mode === 'spur' ? c.spurReport : c.report;
    if (!value) return;
    let ok = false;
    try {
      ok = await send({ type: 'copy', text: value });
    } catch {}
    if (card !== c) return;
    c.msg.textContent = ok
      ? mode === 'address'
        ? 'IP copied'
        : mode === 'spur'
          ? 'Spur copied'
          : 'Summary copied'
      : 'Could not write to clipboard';
    clearTimeout(c.timer);
    c.timer = setTimeout(() => {
      c.msg.textContent = '';
    }, 1800);
    position(c);
  }
  async function show(ip, pos) {
    const host = document.createElement('div');
    host.style.cssText =
      'all:initial!important;display:block!important;position:fixed!important;z-index:2147483647!important;top:0!important;left:0!important;width:max-content!important;height:auto!important;visibility:visible!important;pointer-events:auto!important;';
    const root = host.attachShadow({ mode: 'closed' });
    add(root, 'style', '', css);
    const panel = add(root, 'div', 'panel');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'IP Lens');
    panel.dataset.theme = theme;
    const header = add(panel, 'header');
    const ipline = add(header, 'div', 'ipline');
    add(ipline, 'div', 'ip', ip || 'IP Lens');
    const settings = async () => {
      try {
        if (await send({ type: 'settings' })) return;
      } catch {}
      if (card === c && c.msg) c.msg.textContent = 'Open IP Lens from the Firefox toolbar.';
    };
    button(header, 'icon', '⚙', 'Settings', settings);
    button(header, 'icon', '×', 'Close (Esc)', close);
    const body = add(panel, 'div', 'body'),
      main = add(body, 'main'),
      c = (card = { host, ip, main, pos, panel, body, ipline });
    document.documentElement.append(host);
    const note = add(
      main,
      'section',
      'note',
      ip
        ? 'Checking reputation…'
        : 'Point at an IP, or select the address and keep the pointer over it.',
    );
    if (!ip) {
      position(c);
      c.timer = setTimeout(() => {
        if (card === c) close();
      }, 2800);
      return;
    }
    const footer = add(panel, 'footer');
    const summary = button(footer, '', 'Copy summary', 'Copy summary', () => copy(c, 'summary'));
    add(summary, 'kbd', '', 'Alt+C');
    summary.disabled = true;
    add(
      button(footer, '', 'Copy IP', 'Copy IP', () => copy(c, 'address')),
      'kbd',
      '',
      'Alt+X',
    );
    c.msg = add(footer, 'div', 'msg');
    c.msg.setAttribute('role', 'status');
    position(c);
    try {
      const result = IPLens.isPublic(ip) ? await send({ type: 'lookup', ip }) : { local: true };
      if (card !== c) return;
      if (result.local) {
        note.textContent = 'Private, reserved or unsupported range. No request sent.';
        c.report = 'IP: ' + ip + '\nStatus: ' + note.textContent;
      } else if (result.setup) {
        note.textContent = 'Add an AbuseIPDB key or a Spur token to look up public addresses. ';
        button(note, '', 'Open settings', 'Open settings', settings);
      } else {
        note.remove();
        const fields = IPReport.fields(result.results);
        for (const p of result.results) provider(c, p, fields);
        headerTags(c, fields?.abuse);
        recentReports(c, fields?.abuse);
        c.report = IPReport.summary(ip, result.results);
      }
      summary.disabled = !c.report;
    } catch {
      note.textContent = 'Lookup unavailable. Check IP Lens settings or reload the page.';
    }
    position(c);
  }
})();
