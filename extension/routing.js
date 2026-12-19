// Arbitration for a single lookup popup per tab, including nested frames.
// Probe messages are read-only with respect to the network; only the elected
// frame is allowed to display a card and perform the provider lookup.
const IPRouting = (() => {
  function create(api, settleMs = 80, maxWaitMs = 800) {
    const active = new Map();
    const opened = new Map();
    let counter = 0;
    async function send(tab, msg, options) {
      try {
        if (options) return await api.tabs.sendMessage(tab, msg, options);
        return await api.tabs.sendMessage(tab, msg);
      } catch {}
    }
    function cancel(tab) {
      const previous = active.get(tab);
      if (previous) clearTimeout(previous.timer);
      active.delete(tab);
    }
    function dismiss(tab, notify = true) {
      cancel(tab);
      opened.delete(tab);
      if (notify) send(tab, { command: 'close' });
    }
    // Browser tab events are a second line of defence in addition to each
    // document's visibility/page lifecycle handlers.
    api.tabs.onActivated?.addListener(({ tabId, windowId }) => {
      for (const [tab, owner] of opened) {
        if (tab !== tabId && owner === windowId) dismiss(tab);
      }
    });
    api.tabs.onRemoved?.addListener(tab => dismiss(tab, false));
    api.tabs.onUpdated?.addListener((tab, change) => {
      if (opened.has(tab) && (change.status === 'loading' || change.url)) dismiss(tab);
    });
    function finish(tab, request) {
      if (active.get(tab) !== request) return;
      active.delete(tab);
      const sorted = [...request.candidates.values()].sort(
        (a, b) => b.quality - a.quality || b.seenAt - a.seenAt ||
          Number(b.frame === request.origin) - Number(a.frame === request.origin) ||
          b.frame - a.frame,
      );
      const winner = sorted[0];
      if (winner) send(tab, { command: 'present', requestId: request.id }, { frameId: winner.frame });
      else opened.delete(tab);
    }
    function handle(m, sender) {
      const tab = sender.tab?.id, frame = sender.frameId ?? 0;
      if (!Number.isInteger(tab) || !Number.isInteger(frame)) return false;
      if (m.type === 'shortcut') {
        if (m.command === 'lookup') {
          cancel(tab);
          const request = {
            id: Date.now() + ':' + ++counter,
            origin: frame,
            candidates: new Map(),
          };
          active.set(tab, request);
          opened.set(tab, sender.tab.windowId);
          // Allow slow/busy frames to answer the initial probe. As soon as
          // one candidate arrives, give the other frames a short grace period.
          request.timer = setTimeout(() => finish(tab, request), maxWaitMs);
          send(tab, { command: 'probe', requestId: request.id });
        } else if (m.command === 'close') {
          dismiss(tab);
        } else if (m.command === 'address' || m.command === 'summary') {
          send(tab, { command: m.command });
        }
        return true;
      }
      if (m.type === 'lookup-candidate') {
        const request = active.get(tab);
        if (request?.id === m.requestId && [0, 1, 2].includes(m.quality) && Number.isFinite(m.seenAt)) {
          // Only a top-level frame can offer a no-IP hint.
          if (m.quality !== 0 || frame === 0) {
            if (!request.candidates.size) {
              clearTimeout(request.timer);
              request.timer = setTimeout(() => finish(tab, request), settleMs);
            }
            request.candidates.set(frame, { frame, quality: m.quality, seenAt: m.seenAt });
          }
        }
        return true;
      }
      return false;
    }
    return { handle };
  }
  return { create };
})();
