// MV3 service worker; shared provider implementation uses the browser namespace.
importScripts('compat.js', 'ip.js', 'report.js', 'providers.js');

let creating;
async function ensureClipboardDocument() {
  if (creating) return creating;
  creating = (async () => {
    const contexts = await chrome.runtime.getContexts({
      contextTypes: ['OFFSCREEN_DOCUMENT'],
      documentUrls: [chrome.runtime.getURL('offscreen.html')],
    });
    if (!contexts.length) {
      await chrome.offscreen.createDocument({
        url: 'offscreen.html',
        reasons: ['CLIPBOARD'],
        justification: 'Write the requested IP or lookup summary to the clipboard.',
      });
    }
  })();
  try {
    await creating;
  } finally {
    creating = undefined;
  }
}

async function writeClipboard(text) {
  await ensureClipboardDocument();
  const reply = await chrome.runtime.sendMessage({ target: 'clipboard-offscreen', type: 'write', text });
  return reply?.ok === true;
}

chrome.storage.onChanged.addListener((updates, area) => {
  if (area === 'local' && updates.config) IPProviders.clear().catch(() => {});
});

chrome.runtime.onMessage.addListener((m, sender, sendResponse) => {
  if (!m || sender.id !== chrome.runtime.id || !sender.tab) return;
  if (m.type === 'shortcut') {
    if (['lookup', 'close', 'address', 'summary'].includes(m.command))
      chrome.tabs.sendMessage(sender.tab.id, { command: m.command }).catch(() => {});
    return;
  }
  let result;
  if (m.type === 'lookup') {
    result = IPProviders.lookup(m.ip).catch(() => ({
      results: [{ name: 'Lookup', error: 'Lookup failed. Check IP Lens settings or reload the page.' }],
    }));
  } else if (m.type === 'settings') {
    result = Promise.resolve().then(() => chrome.action.openPopup({ windowId: sender.tab.windowId })).then(() => true, () => false);
  } else if (m.type === 'copy' && typeof m.text === 'string' && m.text.length <= 6000) {
    result = writeClipboard(m.text).catch(() => false);
  } else {
    return;
  }
  // Use the callback channel for compatibility with older Chromium versions.
  result.then(sendResponse, () => sendResponse(false));
  return true;
});
