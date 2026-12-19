// Offscreen extension document receives clipboard requests only from the
// extension's service worker (not from websites or injected content scripts).
chrome.runtime.onMessage.addListener((m, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || sender.tab ||
      m?.target !== 'clipboard-offscreen' || m.type !== 'write' ||
      typeof m.text !== 'string' || m.text.length > 6000) return;
  const field = document.getElementById('text');
  let ok = false;
  try {
    field.value = m.text;
    field.focus();
    field.select();
    ok = document.execCommand('copy') === true;
  } catch {}
  finally {
    field.value = '';
  }
  sendResponse({ ok });
});
