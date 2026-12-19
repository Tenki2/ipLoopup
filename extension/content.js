(() => {
  'use strict';
  const send = (m) => browser.runtime.sendMessage(m);
  let point,
    card,
    shortcut = 'Ctrl+Space';
  browser.storage.local.get('shortcut').then((r) => {
    if (r.shortcut) shortcut = r.shortcut;
  });
  browser.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.shortcut) shortcut = changes.shortcut.newValue || 'Ctrl+Space';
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
    *{box-sizing:border-box} .panel{background:#101e2e;color:#eef4ff;border:1px solid #35485e;
    border-radius:15px;box-shadow:0 10px 42px #030e2045,0 2px 7px #08142333;
    font:13px/1.43 system-ui,sans-serif;width:min(376px,calc(100vw - 20px));max-height:calc(100vh - 20px);
    overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:#40566b transparent;
    color-scheme:dark;text-align:left;direction:ltr;user-select:text}
    header,footer,.head{display:flex;align-items:center;gap:8px}
    header{padding:13px 15px 11px;flex-wrap:wrap;background:#14273a}
    .brand{font-size:11px;letter-spacing:1.6px;color:#72e8cc;font-weight:750}
    .kind{color:#a7bbce;font-size:11px;margin-right:auto}
    .ip{font:600 19px/1.3 ui-monospace,monospace;overflow-wrap:anywhere;width:100%;letter-spacing:-.45px}
    section{padding:13px 16px;border-top:1px solid #2d4054}
    .head{font-weight:650;margin-bottom:7px;font-size:14px}
    .stamp{margin-left:auto;font-size:11px;color:#aabdd0;font-weight:450}
    .row{display:grid;grid-template-columns:108px 1fr;gap:4px;padding:2px 0;overflow-wrap:anywhere}
    .label,.note{color:#b1c6da}.err{color:#ffca8e}
    .meter{display:flex;align-items:center;gap:10px;font-size:12px;color:#c8d9eb;margin:6px 0}
    .score{font:bold 18px monospace}.bar{height:5px;border-radius:5px;flex:1;background:#32465c;overflow:hidden}
    .fill{height:100%}
    button{border:0;cursor:pointer;font:600 12px/1.3 system-ui;color:#e4ecf7;background:#293e54;
    border-radius:7px;padding:8px 11px}button:focus-visible{outline:2px solid white}
    button:hover{filter:brightness(1.15)}button:disabled{opacity:.5;cursor:default}
    .icon{font:17px/1 system-ui;padding:3px 6px;color:#c4d6e8;background:transparent}
    .primary{background:#74e5ca;color:#0c2b32}
    kbd{font:500 11px system-ui;opacity:.82;margin-left:7px}
    footer{padding:11px 14px;border-top:1px solid #2d4054;flex-wrap:wrap;justify-content:space-between;
    background:#14273a;position:sticky;bottom:0}
    .msg{font-size:12px;width:100%;color:#a6f3df}
    .msg:empty{display:none}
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
  function provider(c, p) {
    const section = add(c.main, 'section');
    const head = add(section, 'div', 'head', p.name);
    if (p.error) {
      add(section, 'div', 'err', p.error);
      return p.name + ' — ' + p.error;
    }
    add(head, 'span', 'stamp', (p.cached ? 'Cached · ' : '') + utc(p.time).slice(11));
    const parts = [];
    if (p.score !== undefined) {
      const color = p.score >= 75 ? '#ff9a90' : p.score > 0 ? '#ffce78' : '#74e5ca';
      const meter = add(section, 'div', 'meter');
      add(meter, 'span', 'score', p.score + '%').style.color = color;
      add(meter, 'span', '', 'Abuse confidence');
      const fill = add(add(meter, 'div', 'bar'), 'div', 'fill');
      fill.style.width = p.score + '%';
      fill.style.background = color;
      parts.push('Abuse confidence ' + p.score + '%');
    }
    for (const [label, value] of p.rows) {
      const r = add(section, 'div', 'row');
      add(r, 'span', 'label', label);
      add(r, 'span', '', value);
      parts.push(label + ' ' + value);
    }
    return p.name + ' (' + utc(p.time) + ') — ' + parts.join(' | ');
  }
  async function copy(c, mode) {
    const value = mode === 'address' ? c.ip : c.report;
    if (!value) return;
    let ok = false;
    try {
      ok = await send({ type: 'copy', text: value });
    } catch {}
    if (card !== c) return;
    c.msg.textContent = ok
      ? mode === 'address'
        ? 'IP copied'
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
    const header = add(panel, 'header');
    add(header, 'span', 'brand', 'IP LENS');
    add(header, 'span', 'kind', ip ? (ip.includes(':') ? 'IPv6' : 'IPv4') : '');
    const settings = () => send({ type: 'settings' });
    button(header, 'icon', '⚙', 'Settings', settings);
    button(header, 'icon', '×', 'Close (Esc)', close);
    if (ip) add(header, 'div', 'ip', ip);
    const main = add(panel, 'main'),
      c = (card = { host, ip, main, pos });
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
    const summary = button(footer, 'primary', 'Copy summary', 'Copy summary', () =>
      copy(c, 'summary'),
    );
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
        c.report = ip + ' — ' + note.textContent;
      } else if (result.setup) {
        note.textContent = 'Add an AbuseIPDB key or a Spur token to look up public addresses. ';
        button(note, '', 'Open settings', 'Open settings', settings);
      } else {
        note.remove();
        const lines = result.results.map((p) => provider(c, p));
        c.report = [ip, ...lines].join('\n');
      }
      summary.disabled = !c.report;
    } catch {
      note.textContent = 'Lookup unavailable. Check IP Lens settings or reload the page.';
    }
    position(c);
  }
})();
