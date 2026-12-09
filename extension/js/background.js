// Decreased Productivity + WaspLine Reader — MV3 background service worker
// Based on Decreased Productivity by Andrew Y. (https://github.com/andryou/Decreased-Productivity)
// WaspLine Reader by corollari (https://github.com/corollari/waspline-reader)

'use strict';

const DEFAULT_SETTINGS = {
  version: '0.48.0',
  enable: 'true',
  enableToggle: 'true',
  hotkey: 'CTRL SHIFT K',
  paranoidhotkey: 'ALT P',
  global: 'false',
  newPages: 'Uncloak',
  sfwmode: 'SFW',
  savedsfwmode: '',
  opacity1: '0.05',
  opacity2: '0.5',
  collapseimage: 'false',
  showIcon: 'true',
  iconType: 'coffee',
  iconTitle: 'Decreased Productivity',
  disableFavicons: 'false',
  hidePageTitles: 'false',
  pageTitleText: 'Google Chrome',
  enableStickiness: 'false',
  maxwidth: '0',
  maxheight: '0',
  showContext: 'true',
  showUnderline: 'true',
  removeBold: 'false',
  showUpdateNotifications: 'true',
  font: 'Arial',
  customfont: '',
  fontsize: '12',
  s_bg: 'FFFFFF',
  s_link: '000099',
  s_table: 'cccccc',
  s_text: '000000',
  customcss: '',
  blackList: '[]',
  whiteList: '[]',

  // WaspLine
  wpEnable: 'true',
  wpFollowCloak: 'true',
  wpHotkey: 'CTRL SHIFT L',
  wpMode: 'full',
  wpGradientSize: 50,
  wpColor1: '#0000FF',
  wpColor2: '#FF0000',
  wpTextColor: '#000000',
  wpUseDpText: 'true',
  wpAutoContrast: 'true',
  wpIncludeHeadings: 'false',

  // PDF reader
  pdfAutoOpen: 'true',
  pdfDefaultView: 'layout',
  pdfDark: 'false',
  pdfSkipAttachments: 'true',
  pdfExceptions: ''
};

const PDF_RULE_ID = 1001;
const WASP_BADGE_COLOR = '#6c3cff';

let S = { ...DEFAULT_SETTINGS };
let blackList = [];
let whiteList = [];
let cloakedTabs = new Set();
let uncloakedTabs = new Set();
let wasplineTabs = new Set();
let wasplineOffTabs = new Set();
let readyPromise = null;
let browserShortcuts = {};

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function isTrue(value) {
  return value === true || value === 'true' || value === 1 || value === '1';
}

function safeParse(text, fallback) {
  try {
    const parsed = JSON.parse(text);
    return Array.isArray(parsed) ? parsed : fallback;
  } catch (_) {
    return fallback;
  }
}

function tabKey(tab) {
  return tab.windowId + '|' + tab.id;
}

function isRestrictedUrl(url) {
  if (!url) return true;
  return (
    url.startsWith('chrome://') ||
    url.startsWith('chrome-extension://') ||
    url.startsWith('edge://') ||
    url.startsWith('about:') ||
    url.startsWith('devtools://') ||
    url.startsWith('view-source:') ||
    url.startsWith('moz-extension://') ||
    url.startsWith('data:')
  );
}

function computedFont() {
  if (S.font === '-Custom-') return S.customfont || 'Arial';
  return S.font;
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

async function loadSettings() {
  const stored = await chrome.storage.local.get(DEFAULT_SETTINGS);
  S = { ...DEFAULT_SETTINGS, ...stored };
  blackList = safeParse(S.blackList, []).sort();
  whiteList = safeParse(S.whiteList, []).sort();
}

async function saveSettings(patch) {
  Object.assign(S, patch);
  await chrome.storage.local.set(patch);
  if (patch.blackList || patch.whiteList) {
    blackList = safeParse(S.blackList, []).sort();
    whiteList = safeParse(S.whiteList, []).sort();
  }
}

function settingsForContent() {
  return {
    sfwmode: S.sfwmode,
    font: computedFont(),
    fontsize: S.fontsize,
    showUnderline: S.showUnderline,
    s_bg: S.s_bg,
    s_text: S.s_text,
    s_table: S.s_table,
    s_link: S.s_link,
    removeBold: S.removeBold,
    opacity1: S.opacity1,
    opacity2: S.opacity2,
    collapseimage: S.collapseimage,
    customcss: S.customcss,
    disableFavicons: S.disableFavicons,
    hidePageTitles: S.hidePageTitles,
    pageTitleText: S.pageTitleText,
    maxwidth: S.maxwidth,
    maxheight: S.maxheight,
    background: S.s_bg
  };
}

function wasplineSettings() {
  let textColor = isTrue(S.wpUseDpText) ? '#' + S.s_text : S.wpTextColor;
  if (!textColor || !/^#?[0-9a-f]{3,6}$/i.test(textColor)) textColor = '#' + S.s_text;
  if (!textColor.startsWith('#')) textColor = '#' + textColor;
  const gradient = Number(S.wpGradientSize);
  return {
    colors: [S.wpColor1, S.wpColor2],
    textColor,
    background: '#' + S.s_bg,
    gradientSize: Number.isFinite(gradient)
      ? Math.min(100, Math.max(0, gradient))
      : 50,
    mode: S.wpMode === 'fast' ? 'fast' : 'full',
    autoContrast: isTrue(S.wpAutoContrast),
    includeHeadings: isTrue(S.wpIncludeHeadings)
  };
}

function hotkeyState() {
  return {
    enableToggle: S.enableToggle,
    hotkey: S.hotkey,
    paranoidhotkey: S.paranoidhotkey,
    wpHotkey: S.wpHotkey,
    wpEnable: S.wpEnable,
    browser: browserShortcuts
  };
}

function normalizeShortcut(value) {
  if (!value) return '';
  return String(value)
    .toLowerCase()
    .replace(/command|cmd|meta/g, 'ctrl')
    .replace(/\+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// The content scripts skip an in-page binding when the matching browser
// command already owns the same combination, so the action does not fire twice.
async function refreshBrowserShortcuts() {
  const map = { cloak: '', waspline: '', paranoid: '' };
  if (chrome.commands && chrome.commands.getAll) {
    try {
      const commands = await chrome.commands.getAll();
      for (const command of commands) {
        if (!command || !command.shortcut) continue;
        if (command.name === 'toggle-cloak') map.cloak = normalizeShortcut(command.shortcut);
        else if (command.name === 'toggle-waspline')
          map.waspline = normalizeShortcut(command.shortcut);
        else if (command.name === 'toggle-paranoid')
          map.paranoid = normalizeShortcut(command.shortcut);
      }
    } catch (_) {
      // Commands API unavailable.
    }
  }
  browserShortcuts = map;
}

// ---------------------------------------------------------------------------
// Per-tab state (storage.session survives service-worker sleep)
// ---------------------------------------------------------------------------

async function loadTabState() {
  try {
    if (!chrome.storage.session) return;
    const stored = await chrome.storage.session.get({
      dpCloakedTabs: [],
      dpUncloakedTabs: [],
      dpWaspTabs: [],
      dpWaspOffTabs: []
    });
    cloakedTabs = new Set(stored.dpCloakedTabs || []);
    uncloakedTabs = new Set(stored.dpUncloakedTabs || []);
    wasplineTabs = new Set(stored.dpWaspTabs || []);
    wasplineOffTabs = new Set(stored.dpWaspOffTabs || []);
  } catch (_) {
    // storage.session is unavailable on very old Chromium builds.
  }
}

async function saveTabState() {
  try {
    if (!chrome.storage.session) return;
    await chrome.storage.session.set({
      dpCloakedTabs: Array.from(cloakedTabs),
      dpUncloakedTabs: Array.from(uncloakedTabs),
      dpWaspTabs: Array.from(wasplineTabs),
      dpWaspOffTabs: Array.from(wasplineOffTabs)
    });
  } catch (_) {
    // ignore
  }
}

// ---------------------------------------------------------------------------
// Domain lists / matching (ported from DP)
// ---------------------------------------------------------------------------

function in_array(needle, haystack) {
  if (!haystack || !needle) return false;
  if (binarySearch(haystack, needle) !== -1) return '1';
  if (needle.indexOf('www.') === 0) {
    if (binarySearch(haystack, needle.substring(4)) !== -1) return '1';
  }
  for (let i in haystack) {
    if (haystack[i].indexOf('*') === -1 && haystack[i].indexOf('?') === -1) continue;
    if (
      new RegExp(
        '^(?:www\\.|^)(?:' +
          haystack[i]
            .replace(/\./g, '\\.')
            .replace(/^\[/, '\\[')
            .replace(/\]$/, '\\]')
            .replace(/\?/g, '.')
            .replace(/\*/g, '[^.]+') +
          ')'
      ).test(needle)
    )
      return '1';
  }
  return false;
}

function binarySearch(list, item) {
  let min = 0;
  let max = list.length - 1;
  let guess;
  if (max <= 2147483647) {
    while (min <= max) {
      guess = (min + max) >> 1;
      if (list[guess] === item) return guess;
      if (list[guess] < item) min = guess + 1;
      else max = guess - 1;
    }
  } else {
    while (min <= max) {
      guess = Math.floor((min + max) / 2);
      if (list[guess] === item) return guess;
      if (list[guess] < item) min = guess + 1;
      else max = guess - 1;
    }
  }
  return -1;
}

function extractDomainFromURL(url) {
  if (!url) return '';
  if (url.indexOf('://') !== -1) url = url.substr(url.indexOf('://') + 3);
  if (url.indexOf('/') !== -1) url = url.substr(0, url.indexOf('/'));
  if (url.indexOf('@') !== -1) url = url.substr(url.indexOf('@') + 1);
  if (url.match(/^(?:\[[A-Fa-f0-9:.]+\])(:[0-9]+)?$/g)) {
    if (url.indexOf(']:') !== -1) return url.substr(0, url.indexOf(']:') + 1);
    return url;
  }
  if (url.indexOf(':') > 0) url = url.substr(0, url.indexOf(':'));
  return url;
}

function domainCheck(domain) {
  if (!domain) return '-1';
  if (in_array(domain, whiteList) === '1') return '0';
  if (in_array(domain, blackList) === '1') return '1';
  return '-1';
}

function enabled(tab, dpcloakindex) {
  const check = domainCheck(extractDomainFromURL(tab.url));
  const key = tabKey(tab);
  const idx = dpcloakindex !== undefined ? dpcloakindex : cloakedTabs.has(key);
  if (
    (isTrue(S.enable) || check === '1') &&
    check !== '0' &&
    (isTrue(S.global) ||
      (!isTrue(S.global) &&
        (idx || S.newPages === 'Cloak' || check === '1')))
  )
    return true;
  return false;
}

async function domainHandler(domain, action) {
  const tempWhitelist = safeParse(S.whiteList, []);
  const tempBlacklist = safeParse(S.blackList, []);
  let pos = tempWhitelist.indexOf(domain);
  if (pos > -1) tempWhitelist.splice(pos, 1);
  pos = tempBlacklist.indexOf(domain);
  if (pos > -1) tempBlacklist.splice(pos, 1);
  if (action === 0) tempWhitelist.push(domain);
  if (action === 1) tempBlacklist.push(domain);
  await saveSettings({
    whiteList: JSON.stringify(tempWhitelist),
    blackList: JSON.stringify(tempBlacklist)
  });
}

// ---------------------------------------------------------------------------
// Tab messaging / injection
// ---------------------------------------------------------------------------

async function injectContentScripts(tabId) {
  await chrome.scripting.executeScript({
    target: { tabId, allFrames: true },
    files: [
      'js/jquery.js',
      'js/keypress-2.1.4.min.js',
      'js/waspline.js',
      'js/dp.js'
    ]
  });
}

async function sendToTab(tabId, message, options) {
  try {
    return await chrome.tabs.sendMessage(tabId, message, options);
  } catch (_) {
    try {
      await injectContentScripts(tabId);
      return await chrome.tabs.sendMessage(tabId, message, options);
    } catch (err) {
      // Frame may be restricted or already gone.
      return null;
    }
  }
}

// ---------------------------------------------------------------------------
// Action icon / badge
// ---------------------------------------------------------------------------

async function updateAction(tabId, on) {
  const base = S.iconType || 'coffee';
  const path = 'img/addressicon/' + base + (on ? '' : '-disabled') + '.png';
  try {
    await chrome.action.setIcon({ path, tabId });
    await chrome.action.setTitle({ title: S.iconTitle || 'Decreased Productivity', tabId });
    if (isTrue(S.showIcon)) await chrome.action.enable(tabId);
    else await chrome.action.disable(tabId);
  } catch (_) {
    // Tab may have closed.
  }
}

async function setWaspBadge(tabId, on) {
  try {
    await chrome.action.setBadgeText({ text: on ? 'W' : '', tabId });
    await chrome.action.setBadgeBackgroundColor({ color: WASP_BADGE_COLOR, tabId });
  } catch (_) {
    // ignore
  }
}

async function refreshAllIcons() {
  let tabs = [];
  try {
    tabs = await chrome.tabs.query({});
  } catch (_) {
    return;
  }
  for (const tab of tabs) {
    if (!tab.id || isRestrictedUrl(tab.url)) continue;
    const key = tabKey(tab);
    await updateAction(tab.id, cloakedTabs.has(key));
    await setWaspBadge(tab.id, wasplineTabs.has(key) && isTrue(S.wpEnable));
  }
}

// ---------------------------------------------------------------------------
// Cloak / WaspLine application
// ---------------------------------------------------------------------------

async function magician(enable, tabId, options = {}) {
  const on = enable === true || enable === 'true';
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab) return;
  if (isRestrictedUrl(tab.url)) return;

  if (on) {
    await sendToTab(tabId, {
      reqtype: 'set-cloak',
      enable: true,
      settings: settingsForContent()
    });
    if (!options.skipWasp && isTrue(S.wpEnable) && isTrue(S.wpFollowCloak)) {
      await wpApply(tabId);
    }
  } else {
    // Starting a fresh uncloaked state clears any manual WaspLine-off
    // override for this tab.
    wasplineOffTabs.delete(tabKey(tab));
    await sendToTab(tabId, { reqtype: 'set-cloak', enable: false });
    if (!options.skipWasp && isTrue(S.wpEnable) && isTrue(S.wpFollowCloak)) {
      await wpReset(tabId);
    }
  }
  await updateAction(tabId, on);
}

async function wpApply(tabId, options = {}) {
  if (!isTrue(S.wpEnable)) return false;
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab || isRestrictedUrl(tab.url)) return false;
  const key = tabKey(tab);
  // A manual off override survives navigation; automatic follow-cloak
  // application must respect it. A manual apply clears the override.
  if (!options.manual && wasplineOffTabs.has(key)) return false;
  // Update state before the async message so a quick second hotkey press
  // sees the intended on/off state instead of racing the first apply.
  wasplineTabs.add(key);
  if (options.manual) wasplineOffTabs.delete(key);
  await saveTabState();
  await sendToTab(tabId, {
    reqtype: 'waspline-apply',
    settings: wasplineSettings()
  });
  await setWaspBadge(tabId, true);
  return true;
}

async function wpReset(tabId, options = {}) {
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (tab) {
    const key = tabKey(tab);
    // Update state before awaiting the message so rapid toggles are stable.
    wasplineTabs.delete(key);
    if (options.manual) wasplineOffTabs.add(key);
    await saveTabState();
    await sendToTab(tabId, { reqtype: 'waspline-reset' });
  }
  await setWaspBadge(tabId, false);
}

async function wpToggle(tab) {
  if (!tab || !tab.id) return;
  const key = tabKey(tab);
  if (wasplineTabs.has(key)) await wpReset(tab.id, { manual: true });
  else await wpApply(tab.id, { manual: true });
}

// ---------------------------------------------------------------------------
// Main DP toggle logic (ported from DP)
// ---------------------------------------------------------------------------

async function dpHandle(tab) {
  if (!tab || isRestrictedUrl(tab.url)) return;
  const domain = extractDomainFromURL(tab.url);
  const check = domainCheck(domain);

  if (isTrue(S.global) && check !== '1') {
    const currentlyOn = isTrue(S.enable);
    await saveSettings({ enable: currentlyOn ? 'false' : 'true' });
    await recursiveCloak(!currentlyOn, true);
    return;
  }

  const key = tabKey(tab);
  const currentlyCloaked = cloakedTabs.has(key);
  await saveSettings({ enable: 'true' });

  if (currentlyCloaked) {
    await magician(false, tab.id);
    cloakedTabs.delete(key);
    uncloakedTabs.add(key);
  } else {
    await magician(true, tab.id);
    cloakedTabs.add(key);
    uncloakedTabs.delete(key);
  }
  await saveTabState();
}

async function recursiveCloak(enable, global, tabId) {
  if (global) {
    const tabs = await chrome.tabs.query({});
    for (const tab of tabs) {
      if (!tab.id || isRestrictedUrl(tab.url)) continue;
      let enabletemp = enable;
      const check = domainCheck(extractDomainFromURL(tab.url));
      if (enabletemp && check === '0') enabletemp = false;
      else if (!enabletemp && check === '1') enabletemp = true;
      await magician(enabletemp, tab.id);
      const key = tabKey(tab);
      if (enabletemp) {
        cloakedTabs.add(key);
        uncloakedTabs.delete(key);
      } else {
        cloakedTabs.delete(key);
        uncloakedTabs.add(key);
      }
    }
    await saveTabState();
  } else if (tabId) {
    await magician(enable, tabId);
  }
}

async function toggleParanoid(tab) {
  if (!tab || !tab.id) return;
  if (S.savedsfwmode === '') {
    await saveSettings({
      savedsfwmode: S.sfwmode,
      sfwmode: 'Paranoid',
      enable: 'true'
    });
    if (isTrue(S.global)) {
      await recursiveCloak(true, true);
    } else {
      await magician(true, tab.id);
      const key = tabKey(tab);
      uncloakedTabs.delete(key);
      cloakedTabs.add(key);
      await saveTabState();
    }
  } else {
    await saveSettings({ sfwmode: S.savedsfwmode, savedsfwmode: '' });
    await dpHandle(tab);
  }
}

// ---------------------------------------------------------------------------
// Hotkeys
// ---------------------------------------------------------------------------

async function hotkeyChange() {
  await refreshBrowserShortcuts();
  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    if (!tab.id || isRestrictedUrl(tab.url)) continue;
    sendToTab(tab.id, { reqtype: 'set-hotkeys', hotkeys: hotkeyState() }, { frameId: 0 }).catch(
      () => {}
    );
  }
}

// ---------------------------------------------------------------------------
// Context menus
// ---------------------------------------------------------------------------

async function setupContextMenus() {
  await chrome.contextMenus.removeAll();
  chrome.contextMenus.create({
    id: 'dp-whitelist',
    title: chrome.i18n.getMessage('whitelistdomain') || 'Whitelist this Domain',
    contexts: ['action']
  });
  chrome.contextMenus.create({
    id: 'dp-blacklist',
    title: chrome.i18n.getMessage('blacklistdomain') || 'Blacklist this Domain',
    contexts: ['action']
  });
  chrome.contextMenus.create({
    id: 'dp-remove-list',
    title: chrome.i18n.getMessage('removelist') || 'Remove Domain from Lists',
    contexts: ['action']
  });
  chrome.contextMenus.create({
    id: 'dp-waspline',
    title: 'WaspLine: apply/remove on this tab',
    contexts: ['page', 'action']
  });
  chrome.contextMenus.create({
    id: 'dp-open-pdf',
    title: 'Open in WaspLine PDF Reader',
    contexts: ['page', 'link']
  });
  if (isTrue(S.showContext)) {
    chrome.contextMenus.create({
      id: 'dp-open-safe',
      title: chrome.i18n.getMessage('opensafely') || 'Safely open in new tab',
      contexts: ['link', 'image']
    });
  }
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  await ensureReady();
  if (!tab || !tab.id) return;
  if (info.menuItemId === 'dp-whitelist') {
    if (!tab.url || tab.url.substring(0, 4) !== 'http') return;
    await domainHandler(extractDomainFromURL(tab.url), 0);
    if (isTrue(S.enable)) await magician(false, tab.id);
  } else if (info.menuItemId === 'dp-blacklist') {
    if (!tab.url || tab.url.substring(0, 4) !== 'http') return;
    await domainHandler(extractDomainFromURL(tab.url), 1);
    if (isTrue(S.enable)) await magician(true, tab.id);
  } else if (info.menuItemId === 'dp-remove-list') {
    if (!tab.url || tab.url.substring(0, 4) !== 'http') return;
    await domainHandler(extractDomainFromURL(tab.url), 2);
    if (isTrue(S.enable)) {
      const flag = S.newPages === 'Cloak' || isTrue(S.global);
      await magician(flag, tab.id);
    }
  } else if (info.menuItemId === 'dp-open-safe') {
    await newCloak(info, tab);
  } else if (info.menuItemId === 'dp-waspline') {
    await wpToggle(tab);
  } else if (info.menuItemId === 'dp-open-pdf') {
    const url = info.linkUrl || info.pageUrl || tab.url;
    await openPdfReader(url, tab);
  }
});

async function newCloak(info, tab) {
  await saveSettings({ enable: 'true' });
  const url = info.mediaType ? info.srcUrl : info.linkUrl;
  if (!url) return;
  const created = await chrome.tabs.create({ url });
  if (!created || !created.id) return;
  cloakedTabs.add(tabKey(created));
  await saveTabState();
  await recursiveCloak(true, isTrue(S.global), created.id);
}

// ---------------------------------------------------------------------------
// PDF auto-open
// ---------------------------------------------------------------------------

function pdfExceptionDomains() {
  return String(S.pdfExceptions || '')
    .split(/[\n,]+/)
    .map((s) =>
      s
        .trim()
        .replace(/^[a-z]+:\/\//i, '')
        .replace(/\/.*$/, '')
        .replace(/^\*\./, '')
        .replace(/:\d+$/, '')
        .toLowerCase()
    )
    .filter(Boolean);
}

function isPdfException(url) {
  const exceptions = pdfExceptionDomains();
  if (!exceptions.length) return false;
  let host = '';
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch (_) {
    return false;
  }
  return exceptions.some((domain) => {
    const d = domain.toLowerCase();
    return host === d || host.endsWith('.' + d);
  });
}

// We intentionally do not use a declarativeNetRequest redirect for PDFs:
// DNR cannot inspect Content-Disposition, so file.pdf attachments would be
// intercepted too. Instead, onHeadersReceived inspects the response and only
// redirects genuine, non-attachment PDFs. This also makes per-domain
// exceptions and the attachment switch behave correctly.
async function updatePdfRules() {
  try {
    if (chrome.declarativeNetRequest) {
      await chrome.declarativeNetRequest.updateDynamicRules({
        removeRuleIds: [PDF_RULE_ID]
      });
    }
  } catch (_) {
    // ignore
  }
}

const pdfRedirecting = new Map();
const pdfBypassTabs = new Set();

function maybeRedirectPdf(details) {
  if (!isTrue(S.pdfAutoOpen)) return;
  if (details.tabId < 0 || details.type !== 'main_frame') return;
  if (details.url.startsWith(chrome.runtime.getURL('pdf-reader.html'))) return;
  if (pdfBypassTabs.has(details.tabId)) return;
  if (isPdfException(details.url)) return;
  if (pdfRedirecting.get(details.tabId) === details.url) return;

  const headers = details.responseHeaders || [];
  const contentType = headers.find(
    (h) => h.name.toLowerCase() === 'content-type'
  );
  const disposition = headers.find(
    (h) => h.name.toLowerCase() === 'content-disposition'
  );
  const ct = (contentType && contentType.value) || '';
  const looksLikePdfUrl = /\.pdf(?:[?#]|$)/i.test(details.url);
  const isPdf =
    /application\/(?:x-)?pdf/i.test(ct) ||
    (!ct && looksLikePdfUrl) ||
    (/application\/octet-stream/i.test(ct) && looksLikePdfUrl);
  if (!isPdf) return;

  if (isTrue(S.pdfSkipAttachments)) {
    if (disposition && /attachment/i.test(disposition.value || '')) return;
  }

  pdfRedirecting.set(details.tabId, details.url);
  setTimeout(() => {
    if (pdfRedirecting.get(details.tabId) === details.url) {
      pdfRedirecting.delete(details.tabId);
    }
  }, 10000);
  const reader = chrome.runtime.getURL(
    'pdf-reader.html?file=' + encodeURIComponent(details.url)
  );
  chrome.tabs.update(details.tabId, { url: reader }).catch(() => {});
}

chrome.webRequest.onHeadersReceived.addListener(
  (details) => {
    // In MV3 the service worker may have just woken up. Wait for settings
    // before deciding, otherwise pdfAutoOpen=false could be ignored on the
    // first request after a worker restart.
    ensureReady()
      .then(() => maybeRedirectPdf(details))
      .catch(() => {});
  },
  { urls: ['http://*/*', 'https://*/*', 'file://*/*'] },
  ['responseHeaders']
);

async function openPdfReader(url, tab) {
  if (!url) return;
  const reader = chrome.runtime.getURL(
    'pdf-reader.html?file=' + encodeURIComponent(url)
  );
  if (tab && tab.id) {
    await chrome.tabs.update(tab.id, { url: reader }).catch(() => {});
  } else {
    await chrome.tabs.create({ url: reader });
  }
}

// ---------------------------------------------------------------------------
// Settings changed (options page)
// ---------------------------------------------------------------------------

async function onSettingsChanged() {
  await loadSettings();
  await setupContextMenus();
  await updatePdfRules();
  await refreshAllIcons();
  await hotkeyChange();

  if (!isTrue(S.wpEnable)) {
    for (const key of Array.from(wasplineTabs)) {
      const tabId = Number(key.split('|')[1]);
      if (tabId) await wpReset(tabId);
    }
  }

  // Re-apply settings to tabs that are actually cloaked (or everywhere in
  // global mode). Do not suddenly cloak every tab just because newPages is
  // set to "Cloak".
  if (isTrue(S.global)) {
    await recursiveCloak(isTrue(S.enable), true);
  } else {
    for (const key of Array.from(cloakedTabs)) {
      const tabId = Number(key.split('|')[1]);
      if (!tabId) continue;
      const tab = await chrome.tabs.get(tabId).catch(() => null);
      if (!tab || isRestrictedUrl(tab.url)) {
        cloakedTabs.delete(key);
        continue;
      }
      if (enabled(tab)) {
        await magician(true, tabId);
      } else {
        await magician(false, tabId);
        cloakedTabs.delete(key);
      }
    }
  }
  await saveTabState();
}

// ---------------------------------------------------------------------------
// Message dispatch
// ---------------------------------------------------------------------------

async function getTabState(tab) {
  await refreshBrowserShortcuts();
  const key = tabKey(tab);
  const on = enabled(tab);
  if (on && !cloakedTabs.has(key)) {
    cloakedTabs.add(key);
    await saveTabState();
  }
  return {
    enable: on,
    settings: settingsForContent(),
    waspline: {
      enable:
        wasplineTabs.has(key) &&
        !wasplineOffTabs.has(key) &&
        isTrue(S.wpEnable),
      settings: wasplineSettings()
    },
    hotkeys: hotkeyState(),
    showIcon: S.showIcon
  };
}

async function handleMessage(msg, sender) {
  await ensureReady();
  const tab = sender && sender.tab;

  switch (msg.reqtype) {
    case 'get-tab-state':
      if (!tab) return {};
      return await getTabState(tab);

    case 'get-settings':
      return settingsForContent();

    case 'toggle':
      await dpHandle(tab);
      return { ok: true };

    case 'toggleparanoid':
      await toggleParanoid(tab);
      return { ok: true };

    case 'waspline-toggle':
      await wpToggle(tab);
      return { ok: true };

    case 'waspline-apply':
      if (tab) await wpApply(tab.id);
      return { ok: true };

    case 'waspline-reset':
      if (tab) await wpReset(tab.id);
      return { ok: true };

    case 'settings-changed':
      await onSettingsChanged();
      return { ok: true };

    case 'get-all-settings':
      return { settings: S, whiteList, blackList };

    case 'domain-add':
      await domainHandler(msg.domain, msg.action);
      return { ok: true, whiteList, blackList };

    case 'get-lists':
      return { whiteList, blackList };

    case 'open-options':
      chrome.runtime.openOptionsPage();
      return { ok: true };

    case 'open-pdf-reader':
      await openPdfReader(msg.url || (tab && tab.url), tab);
      return { ok: true };

    case 'open-pdf-original': {
      if (!msg.url) return { ok: false };
      // Open in a fresh tab and mark it so the PDF auto-open listener does
      // not bounce the user straight back into the reader.
      const created = await chrome.tabs.create({ url: 'about:blank' });
      if (created && created.id) {
        pdfBypassTabs.add(created.id);
        setTimeout(() => pdfBypassTabs.delete(created.id), 20000);
        await chrome.tabs.update(created.id, { url: msg.url }).catch(() => {});
      }
      return { ok: true };
    }

    default:
      return {};
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || !msg.reqtype) return false;
  handleMessage(msg, sender)
    .then((result) => sendResponse(result || {}))
    .catch((err) => {
      console.warn('DP message failed', msg.reqtype, err);
      sendResponse({ error: String(err) });
    });
  return true;
});

// ---------------------------------------------------------------------------
// Tab lifecycle
// ---------------------------------------------------------------------------

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  await ensureReady();
  if (!tab || !tab.id) return;

  if (changeInfo.status === 'loading') {
    const key = tabKey(tab);
    const on = enabled(tab);
    await updateAction(tabId, on);

    if (isRestrictedUrl(tab.url)) return;

    if (on) {
      // Cloak CSS immediately, but let the "complete" event apply WaspLine
      // once the DOM is ready (avoids applying twice during page load).
      await magician(true, tabId, { skipWasp: true });
      cloakedTabs.add(key);
      uncloakedTabs.delete(key);
      if (!isTrue(S.global) && !isTrue(S.enable)) {
        await saveSettings({ enable: 'true' });
      }
    } else {
      if (isTrue(S.enableStickiness)) {
        let sticky = false;
        if (tab.openerTabId) {
          sticky = cloakedTabs.has(tab.windowId + '|' + tab.openerTabId);
        } else {
          const active = await chrome.tabs.query({
            active: true,
            windowId: tab.windowId
          });
          sticky =
            active[0] &&
            cloakedTabs.has(tab.windowId + '|' + active[0].id);
        }
        if (sticky && domainCheck(extractDomainFromURL(tab.url)) !== '0') {
          await magician(true, tabId, { skipWasp: true });
          cloakedTabs.add(key);
          uncloakedTabs.delete(key);
          await saveTabState();
          return;
        }
      }
      if (!uncloakedTabs.has(key)) uncloakedTabs.add(key);
      cloakedTabs.delete(key);
    }
    await saveTabState();
  }

  if (changeInfo.status === 'complete') {
    const key = tabKey(tab);
    if (
      isTrue(S.wpEnable) &&
      (wasplineTabs.has(key) || (cloakedTabs.has(key) && isTrue(S.wpFollowCloak)))
    ) {
      await wpApply(tab.id);
    }
  }
});

chrome.tabs.onRemoved.addListener(async (tabId, removeInfo) => {
  const key = removeInfo.windowId + '|' + tabId;
  cloakedTabs.delete(key);
  uncloakedTabs.delete(key);
  wasplineTabs.delete(key);
  wasplineOffTabs.delete(key);
  pdfRedirecting.delete(tabId);
  pdfBypassTabs.delete(tabId);
  await saveTabState();
});

chrome.action.onClicked.addListener(async (tab) => {
  await ensureReady();
  await dpHandle(tab);
});

// ---------------------------------------------------------------------------
// Browser commands (chrome://extensions/shortcuts)
// ---------------------------------------------------------------------------

async function activeTab() {
  const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return tabs[0] || null;
}

function isPdfReaderTab(tab) {
  if (!tab || !tab.url) return false;
  return tab.url.startsWith(chrome.runtime.getURL('pdf-reader.html'));
}

async function sendPdfCommand(tabId, command) {
  const message = { reqtype: 'pdf-command', command };
  try {
    await chrome.tabs.sendMessage(tabId, message);
    return;
  } catch (_) {
    // Fall through to the extension-page broadcast below.
  }
  try {
    await chrome.runtime.sendMessage({ ...message, targetTabId: tabId });
  } catch (_) {
    // Reader tab may have gone away.
  }
}

async function handleCommand(command) {
  const tab = await activeTab();
  const reader = isPdfReaderTab(tab);

  switch (command) {
    case 'toggle-cloak':
      if (!isTrue(S.enableToggle)) return;
      if (reader) await sendPdfCommand(tab.id, 'toggle-waspline');
      else if (tab) await dpHandle(tab);
      break;

    case 'toggle-waspline':
      if (!isTrue(S.enableToggle)) return;
      if (reader) await sendPdfCommand(tab.id, 'layout-text');
      else if (tab) await wpToggle(tab);
      break;

    case 'toggle-paranoid':
      if (!isTrue(S.enableToggle)) return;
      if (!reader && tab) await toggleParanoid(tab);
      break;

    case 'open-options':
      chrome.runtime.openOptionsPage();
      break;

    case 'open-pdf-reader':
      chrome.tabs.create({ url: chrome.runtime.getURL('pdf-reader.html') });
      break;

    case 'pdf-layout-text':
      if (reader) await sendPdfCommand(tab.id, 'layout-text');
      break;

    case 'pdf-toggle-invert':
      if (reader) await sendPdfCommand(tab.id, 'toggle-invert');
      break;
  }
}

chrome.commands.onCommand.addListener(async (command) => {
  await ensureReady();
  await handleCommand(command);
});

// ---------------------------------------------------------------------------
// Startup
// ---------------------------------------------------------------------------

async function init() {
  await loadSettings();
  await loadTabState();
  await refreshBrowserShortcuts();
  await setupContextMenus();
  await updatePdfRules();
  await refreshAllIcons();
}

function ensureReady() {
  if (!readyPromise) {
    readyPromise = init().catch((err) => {
      console.warn('DP background init failed', err);
      readyPromise = null;
    });
  }
  return readyPromise;
}

chrome.runtime.onInstalled.addListener(() => {
  readyPromise = null;
  ensureReady();
});

chrome.runtime.onStartup.addListener(() => {
  readyPromise = null;
  ensureReady();
});

chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== 'local') return;
  await loadSettings();
  if (changes.pdfAutoOpen || changes.pdfExceptions) await updatePdfRules();
  if (changes.iconType || changes.iconTitle || changes.showIcon) {
    await refreshAllIcons();
  }
});

// Wake the service worker and restore state.
ensureReady();