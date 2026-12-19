/* Shared by the page picker and background. Only canonical, single IPs cross the API boundary. */
const IPLoopup = (() => {
  function v4(s) {
    return (
      /^(?:\d{1,3}\.){3}\d{1,3}$/.test(s) &&
      s.split('.').every((n) => +n <= 255 && String(+n) === n)
    );
  }
  function parse(raw) {
    if (typeof raw !== 'string' || !raw || raw.length > 100) return null;
    let s = raw.replaceAll('[.]', '.');
    const bracket = s.match(/^\[([\da-f:.]+)\](?::(\d{1,5}))?$/i);
    const port = bracket || s.match(/^([\d.]+):(\d{1,5})$/);
    if (port) {
      if (+port[2] > 65535) return null;
      s = port[1];
    }
    if (v4(s)) return s;
    if (!/^[\da-f:.]+$/i.test(s) || !s.includes(':')) return null;
    try {
      const ip = new URL('http://[' + s + ']/').hostname.slice(1, -1);
      const mapped = ip.match(/^::ffff:([\da-f]+):([\da-f]+)$/);
      if (mapped)
        return mapped
          .slice(1)
          .flatMap((h) => {
            const n = parseInt(h, 16);
            return [n >> 8, n & 255];
          })
          .join('.');
      return ip;
    } catch {
      return null;
    }
  }
  function isPublic(ip) {
    if (v4(ip)) {
      const [a, b, c] = ip.split('.').map(Number);
      return !(
        a === 0 ||
        a === 10 ||
        a === 127 ||
        a >= 224 ||
        (a === 100 && b >= 64 && b <= 127) ||
        (a === 169 && b === 254) ||
        (a === 172 && b >= 16 && b <= 31) ||
        (a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)) || (b === 88 && c === 99))) ||
        (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
        (a === 203 && b === 0 && c === 113)
      );
    }
    // Conservative IPv6 policy. Exclude special-use, transition and documentation prefixes.
    if (!/^[23][0-9a-f]{3}:/.test(ip) || parse(ip) !== ip) return false;
    const [a, b] = ip.split(':').map((h) => parseInt(h || '0', 16));
    return !(
      a === 0x2002 ||
      (a === 0x2001 && (b <= 0x1ff || b === 0xdb8)) ||
      (a === 0x3fff && b < 0x1000)
    );
  }
  function candidates(text) {
    const found = [];
    // Treat a whole address-shaped token as one unit. Never extract a public suffix of a private IP.
    for (const m of text.matchAll(/(?:[\da-f:.\[\]]+)(?:%[\w.-]+)?/gi)) {
      let s = m[0],
        start = m.index;
      if (s.length > 100 || (!s.includes(':') && !s.includes('.'))) continue;
      // Preserve full IPv6 tokens, including links with a port. Handle labels like src:8.8.8.8.
      if (
        /\b(?:src|dst|source|destination|ip|addr|address|remote|local):$/i.test(
          text.slice(Math.max(0, start - 15), start + s.indexOf(':') + 1),
        ) &&
        s.includes(':')
      ) {
        const skip = s.indexOf(':') + 1;
        s = s.slice(skip);
        start += skip;
      }
      if (s.startsWith('[') && !s.includes(']') && text[m.index + m[0].length] === ',') {
        s = s.slice(1);
        start++;
      }
      if (s.endsWith(']') && !s.includes('[') && /[,\s]/.test(text[start - 1] || ''))
        s = s.slice(0, -1);
      if (s.endsWith('.') && !s.endsWith('..')) s = s.slice(0, -1);
      if (/\w/.test(text[start - 1] || '') || /\w/.test(text[m.index + m[0].length] || ''))
        continue;
      const ip = parse(s);
      if (ip) found.push({ ip, start, end: start + s.length });
    }
    return found;
  }
  return { parse, isPublic, candidates };
})();
