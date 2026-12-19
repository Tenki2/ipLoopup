'use strict';
const el = (id) => document.getElementById(id);
const statusLine = document.querySelector('output');
const form = document.querySelector('form');
const providers = ['abuse', 'spur'];
const themeValues = ['auto', 'light', 'dark'];
let original = {};
function setTheme(theme) {
  el('theme').value = theme;
  document.documentElement.dataset.theme = theme;
}
async function load() {
  const { config, shortcut, theme } = await browser.storage.local.get([
    'config',
    'shortcut',
    'theme',
  ]);
  original = config || {};
  if (shortcut) el('shortcut').value = shortcut;
  setTheme(themeValues.includes(theme) ? theme : 'auto');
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
el('theme').addEventListener('change', () => setTheme(el('theme').value));
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const config = {};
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
  el('save').disabled = true;
  try {
    const changed = Object.keys(config).some((k) => config[k] !== original[k]) || !original.rev;
    const values = { shortcut: el('shortcut').value, theme: el('theme').value };
    if (changed) {
      config.rev = crypto.randomUUID();
      values.config = config;
    }
    await browser.storage.local.set(values);
    if (changed) original = config;
    statusLine.textContent = 'Saved';
  } catch {
    statusLine.textContent = 'Could not save settings';
  } finally {
    el('save').disabled = false;
  }
});
el('clear').onclick = async () => {
  try {
    await browser.storage.session.remove(['cache', 'wait']);
    statusLine.textContent = 'Cache cleared';
  } catch {
    statusLine.textContent = 'Could not clear cache';
  }
};
load().catch(() => {
  statusLine.textContent = 'Unable to load settings';
});
