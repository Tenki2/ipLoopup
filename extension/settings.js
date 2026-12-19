'use strict';
const el = (id) => document.getElementById(id);
const statusLine = document.querySelector('output');
const form = document.querySelector('form');
const providers = ['abuse', 'spur'];
async function load() {
  const { config, shortcut } = await browser.storage.local.get(['config', 'shortcut']);
  if (shortcut) el('shortcut').value = shortcut;
  if (config)
    for (const id of providers) {
      el(id).value = config[id] || '';
      el(id + 'On').checked = !!config[id + 'On'];
    }
}
for (const id of providers)
  el(id).addEventListener('input', () => {
    el(id + 'On').checked = !!el(id).value.trim();
  });
form.addEventListener('input', () => {
  statusLine.textContent = 'Unsaved changes';
});
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const config = { rev: crypto.randomUUID() };
  for (const id of providers) {
    const key = el(id).value.trim();
    if (key && !/^[!-~]+$/.test(key)) {
      statusLine.textContent = 'Remove spaces or invalid characters from the key.';
      el(id).focus();
      return;
    }
    config[id] = key;
    config[id + 'On'] = el(id + 'On').checked && !!key;
    el(id + 'On').checked = config[id + 'On'];
  }
  try {
    await browser.storage.local.set({ config, shortcut: el('shortcut').value });
    statusLine.textContent =
      config.abuseOn || config.spurOn ? 'Saved · Ready to look up' : 'Saved · Providers off';
  } catch {
    statusLine.textContent = 'Could not save. Check Firefox storage.';
  }
});
el('clear').onclick = async () => {
  await browser.storage.session.remove(['cache', 'wait']);
  statusLine.textContent = 'Cache cleared';
};
load().catch(() => {
  statusLine.textContent = 'Unable to load settings';
});
