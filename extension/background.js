const settings = () => browser.runtime.openOptionsPage();
browser.action.onClicked.addListener(settings);
browser.runtime.onInstalled.addListener((e) => {
  if (e.reason === 'install') browser.tabs.create({ url: browser.runtime.getURL('settings.html') });
});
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
  if (m.type === 'settings') return settings();
  if (m.type === 'copy' && typeof m.text === 'string' && m.text.length <= 6000)
    return navigator.clipboard.writeText(m.text).then(
      () => true,
      () => false,
    );
});
