(() => {
  'use strict';
  if (globalThis.__ipLoopupContentActive) return;
  globalThis.__ipLoopupContentActive = true;
  const send = (m) => browser.runtime.sendMessage(m);
  let point,
    card,
    pending,
    routeTimer,
    shortcut = 'Ctrl+Space',
    theme = 'auto';
  const sizes = {};
  const sizeKeys = ['popupSizeBasic', 'popupSizeReports'];
  browser.storage.local.get(['shortcut', 'theme', ...sizeKeys]).then((r) => {
    if (r.shortcut) shortcut = r.shortcut;
    if (['auto', 'light', 'dark'].includes(r.theme)) theme = r.theme;
    if (card) card.panel.dataset.theme = theme;
    for (const key of sizeKeys) sizes[key] = r[key];
  });
  browser.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.shortcut) shortcut = changes.shortcut.newValue || 'Ctrl+Space';
    if (area === 'local' && changes.theme) {
      theme = ['light', 'dark'].includes(changes.theme.newValue) ? changes.theme.newValue : 'auto';
      if (card) card.panel.dataset.theme = theme;
    }
    if (area === 'local')
      for (const key of sizeKeys)
        if (changes[key]) sizes[key] = changes[key].newValue;
  });
  window.addEventListener('resize', () => {
    if (!card) return;
    if (card.size) applySize(card, card.size);
    position(card);
  });
  // Pointer events only record coordinates in this frame. No DOM scan or API call.
  window.addEventListener(
    'mousemove',
    (e) => {
      if (e.isTrusted) point = { x: e.clientX, y: e.clientY, time: Date.now() };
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
  function leave(force = false) {
    const notify = force || Boolean(card || pending);
    point = null;
    close();
    if (notify) send({ type: 'shortcut', command: 'close' }).catch(() => {});
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') leave();
  });
  window.addEventListener('pagehide', () => leave());
  // Security portals also navigate within a document without reloading it.
  const routeChanged = () => leave(window === window.top);
  window.addEventListener('popstate', routeChanged);
  window.addEventListener('hashchange', routeChanged);
  window.navigation?.addEventListener('currententrychange', routeChanged);
  function routeUrl() {
    let top = '';
    try { top = window.top.location.href; } catch {}
    return location.href + '\n' + top;
  }
  function watchRoute() {
    const original = routeUrl();
    clearInterval(routeTimer);
    routeTimer = setInterval(() => {
      if (routeUrl() !== original) leave();
    }, 250);
  }
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (e.isTrusted && (pending || (card && !e.composedPath().includes(card.host)))) close();
    },
    true,
  );
  function close() {
    pending = null;
    clearInterval(routeTimer);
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
      // One coordinator elects a single frame even when the keyboard focus
      // and the pointer are in different documents.
      send({ type: 'shortcut', command: cmd }).catch(() => {});
    },
    true,
  );
  browser.runtime.onMessage.addListener(receive);
  function receive({ command: cmd, requestId }) {
    if (cmd === 'close') {
      close();
      return;
    }
    if (document.visibilityState === 'hidden') { close(); return; }
    if (cmd === 'address' || cmd === 'summary') {
      if (card) copy(card, cmd);
      return;
    }
    if (cmd === 'present') {
      if (!pending || pending.requestId !== requestId) return;
      const { ip, pos, route } = pending;
      pending = null;
      if (route !== routeUrl()) return;
      watchRoute();
      show(ip, pos);
      return;
    }
    if (cmd !== 'probe' || typeof requestId !== 'string') return;
    // Do not open even a loading or "point at an IP" card until elected.
    // Check the pointer before closing a card, in case it is over the card.
    let candidate;
    const frameIsHovered = window === window.top || document.compatMode !== 'CSS1Compat' ||
      document.documentElement?.matches(':hover');
    if (point && frameIsHovered) {
      const { x, y, time } = point;
      const target = document.elementFromPoint(x, y);
      if (target && !/^(IFRAME|FRAME)$/.test(target.tagName)) {
        const ip = card && target === card.host ? card.ip : atPoint(x, y, target);
        if (ip) candidate = { ip, pos: point, quality: 2, seenAt: time };
        else if (window === window.top && !window.frames.length)
          candidate = { ip: null, pos: point, quality: 0, seenAt: time };
      }
    }
    if (!candidate?.ip && document.hasFocus() && !window.frames.length) {
      const sel = selected();
      if (sel) candidate = { ip: sel.ip, pos: sel.point, quality: 1, seenAt: 0 };
    }
    close();
    if (!candidate) return;
    pending = { requestId, ...candidate, route: routeUrl() };
    send({ type: 'lookup-candidate', requestId, quality: candidate.quality, seenAt: candidate.seenAt }).catch(() => {});
  }
  function inside(rect, x, y) {
    return x >= rect.left - 0.5 && x <= rect.right + 0.5 && y >= rect.top && y <= rect.bottom;
  }
  function selected() {
    const s = window.getSelection();
    if (!s || s.isCollapsed || !s.rangeCount) return;
    const ip = IPLoopup.parse(s.toString().trim());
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
    for (const token of IPLoopup.candidates(text)) {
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
      --blue:#1158ad;--purple:#7136a5;--orange:#9b4900;--red:#ab2630;--green:#256d39;--teal:#126f74;--pink:#9d346c;
      color-scheme:light;background:var(--bg);color:var(--text);border:1px solid var(--border);
      border-radius:4px;box-shadow:0 2px 9px #0003;font:13px/1.4 system-ui,sans-serif;
      width:min(365px,calc(100vw - 20px));max-width:calc(100vw - 20px);max-height:calc(100vh - 20px);
      display:flex;flex-direction:column;container-type:inline-size;
      overflow:hidden;overscroll-behavior:contain;scrollbar-width:thin;text-align:left;direction:ltr;user-select:text}
    @media (prefers-color-scheme:dark){
      .panel:not([data-theme="light"]){
        --bg:#272727;--text:#e5e5e5;--muted:#aaa;--border:#737373;--line:#494949;
        --surface:#303030;--hover:#414141;--danger:#ff9994;--warn:#f4ce92;--low:#9dd7a3;
        --blue:#95c5ff;--purple:#d4a9ff;--orange:#ffc48a;--red:#ffa5aa;--green:#a2dfa9;--teal:#93dce0;--pink:#f5abda;color-scheme:dark}
    }
    .panel[data-theme="dark"]{
      --bg:#272727;--text:#e5e5e5;--muted:#aaa;--border:#737373;--line:#494949;
      --surface:#303030;--hover:#414141;--danger:#ff9994;--warn:#f4ce92;--low:#9dd7a3;
      --blue:#95c5ff;--purple:#d4a9ff;--orange:#ffc48a;--red:#ffa5aa;--green:#a2dfa9;--teal:#93dce0;--pink:#f5abda;color-scheme:dark}
    header,footer,.head{display:flex;align-items:center;gap:6px}
    header,footer{flex-shrink:0}
    header{background:var(--surface);padding:6px 8px 6px 10px;border-bottom:1px solid var(--border)}
    .ipline{display:flex;align-items:center;flex-wrap:wrap;gap:4px 6px;min-width:0;flex:1}
    .ip{font:650 16px/1.35 ui-monospace,monospace;overflow-wrap:anywhere;min-width:0;max-width:100%}
    .tag{border:1px solid var(--border);border-radius:3px;background:var(--bg);color:var(--muted);
      padding:1px 4px;font:10px/1.4 system-ui,sans-serif;overflow-wrap:anywhere}
    .tag.warn{color:var(--warn)}
    .tag[data-tone="blue"]{--tag-color:var(--blue)}
    .tag[data-tone="purple"]{--tag-color:var(--purple)}
    .tag[data-tone="orange"]{--tag-color:var(--orange)}
    .tag[data-tone="red"]{--tag-color:var(--red)}
    .tag[data-tone="green"]{--tag-color:var(--green)}
    .tag[data-tone="teal"]{--tag-color:var(--teal)}
    .tag[data-tone="pink"]{--tag-color:var(--pink)}
    .tag[data-tone]:not([data-tone="neutral"]){color:var(--tag-color);background:color-mix(in srgb,var(--tag-color) 13%,var(--bg));border-color:color-mix(in srgb,var(--tag-color) 65%,var(--bg))}
    .panel.has-reports{width:min(745px,calc(100vw - 20px))}
    .body{flex:1 1 auto;min-height:0;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin}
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
    .panel[data-sized] .body{overflow:auto}
    .panel[data-sized].has-reports .body{grid-template-rows:minmax(0,1fr);align-items:stretch;overflow:hidden}
    .panel[data-sized].has-reports main{overflow:auto;min-height:0;scrollbar-width:thin}
    .panel[data-sized] .reports{display:flex;flex-direction:column;min-height:0;overflow:hidden}
    .panel[data-sized] .report-list{flex:1 1 auto;max-height:none;min-height:0}
    @container (max-width:620px){
      .has-reports .body,.panel[data-sized].has-reports .body{display:block;overflow:auto}
      .panel[data-sized].has-reports main{overflow:visible}
      .reports{border-left:0;border-top:1px solid var(--border)}
      .report-list{max-height:235px}
      .panel[data-sized] .reports{display:block;overflow:visible}
      .panel[data-sized] .report-list{max-height:none;overflow:visible}
    }
    @media(max-width:650px){.panel.has-reports{width:min(365px,calc(100vw - 20px))}}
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
    footer{padding:6px 27px 6px 8px;border-top:1px solid var(--border);flex-wrap:wrap;
      background:var(--surface);position:relative}
    .resize-grip{position:absolute;bottom:1px;right:1px;width:24px;height:24px;cursor:nwse-resize;
      padding:0;border:1px solid transparent;background:transparent;touch-action:none;user-select:none}
    .resize-grip::after{content:"";position:absolute;bottom:4px;right:4px;width:12px;height:12px;
      background:repeating-linear-gradient(135deg,transparent 0 3px,var(--muted) 3px 4px,transparent 4px 6px);
      clip-path:polygon(100% 0,100% 100%,0 100%)}
    .resize-grip:hover{background:var(--hover)}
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
    const top = c.anchor?.y ?? (y + 20 + height < innerHeight ? y + 20 : y - 18 - height);
    c.host.style.setProperty(
      'left',
      Math.max(pad, Math.min(innerWidth - width - pad, c.anchor?.x ?? x + 12)) + 'px',
      'important',
    );
    c.host.style.setProperty(
      'top',
      Math.max(pad, Math.min(innerHeight - height - pad, top)) + 'px',
      'important',
    );
  }
  function boundedSize(width, height, vw = innerWidth, vh = innerHeight) {
    const limit = (value, min, available) => {
      const max = Math.max(1, available - 20);
      return Math.round(Math.min(max, Math.max(Math.min(min, max), value)));
    };
    return { width: limit(width, 285, vw), height: limit(height, 170, vh) };
  }
  function applySize(c, size) {
    if (!Number.isFinite(size?.width) || !Number.isFinite(size?.height)) return;
    c.size = size;
    const { width, height } = boundedSize(size.width, size.height);
    c.panel.dataset.sized = '';
    c.panel.style.width = width + 'px';
    c.panel.style.height = height + 'px';
  }
  function rememberSize(c) {
    if (!c.sizeKey || !c.size) return;
    sizes[c.sizeKey] = c.size;
    browser.storage.local.set({ [c.sizeKey]: c.size }).catch(() => {});
  }
  function resetSize(c) {
    delete sizes[c.sizeKey];
    browser.storage.local.remove(c.sizeKey).catch(() => {});
    c.size = null;
    c.anchor = null;
    delete c.panel.dataset.sized;
    c.panel.style.removeProperty('width');
    c.panel.style.removeProperty('height');
    position(c);
  }
  function resizeHandle(c, footer) {
    const grip = add(footer, 'button', 'resize-grip');
    grip.type = 'button';
    grip.title = 'Drag to resize · Arrow keys resize · Double-click to reset';
    grip.setAttribute('aria-label', grip.title);
    let drag;
    const begin = () => {
      const rect = c.host.getBoundingClientRect();
      c.anchor = { x: rect.left, y: rect.top };
      return rect;
    };
    const change = (width, height) => {
      applySize(c, boundedSize(width, height));
      position(c);
    };
    grip.addEventListener('pointerdown', (e) => {
      if (!e.isTrusted || e.button !== 0 || !c.sizeKey) return;
      e.preventDefault();
      e.stopPropagation();
      const rect = begin();
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, width: rect.width, height: rect.height, moved: false };
      grip.setPointerCapture(e.pointerId);
      grip.focus({ preventScroll: true });
    });
    grip.addEventListener('pointermove', (e) => {
      if (!e.isTrusted || !drag || e.pointerId !== drag.id) return;
      e.preventDefault();
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!dx && !dy && !drag.moved) return;
      drag.moved = true;
      change(drag.width + dx, drag.height + dy);
    });
    const end = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      if (drag.moved) rememberSize(c);
      drag = null;
    };
    grip.addEventListener('pointerup', end);
    grip.addEventListener('pointercancel', end);
    grip.addEventListener('lostpointercapture', end);
    grip.addEventListener('dblclick', (e) => {
      if (e.isTrusted && c.sizeKey) resetSize(c);
    });
    grip.addEventListener('keydown', (e) => {
      if (!e.isTrusted || !c.sizeKey || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
      e.preventDefault();
      e.stopPropagation();
      const rect = begin(), step = e.shiftKey ? 40 : 12;
      change(rect.width + (e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0),
        rect.height + (e.key === 'ArrowDown' ? step : e.key === 'ArrowUp' ? -step : 0));
      rememberSize(c);
    });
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
    const tag = (text, tip, tone) => {
      const el = add(c.ipline, 'span', 'tag', text);
      el.dataset.tone = tone;
      el.title = tip;
    };
    if (abuse?.whitelisted === true)
      tag('Whitelisted', 'AbuseIPDB whitelist flag. This does not establish safety or identify a specific subnet.', 'green');
    if (abuse?.tor === true)
      tag('Tor exit', 'AbuseIPDB reports this address as a Tor exit node.', 'orange');
    if (c.ip?.includes(':') && IPLoopup.isPublic(c.ip))
      tag('IPv6 SLAAC note', 'General IPv6 caveat: privacy extensions may rotate addresses. SLAAC usage is not confirmed for this IP.', 'blue');
  }
  // Use the requested Port Scan / Hacking / Brute-Force colours.
  // Other known categories use a consistent, accessible related palette.
  function categoryTone(category) {
    switch (category) {
      case 'Port Scan': case 'SSH': case 'DNS Compromise': case 'DNS Poisoning': return 'blue';
      case 'Hacking': case 'Web App Attack': case 'SQL Injection': case 'Exploited Host': case 'IoT Targeted': return 'purple';
      case 'Brute-Force': case 'FTP Brute-Force': return 'orange';
      case 'Phishing': case 'DDoS Attack': case 'Ping of Death': return 'red';
      case 'Open Proxy': case 'VPN IP': return 'teal';
      case 'Web Spam': case 'Email Spam': case 'Blog Spam': case 'Bad Web Bot': return 'pink';
      case 'Spoofing': case 'Fraud Orders': case 'Fraud VoIP': return 'red';
      default: return 'neutral';
    }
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
        for (const category of report.categories) {
          const tag = add(categories, 'span', 'tag', category);
          tag.dataset.tone = categoryTone(category);
        }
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
    panel.setAttribute('aria-label', 'ipLoopup');
    panel.dataset.theme = theme;
    const header = add(panel, 'header');
    const ipline = add(header, 'div', 'ipline');
    add(ipline, 'div', 'ip', ip || 'ipLoopup');
    const settings = async () => {
      try {
        if (await send({ type: 'settings' })) return;
      } catch {}
      if (card === c && c.msg) c.msg.textContent = 'Open ipLoopup from the Firefox toolbar.';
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
    resizeHandle(c, footer);
    position(c);
    try {
      const result = IPLoopup.isPublic(ip) ? await send({ type: 'lookup', ip }) : { local: true };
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
      if (card !== c) return;
      note.textContent = 'Lookup unavailable. Check ipLoopup settings or reload the page.';
    }
    c.sizeKey = c.panel.classList.contains('has-reports') ? 'popupSizeReports' : 'popupSizeBasic';
    if (sizes[c.sizeKey]) applySize(c, sizes[c.sizeKey]);
    position(c);
  }
})();
