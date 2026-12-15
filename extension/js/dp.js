// Decreased Productivity content script — MV3 adaptation
// Based on Decreased Productivity by Andrew Y. (https://github.com/andryou/Decreased-Productivity)

var origtitle;
var postloaddelay;
var timestamp = Math.round(new Date().getTime() / 1000.0);
var currentSettings = null;
var cloakBound = false;
var pageChromeObserver = null;
var pageChromeTimer = null;
var BLANK_FAVICON =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAAXNSR0IArs4c6QAAAAZiS0dEAP8A/wD/oL2nkwAAAAlwSFlzAAALEwAACxMBAJqcGAAAAAd0SU1FB9oFFAADATTAuQQAAAAZdEVYdENvbW1lbnQAQ3JlYXRlZCB3aXRoIEdJTVBXgQ4XAAAAEklEQVQ4y2NgGAWjYBSMAggAAAQQAAGFP6pyAAAAAElFTkSuQmCC';

function addCloak(sfw, f, fsize, u, bg, text, table, link, bold, o1, o2, collapseimage, customcss) {
  // Inject CSS into page
  var cssinject = document.createElement('style');
  cssinject.setAttribute('__decreased__', 'productivity' + timestamp);

  var curlocation = document.location.href;
  var boldcss = '';
  var fontType = '';

  if (f != 'Serif' && f != 'Monospace' && f != '-Unchanged-')
    f = '"' + f + '", sans-serif';
  if (f != '-Unchanged-')
    fontType =
      'font-size: ' + fsize + 'px !important; font-family: ' + f + ' !important; h1, h2, h3, h4, h5, h6, h7, h8 { font-size: ' + fsize + 'px !important; font-weight: bold !important; } ';

  if (bold == 'true') boldcss = 'font-weight: normal !important; ';

  // The code that does the magic
  var magic =
    'html, html *, html *[style], body *:before, body *:after { background-color: #' +
    bg +
    ' !important; border-color: #' +
    table +
    ' !important; border-collapse: collapse !important; color: #' +
    text +
    ' !important; stroke: #' +
    text +
    ' !important; fill: #' +
    bg +
    ' !important; ' +
    fontType +
    'text-decoration: none !important; -webkit-filter: initial !important; box-shadow: none !important; -webkit-box-shadow: none !important; text-shadow: none !important; ' +
    boldcss +
    '} ';
  if (curlocation.match(/^https?:\/\/www\.facebook\.com\//i)) {
    magic +=
      'html, html *:not(.img), body *:not(.img):before, body *:not(.img):after { background-image: none !important; } ';
    magic += '*:after { content: initial !important; }  ';
    if (sfw == 'SFW' || sfw == 'SFW1' || sfw == 'SFW2')
      magic += 'i.img { opacity: ' + o1 + ' !important; } i.img:hover { opacity: ' + o2 + ' !important; } ';
    else if (o1 == 0 && collapseimage == 'true')
      magic += 'i.img { display: none !important; } ';
    else if (sfw == 'Paranoid')
      magic += 'i.img { visibility: hidden !important; opacity: 0 !important; } ';
  } else {
    if (!curlocation.match(/^https?:\/\/web\.whatsapp\.com\//i))
      magic += 'html, html *, body *:before, body *:after { background-image: none !important; } ';
  }
  if (curlocation.match(/^https?:\/\/www\.engadget\.com\//i)) {
    magic += 'html, html *, html *[style], body *:before, body *:after { border-width: 0px !important; }';
  } else {
    magic += 'html, html *, html *[style], body *:before, body *:after { border-width: 1px !important; }';
  }
  magic +=
    'input[type=text],input[type=password],input[type=file],input[type=search],textarea,input[type=button],input[type=submit],#lastpass-notification button[type="button"] { border: 1px dotted #' +
    table +
    ' !important; background-color: #' +
    bg +
    ' !important; color: #' +
    text +
    ' !important; } html::selection, html *::selection { background: #888888 !important; color: #fff !important; } a { color: #' +
    link +
    ' !important; text-decoration: ';

  if (u == 'true') magic += 'underline !important; }';
  else magic += 'none !important; }';

  if (sfw == 'SFW' || sfw == 'SFW1' || sfw == 'SFW2') {
    if (o1 == 0 && collapseimage == 'true')
      magic +=
        ' iframe, img, canvas, input[type=image], path, polygon, picture { display: none !important; }';
    else
      magic +=
        ' iframe, img, canvas, input[type=image], path, polygon, picture { opacity: ' +
        o1 +
        ' !important; } iframe:hover, img:hover, input[type=image]:hover, path:hover, polygon:hover { opacity: ' +
        o2 +
        ' !important; }';
  }
  if (sfw == 'SFW') {
    if (o1 == 0 && collapseimage == 'true')
      magic += ' object, embed, param, video, audio { display: none !important; }';
    else
      magic +=
        ' object, embed, param, video, audio { opacity: ' +
        o1 +
        ' !important; } object:hover, embed:hover, param:hover, video:hover, audio:hover { opacity: ' +
        o2 +
        ' !important; }';
  }
  if (sfw == 'SFW1')
    magic += ' object, embed, param, video, audio { display: none !important; opacity: 0 !important; }';
  if (sfw == 'Paranoid')
    magic +=
      ' img, canvas, input[type=image], path, polygon, object, embed, param, video, audio, picture { display: none !important; opacity: 0 !important; } iframe { opacity: 0.05 !important; } iframe:hover { opacity: 0.5 !important; }';

  magic += ' .dp' + timestamp + '_visible { visibility: visible !important; opacity: 1 !important; }';
  magic += ' .dp' + timestamp + '_unbold { font-weight: normal !important }';
  magic +=
    ' .dp' +
    timestamp +
    '_link { color: #' +
    link +
    ' !important; background-color: #' +
    bg +
    ' !important; background-image: none !important; }';
  if (curlocation.match(/^https?:\/\/web\.whatsapp\.com\//i))
    magic +=
      ' .dp' + timestamp + '_text { color: #' + text + ' !important; background-color: #' + bg + ' !important; }';
  else
    magic +=
      ' .dp' +
      timestamp +
      '_text { color: #' +
      text +
      ' !important; background-color: #' +
      bg +
      ' !important; background-image: none !important; }';
  magic += ' .dp' + timestamp + '_hide { display: none !important }';

  if (curlocation.match(/^https?:\/\/www\.(?:facebook\.com|facebookcorewwwi\.onion)\//i)) {
    magic +=
      ' ._52c6, ._5ine, .__cy, .fbPhotosPhotoTagboxes, ._jfi, ._5vb_ ._5aqh::before { position: initial !important; } ';
    magic += ' ._4zoz._4zoz._4zoz, ._559p { clear: both !important; } ';
    magic += ' ._2yq ._4-u2::before { background-color: transparent !important; } ';
    magic += ' ._2-sx { position: absolute !important; top: 0 !important; left: 0 !important; } ';
    magic +=
      ' ._4d3w._2nw8 ._4g9v, ._4d3w._2nw8 ._4g9v *, ._4d3w._2nw8 .snowliftOverlayBar, ._4d3w .rightButtons .overlayBarButtons, ._4d3w .rightButtons .overlayBarButtons * { background-color: transparent !important; } ';
    magic += ' ._1ift { pointer-events: initial !important; } ';
    magic += ' ._3htz { display: none !important; } ';
  } else if (curlocation.match(/^https?:\/\/www\.youtube\.com\//i)) {
    magic += ' .ytp-gradient-top, .ytp-gradient-bottom { display: none !important; } ';
    magic +=
      ' .ytp-chrome-top, .ytp-title, .ytp-title *, .ytp-chrome-bottom[style], .ytp-chrome-bottom * { background-color: transparent !important; } ';
    magic +=
      ' .ytp-play-button:not(.ytp-play-button-playlist)::before, .ytp-fullscreen-button::after { display: none !important; } ';
    magic +=
      ' .like-button-renderer-like-button:before, .like-button-renderer-dislike-button:before, .yt-high-contrast-mode-white .yt-uix-button-subscribe-branded:before { content: "" !important; }';
  } else if (curlocation.match(/^https?:\/\/www\.instagram\.com\//i)) {
    magic += ' ._ovg3g, ._njmhc { position: initial !important; } ._sppa1 { display: none !important; } ';
  } else if (curlocation.match(/^https?:\/\/web\.whatsapp\.com\//i)) {
    magic +=
      ' .app > div, .app > div > div, .app > div > div > span { background-color: transparent !important; } ';
    magic += ' .message-in { float: none !important; } ';
    magic += ' .msg { clear: both !important; } ';
    magic += ' .copyable-text, .copyable-text > div { background-color: transparent !important; } ';
    magic += ' .message-in, .message-out { border: 1px dotted #' + table + ' !important; } ';
    magic +=
      ' .drawer-manager, .drawer-manager > .pane { background-color: transparent !important; } ';
    magic += ' .video-thumb, .video-thumb > div { background-color: transparent !important; } ';
    magic += ' .message-out .tail-container { display: none !important; } ';
    if (sfw == 'SFW' || sfw == 'SFW1' || sfw == 'SFW2') {
      magic +=
        ' div[data-asset-intro-image="true"] { opacity: ' +
        o1 +
        ' !important; } div[data-asset-intro-image="true"]:hover { opacity: ' +
        o2 +
        ' !important; } ';
      magic += ' .icon { opacity: ' + o1 + ' !important; } .icon:hover { opacity: ' + o2 + ' !important; } ';
      magic +=
        ' .video-thumb > div { opacity: ' +
        o1 +
        ' !important; } .video-thumb > div:hover { opacity: ' +
        o2 +
        ' !important; } ';
      magic +=
        ' .emojik { opacity: ' + o1 + ' !important; } .emojik:hover { opacity: ' + o2 + ' !important; } ';
    } else if (sfw == 'Paranoid')
      magic += ' div[data-asset-intro-image="true"] { display: none !important; } ';
    magic += ' .copyable-text img { pointer-events: initial !important; } ';
  } else if (curlocation.match(/^https?:\/\/twitter\.com\//i)) {
    magic +=
      ' .QuoteTweet, .QuoteTweet *, #playerContainer, #playerContainer *, .Gallery, .Gallery * { background-color: transparent !important; } ';
    if (sfw != 'Paranoid' && sfw != 'SFW1')
      magic += ' #playerContainer video { opacity: 1 !important; } ';
    magic +=
      ' .Grid--withGutter>.Grid-cell { margin-right: -1px !important; margin-left: -1px !important; } ';
  } else if (curlocation.match(/^https?:\/\/plus\.google\.com\//i)) {
    magic += ' .x2 { position: initial !important; } ';
  } else if (curlocation.match(/^https?:\/\/www\.engadget\.com\//i)) {
    magic += ' .o-hit { cursor: initial !important; } ';
    magic += ' .o-hit .o-hit__link { position: initial !important; } ';
  } else if (curlocation.match(/^https?:\/\/.+\.wikia\.com\//i)) {
    magic +=
      ' body.background-dynamic.skin-oasis::after, body.background-dynamic.skin-oasis::before { background-image: none !important; } ';
  } else if (
    curlocation.match(
      /^https?:\/\/.*\.?((lifehack|gawk)er|deadspin|jalopnik|gizmodo|jezebel|kotaku)\.com\//i
    )
  ) {
    magic += ' .img-border:after { position: initial !important; } ';
  } else if (curlocation.match(/^https?:\/\/www\.reddit\.com\//i)) {
    magic +=
      ' .res-nightmode #header-bottom-right { background-color: #' +
      bg +
      ' !important; border-color: #' +
      table +
      ' !important; } ';
    magic +=
      ' .RES-keyNav-activeElement, .RES-keyNav-activeElement .md-container, .res-commentBoxes .comment, .res-commentBoxes .comment .comment, .res-commentBoxes .comment .comment .comment, .res-commentBoxes .comment .comment .comment .comment, .res-commentBoxes .comment .comment .comment .comment .comment, .res-commentBoxes .comment .comment .comment .comment .comment .comment, .res-commentBoxes .comment .comment .comment .comment .comment .comment .comment, .res-commentBoxes .comment .comment .comment .comment .comment .comment .comment .comment, .res-commentBoxes .comment .comment .comment .comment .comment .comment .comment .comment .comment, .res-commentBoxes .comment .comment .comment .comment .comment .comment .comment .comment .comment .comment  { background-color: #' +
      bg +
      ' !important; border-color: #' +
      table +
      ' !important; } ';
    magic +=
      ' .res-nightmode .link, .res-nightmode .RES-keyNav-activeElement, .res-nightmode .RES-keyNav-activeElement .md-container, .res-nightmode.res-commentBoxes .comment, .res-nightmode.res-commentBoxes .comment .comment, .res-nightmode.res-commentBoxes .comment .comment .comment, .res-nightmode.res-commentBoxes .comment .comment .comment .comment, .res-nightmode.res-commentBoxes .comment .comment .comment .comment .comment, .res-nightmode.res-commentBoxes .comment .comment .comment .comment .comment .comment, .res-nightmode.res-commentBoxes .comment .comment .comment .comment .comment .comment .comment, .res-nightmode.res-commentBoxes .comment .comment .comment .comment .comment .comment .comment .comment, .res-nightmode.res-commentBoxes .comment .comment .comment .comment .comment .comment .comment .comment .comment, .res-nightmode.res-commentBoxes .comment .comment .comment .comment .comment .comment .comment .comment .comment .comment { background-color: #' +
      bg +
      ' !important; border-color: #' +
      table +
      ' !important; } ';
    magic +=
      ' .res-nightmode #header-bottom-right a, .res-nightmode a.title, .res-nightmode a.title:visited, .res-nightmode .RES-keyNav-activeElement > .tagline, .res-nightmode .RES-keyNav-activeElement .md-container > .md, .res-nightmode .RES-keyNav-activeElement .md-container > .md p, .res-nightmode #search input[type="text"] { color: #' +
      text +
      ' !important; } ';
    magic += ' .usertext-edit textarea { border: 1px dotted #' + table + ' !important; } ';
  }

  if (customcss) magic += customcss.replace(/(?:\r\n|\r|\n)/g, ' ');
  removeCss('initialstealth' + timestamp);
  if (jQuery("style[__decreased__='productivity" + timestamp + "']").length) {
    jQuery("style[__decreased__='productivity" + timestamp + "']").remove();
    jQuery('[__decreased__]').each(function () {
      jQuery(this)
        .removeClass(
          'dp' +
            timestamp +
            '_visible dp' +
            timestamp +
            '_unbold dp' +
            timestamp +
            '_link dp' +
            timestamp +
            '_text dp' +
            timestamp +
            '_hide'
        )
        .removeAttr('__decreased__');
    });
  }
  cssinject.innerText = magic;
  document.documentElement.appendChild(cssinject, null);
}

function dpPostLoad(dpheight, dpwidth, sfwmode, bold) {
  if (dpwidth > 0 && dpheight > 0) {
    jQuery("img:not([__decreased__='image" + timestamp + "'])").each(function () {
      jQuery(this).attr('__decreased__', 'image' + timestamp);
      if (this.width <= dpwidth && this.height <= dpheight)
        jQuery(this).addClass('dp' + timestamp + '_visible');
      else if (sfwmode == 'Paranoid') jQuery(this).addClass('dp' + timestamp + '_hide');
    });
  }
  if (bold == 'true') {
    jQuery("a:not([__decreased__='link" + timestamp + "'])")
      .addClass('dp' + timestamp + '_link dp' + timestamp + '_unbold')
      .attr('__decreased__', 'link' + timestamp);
    jQuery('body *:not([__decreased__])')
      .addClass('dp' + timestamp + '_text dp' + timestamp + '_unbold')
      .attr('__decreased__', 'element' + timestamp);
  } else {
    jQuery("a:not([__decreased__='link" + timestamp + "'])")
      .addClass('dp' + timestamp + '_link')
      .attr('__decreased__', 'link' + timestamp);
    jQuery('body *:not([__decreased__])')
      .addClass('dp' + timestamp + '_text')
      .attr('__decreased__', 'element' + timestamp);
  }
}

function removeCss(name) {
  if (typeof name === 'undefined')
    jQuery("style[__decreased__='productivity" + timestamp + "']").remove();
  else jQuery("style[__decreased__='" + name + "']").remove();
  if (typeof name === 'undefined') {
    stopPageChromeWatcher();
    faviconrestore();
    titleRestore();
    jQuery('body').unbind('DOMSubtreeModified.decreasedproductivity' + timestamp);
    cloakBound = false;
    jQuery('[__decreased__]').each(function () {
      jQuery(this)
        .removeClass(
          'dp' +
            timestamp +
            '_visible dp' +
            timestamp +
            '_unbold dp' +
            timestamp +
            '_link dp' +
            timestamp +
            '_text dp' +
            timestamp +
            '_hide'
        )
        .removeAttr('__decreased__');
    });
  }
}

function applyCloak(settings) {
  if (!settings) return;
  currentSettings = settings;

  // Page-chrome treatments must run every time the cloak is applied, not just
  // on the initial load: cloaking an already-open tab (toolbar icon, hotkey, or
  // a settings change) goes through the "set-cloak" path below, which used to
  // skip these and leave the real favicon/title visible.
  if (settings.disableFavicons === 'true') faviconblank();
  else faviconrestore();
  if (settings.hidePageTitles === 'true') {
    replaceTitle(settings.pageTitleText);
    titleBind(settings.pageTitleText);
  } else {
    titleRestore();
  }
  if (settings.disableFavicons === 'true' || settings.hidePageTitles === 'true')
    startPageChromeWatcher();
  else stopPageChromeWatcher();

  addCloak(
    settings.sfwmode,
    settings.font,
    settings.fontsize,
    settings.showUnderline,
    settings.s_bg,
    settings.s_text,
    settings.s_table,
    settings.s_link,
    settings.removeBold,
    settings.opacity1,
    settings.opacity2,
    settings.collapseimage,
    settings.customcss
  );

  var after = function () {
    dpPostLoad(
      settings.maxwidth,
      settings.maxheight,
      settings.sfwmode,
      settings.removeBold
    );
    jQuery('body').unbind('DOMSubtreeModified.decreasedproductivity' + timestamp);
    jQuery('body').bind(
      'DOMSubtreeModified.decreasedproductivity' + timestamp,
      function () {
        clearTimeout(postloaddelay);
        postloaddelay = setTimeout(function () {
          dpPostLoad(
            settings.maxwidth,
            settings.maxheight,
            settings.sfwmode,
            settings.removeBold
          );
        }, 500);
      }
    );
    cloakBound = true;
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', after, { once: true });
  } else {
    after();
  }
}

function injectInitialStealth(settings) {
  if (document.getElementById('dp-initial-stealth')) return;
  var stealth = document.createElement('style');
  stealth.id = 'dp-initial-stealth';
  stealth.setAttribute('__decreased__', 'initialstealth' + timestamp);
  stealth.innerText =
    'html, html *, html *[style], body *:before, body *:after { background-color: #' +
    settings.s_bg +
    ' !important; background-image: none !important; background: #' +
    settings.s_bg +
    ' !important; } html * { visibility: hidden !important; }';
  document.documentElement.appendChild(stealth, null);
}

// Favicon.js - Change favicon dynamically [http://ajaxify.com/run/favicon].
function faviconblank() {
  var head = document.head || document.getElementsByTagName('head')[0];
  if (!head) {
    // Head has not been parsed yet; try again shortly.
    setTimeout(faviconblank, 50);
    return;
  }
  faviconclear();
  var link = document.getElementById('decreasedproductivity' + timestamp);
  if (!link) {
    link = document.createElement('link');
    link.type = 'image/x-icon';
    link.id = 'decreasedproductivity' + timestamp;
    head.appendChild(link);
  }
  if (link.getAttribute('rel') !== 'shortcut icon')
    link.setAttribute('rel', 'shortcut icon');
  if (link.getAttribute('href') !== BLANK_FAVICON)
    link.setAttribute('href', BLANK_FAVICON);
}

function faviconclear() {
  jQuery("link[rel='shortcut icon'], link[rel='icon']").each(function () {
    // Never strip our own blank icon; pages re-add theirs and we re-run this.
    if (this.id && this.id.indexOf('decreasedproductivity') === 0) return;
    jQuery(this).attr('data-rel', jQuery(this).attr('rel')).removeAttr('rel');
  });
}

function faviconrestore() {
  jQuery('link#decreasedproductivity' + timestamp).remove();
  jQuery("link[data-rel='shortcut icon'], link[data-rel='icon']").each(function () {
    jQuery(this).attr('rel', jQuery(this).attr('data-rel')).removeAttr('data-rel');
  });
}

function replaceTitle(text) {
  if (document.title != text) {
    if (document.title && !origtitle) origtitle = document.title;
    document.title = text;
  }
}

function titleBind(text) {
  jQuery('title').unbind('DOMSubtreeModified.decreasedproductivity' + timestamp);
  jQuery('title').bind(
    'DOMSubtreeModified.decreasedproductivity' + timestamp,
    function () {
      replaceTitle(text);
    }
  );
}

function titleRestore() {
  jQuery('title').unbind('DOMSubtreeModified.decreasedproductivity' + timestamp);
  if (origtitle) document.title = origtitle;
}

// Re-apply the fake title/blank favicon. Dynamic apps (Gmail, web apps) rewrite
// these after load, which is why a one-time apply is not enough.
function enforcePageChrome() {
  if (!currentSettings) return;
  if (currentSettings.hidePageTitles === 'true')
    replaceTitle(currentSettings.pageTitleText);
  if (currentSettings.disableFavicons === 'true') faviconblank();
}

function stopPageChromeWatcher() {
  if (pageChromeObserver) {
    pageChromeObserver.disconnect();
    pageChromeObserver = null;
  }
  if (pageChromeTimer) {
    clearInterval(pageChromeTimer);
    pageChromeTimer = null;
  }
}

function startPageChromeWatcher() {
  stopPageChromeWatcher();
  var head = document.head || document.getElementsByTagName('head')[0];
  if (head && window.MutationObserver) {
    pageChromeObserver = new MutationObserver(function () {
      enforcePageChrome();
    });
    pageChromeObserver.observe(head, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['rel', 'href']
    });
  }
  // Fallback for pages that update the title without a head mutation we catch.
  pageChromeTimer = setInterval(enforcePageChrome, 1000);
}

function normalizeCombo(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/command|cmd|meta/g, 'ctrl')
    .replace(/\+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

var hotkeyTargets = null;
var hotkeyListenerBound = false;

function parseHotkey(value) {
  var parts = String(value || '')
    .toLowerCase()
    .split(/[\s+]+/)
    .filter(Boolean);
  var combo = { ctrl: false, alt: false, shift: false, meta: false, key: '' };
  for (var i = 0; i < parts.length; i++) {
    var p = parts[i];
    if (p === 'ctrl' || p === 'control') combo.ctrl = true;
    else if (p === 'alt' || p === 'option') combo.alt = true;
    else if (p === 'shift') combo.shift = true;
    else if (p === 'command' || p === 'cmd' || p === 'meta') combo.meta = true;
    else combo.key = p;
  }
  return combo.key ? combo : null;
}

function hotkeyMatches(event, combo) {
  if (String(event.key || '').toLowerCase() !== combo.key) return false;
  return (
    event.ctrlKey === combo.ctrl &&
    event.altKey === combo.alt &&
    event.shiftKey === combo.shift &&
    event.metaKey === combo.meta
  );
}

function onHotkeyKeydown(event) {
  if (!hotkeyTargets) return;
  for (var i = 0; i < hotkeyTargets.length; i++) {
    if (hotkeyMatches(event, hotkeyTargets[i].combo)) {
      event.preventDefault();
      event.stopPropagation();
      sendMessage({ reqtype: hotkeyTargets[i].reqtype });
      return;
    }
  }
}

function hotkeySet(hotkeys) {
  // A native capture-phase listener is more robust than the old keypress
  // library and behaves the same as a browser command would.
  if (!hotkeyListenerBound) {
    hotkeyListenerBound = true;
    window.addEventListener('keydown', onHotkeyKeydown, true);
  }
  hotkeyTargets = [];
  if (!hotkeys || hotkeys.enableToggle !== 'true') return;
  var browser = hotkeys.browser || {};
  var entries = [
    { combo: hotkeys.hotkey, owner: browser.cloak, reqtype: 'toggle' },
    {
      combo: hotkeys.paranoidhotkey,
      owner: browser.paranoid,
      reqtype: 'toggleparanoid'
    }
  ];
  if (hotkeys.wpEnable === 'true') {
    entries.push({
      combo: hotkeys.wpHotkey,
      owner: browser.waspline,
      reqtype: 'waspline-toggle'
    });
  }
  for (var i = 0; i < entries.length; i++) {
    var combo = parseHotkey(entries[i].combo);
    if (!combo) continue;
    // Skip a binding when the browser command owns it, otherwise the action
    // would fire twice.
    if (
      entries[i].owner &&
      normalizeCombo(entries[i].combo) === entries[i].owner
    )
      continue;
    hotkeyTargets.push({ combo: combo, reqtype: entries[i].reqtype });
  }
}

function sendMessage(message, callback) {
  try {
    if (callback) chrome.runtime.sendMessage(message, callback);
    else chrome.runtime.sendMessage(message);
  } catch (_) {
    // Extension was reloaded/removed.
  }
}

// Apply WaspLine if the background asked for it when the page loads.
function applyWaspLineFromState(state) {
  if (!state || !state.enable) return;
  if (!window.WaspLine) return;
  try {
    window.WaspLine.apply(state.settings);
  } catch (err) {
    console.warn('WaspLine apply failed', err);
  }
}

// Initial state request. The background decides whether this tab is cloaked.
sendMessage({ reqtype: 'get-tab-state' }, function (response) {
  if (!response) return;
  if (response.hotkeys) hotkeySet(response.hotkeys);
  if (!response.enable || !response.settings) return;

  currentSettings = response.settings;
  injectInitialStealth(response.settings);
  applyCloak(response.settings);

  if (response.waspline) applyWaspLineFromState(response.waspline);
});

// Background-driven updates.
chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
  if (!message) return false;

  if (message.reqtype === 'set-cloak') {
    if (message.enable) {
      if (message.settings) currentSettings = message.settings;
      if (currentSettings) applyCloak(currentSettings);
    } else {
      removeCss();
    }
    sendResponse({ ok: true });
    return true;
  }

  if (message.reqtype === 'set-hotkeys') {
    hotkeySet(message.hotkeys);
    sendResponse({ ok: true });
    return true;
  }

  if (message.reqtype === 'waspline-apply') {
    if (window.WaspLine) {
      try {
        window.WaspLine.apply(message.settings);
      } catch (err) {
        console.warn('WaspLine apply failed', err);
      }
    }
    sendResponse({ ok: true });
    return true;
  }

  if (message.reqtype === 'waspline-reset') {
    if (window.WaspLine) {
      try {
        window.WaspLine.reset();
      } catch (err) {
        console.warn('WaspLine reset failed', err);
      }
    }
    sendResponse({ ok: true });
    return true;
  }

  if (message.reqtype === 'get-state') {
    sendResponse({
      cloaked: jQuery("style[__decreased__='productivity" + timestamp + "']").length > 0,
      waspline: !!(window.WaspLine && window.WaspLine.isApplied())
    });
    return true;
  }

  return false;
});