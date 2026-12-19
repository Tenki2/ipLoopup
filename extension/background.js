browser.storage.onChanged.addListener((updates, area) => {
  if (area === 'local' && updates.config) IPProviders.clear();
});
browser.runtime.onMessage.addListener((m, sender) => {
  if (sender.id !== browser.runtime.id || !sender.tab) return;
  if (m.type === 'shortcut') {
    browser.tabs.sendMessage(sender.tab.id, { command: m.command }).catch(() => {});
    return;
  }
  if (m.type === 'lookup') return IPProviders.lookup(m.ip);
  if (m.type === 'settings')
    return browser.action.openPopup({ windowId: sender.tab.windowId }).then(
      () => true,
      () => false,
    );
  if (m.type === 'copy' && typeof m.text === 'string' && m.text.length <= 6000)
    return navigator.clipboard.writeText(m.text).then(
      () => true,
      () => false,
    );
});
