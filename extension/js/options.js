// Decreased Productivity + WaspLine Reader — options page (MV3)

var version = (function () {
  var xhr = new XMLHttpRequest();
  xhr.open('GET', chrome.runtime.getURL('manifest.json'), false);
  xhr.send(null);
  return JSON.parse(xhr.responseText).version;
})();

var DEFAULT_SETTINGS = {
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
  pdfAutoOpen: 'true',
  pdfDefaultView: 'layout',
  pdfDark: 'false',
  pdfSkipAttachments: 'true',
  pdfExceptions: '',
  pdfOverlayButton: 'true'
};

var settings = {};
var error = false;
var oldglobalstate = false;
var settingnames = [];
var recordingTarget = null;

var CHECKBOXES = [
  'enable',
  'global',
  'enableToggle',
  'enableStickiness',
  'disableFavicons',
  'hidePageTitles',
  'showUnderline',
  'collapseimage',
  'removeBold',
  'showContext',
  'showIcon',
  'showUpdateNotifications',
  'wpEnable',
  'wpFollowCloak',
  'wpUseDpText',
  'wpAutoContrast',
  'wpIncludeHeadings',
  'pdfAutoOpen',
  'pdfDark',
  'pdfSkipAttachments',
  'pdfOverlayButton'
];

var ELEMENTS = [
  'newPages',
  'sfwmode',
  'font',
  'customfont',
  'fontsize',
  's_bg',
  's_text',
  's_link',
  's_table',
  'pageTitleText',
  'maxwidth',
  'maxheight',
  'iconType',
  'iconTitle',
  'customcss',
  'hotkey',
  'paranoidhotkey',
  'wpHotkey',
  'wpMode',
  'wpGradientSize',
  'wpColor1',
  'wpColor2',
  'wpTextColor',
  'pdfDefaultView',
  'pdfExceptions'
];

function isTrue(value) {
  return value === true || value === 'true' || value === 1 || value === '1';
}

function storageGet(defaults) {
  return new Promise(function (resolve) {
    chrome.storage.local.get(defaults || null, function (result) {
      resolve(result || {});
    });
  });
}

function storageSet(values) {
  return new Promise(function (resolve) {
    chrome.storage.local.set(values, function () {
      resolve();
    });
  });
}

function sendBg(message) {
  return new Promise(function (resolve) {
    chrome.runtime.sendMessage(message, function (response) {
      resolve(response || {});
    });
  });
}

async function migrateLegacySettings() {
  var existing = await storageGet(null);
  var patch = {};
  try {
    for (var i = 0; i < localStorage.length; i++) {
      var key = localStorage.key(i);
      if (key && typeof existing[key] === 'undefined' && key !== 'version') {
        patch[key] = localStorage.getItem(key);
      }
    }
  } catch (_) {
    // localStorage may be unavailable.
  }
  if (Object.keys(patch).length) await storageSet(patch);
}

document.addEventListener('DOMContentLoaded', function () {
  $('#tabs').tabs();

  $('#o1').slider({
    min: 0,
    max: 1,
    step: 0.05,
    slide: function (event, ui) {
      $('#opacity1').val(ui.value);
      opacitytest();
    },
    stop: function (event, ui) {
      if (ui.value == 0) $('#collapseimageblock').show();
      else $('#collapseimageblock').hide();
      saveOptions();
    }
  });
  $('#o2').slider({
    min: 0,
    max: 1,
    step: 0.05,
    slide: function (event, ui) {
      $('#opacity2').val(ui.value);
      opacitytest();
    },
    stop: function (event, ui) {
      saveOptions();
    }
  });

  setupHotkeyRecorders();

  $('.i18_save, .i18_savecolours').click(saveOptions);
  $('.i18_revertcolours').click(revertColours);
  $('.i18_addwhitelist').click(function () {
    addList(0);
  });
  $('.i18_addblacklist').click(function () {
    addList(1);
  });
  $('.i18_clear').click(function () {
    if ($(this).parent().find('strong').hasClass('i18_whitelist')) listclear(0);
    else listclear(1);
  });

  $(
    '#enable, #enableToggle, #enableStickiness, #disableFavicons, #hidePageTitles, #showUnderline, #collapseimage, #removeBold, #showContext, #showIcon, #showUpdateNotifications, #wpEnable, #wpFollowCloak, #wpUseDpText, #wpAutoContrast, #wpIncludeHeadings, #pdfAutoOpen, #pdfDark, #pdfSkipAttachments, #pdfOverlayButton'
  ).click(saveOptions);

  $('#iconTitle, #customcss').blur(saveOptions);
  $('#s_bg, #s_text, #s_link, #s_table').keyup(updateDemo);
  $('#s_text').keyup(updateWaspPreview);
  $('#global').click(saveOptions);
  $('#wpUseDpText').click(updateWaspPreview);

  $('#opacity1').blur(function () {
    intValidate(this, 0.05);
    if (this.value == 0) $('#collapseimageblock').show();
    else $('#collapseimageblock').hide();
    opacitytest();
  });
  $('#opacity2').blur(function () {
    intValidate(this, 0.5);
    opacitytest();
  });
  $('#maxwidth, #maxheight').blur(function () {
    intValidate(this);
  });
  $('#pageTitleText').blur(pageTitleValidation);

  $('#font').change(function () {
    updateDemo();
  });

  $('#iconType').change(function () {
    $('#sampleicon').attr('src', 'img/addressicon/' + $(this).val() + '.png');
  });

  $('#fontsize').change(fontsizeValidation);
  $('#newPages, #sfwmode, #font, #iconType, #wpMode, #pdfDefaultView').change(saveOptions);
  $('#wpGradientSize').on('input', function () {
    $('#wpGradientSizeValue').text($(this).val());
    updateWaspPreview();
  });
  $('#wpGradientSize').on('change', saveOptions);
  $('#wpColor1, #wpColor2, #wpTextColor').on('input', updateWaspPreview);
  $('#wpColor1, #wpColor2, #wpTextColor').on('change', saveOptions);

  $('#s_preset').change(function () {
    stylePreset($(this).val());
  });

  $('#openPdfReader').click(function () {
    chrome.tabs.create({ url: chrome.runtime.getURL('pdf-reader.html') });
  });

  $('#openBrowserShortcuts').click(openBrowserShortcuts);

  $('#settingsall').click(settingsall);
  $('#importsettings').click(settingsImport);
  $('#savetxt').click(downloadtxt);
  $('.i18_close').click(closeOptions);

  colorPickLoad('s_bg');
  colorPickLoad('s_text');
  colorPickLoad('s_link');
  colorPickLoad('s_table');

  loadOptions();
});

function setupHotkeyRecorders() {
  var keysettings = {
    is_solitary: true,
    is_unordered: true,
    is_exclusive: true,
    prevent_repeat: true,
    is_sequence: false,
    is_counting: false
  };

  ['hotkey', 'paranoidhotkey', 'wpHotkey'].forEach(function (id) {
    var listener = new window.keypress.Listener($('#' + id), keysettings);
    listener.register_many(combos);
  });

  $('#hotkey, #paranoidhotkey, #wpHotkey').on('focus', function () {
    recordingTarget = this.id;
  });

  $('#hotkeyrecord').click(function () {
    recordingTarget = 'hotkey';
    $('#hotkey').val('').focus();
  });
  $('#paranoidhotkeyrecord').click(function () {
    recordingTarget = 'paranoidhotkey';
    $('#paranoidhotkey').val('').focus();
  });
  $('#wpHotkeyrecord').click(function () {
    recordingTarget = 'wpHotkey';
    $('#wpHotkey').val('').focus();
  });
}

function keyhandle(keypressed) {
  if (!recordingTarget) return;
  var id = recordingTarget;
  recordingTarget = null;
  $('#' + id).val(keypressed.toUpperCase());
  saveOptions();
}

function loadCheckbox(id) {
  var el = document.getElementById(id);
  if (el) el.checked = isTrue(settings[id]);
}

function loadElement(id) {
  var el = $('#' + id);
  if (el.length) el.val(settings[id]);
}

function saveCheckbox(id) {
  var el = document.getElementById(id);
  if (el) settings[id] = el.checked ? 'true' : 'false';
}

function saveElement(id) {
  var el = $('#' + id);
  if (el.length) settings[id] = el.val();
}

function closeOptions() {
  window.open('', '_self', '');
  window.close();
}

function settingsall() {
  selectAll('settingsexport');
}

function selectAll(id) {
  $('#' + id).select();
}

function i18load() {
  $('#title').html('Decreased Productivity + WaspLine');
  $('.i18_default').html(chrome.i18n.getMessage('default'));
  $('.i18_enable').html(chrome.i18n.getMessage('enable'));
  $('.i18_enabled').html(chrome.i18n.getMessage('enabled'));
  $('.i18_disabled').html(chrome.i18n.getMessage('disabled'));
  $('.i18_globalmode').html(chrome.i18n.getMessage('globalmode'));
  $('.i18_globalmode2').html(chrome.i18n.getMessage('globalmode2'));
  $('.i18_globalmode3').html(chrome.i18n.getMessage('globalmode3'));
  $('.i18_cloak').html(chrome.i18n.getMessage('cloak'));
  $('.i18_uncloak').html(chrome.i18n.getMessage('uncloak'));
  $('.i18_level').html(chrome.i18n.getMessage('level'));
  $('.i18_paranoid').html(chrome.i18n.getMessage('paranoid'));
  $('.i18_sfw0').html(chrome.i18n.getMessage('sfw0'));
  $('.i18_sfw1').html(chrome.i18n.getMessage('sfw1'));
  $('.i18_sfw2').html(chrome.i18n.getMessage('sfw2'));
  $('.i18_nsfw').html(chrome.i18n.getMessage('nsfw'));
  $('.i18_toggle').html(chrome.i18n.getMessage('toggle'));
  $('.i18_toggle2').html(chrome.i18n.getMessage('toggle2'));
  $('.i18_toggle_hotkey').html(chrome.i18n.getMessage('hotkey'));
  $('.i18_toggle_paranoidhotkey').html(chrome.i18n.getMessage('paranoidhotkey'));
  $('.i18_hotkey_record').val(chrome.i18n.getMessage('hotkey_record'));
  $('.i18_opacity').html(chrome.i18n.getMessage('opacity'));
  $('.i18_collapseimage').html(chrome.i18n.getMessage('collapseimage'));
  $('.i18_opacity2').html(chrome.i18n.getMessage('opacity2'));
  $('.i18_unhovered').html(chrome.i18n.getMessage('unhovered'));
  $('.i18_hovered').html(chrome.i18n.getMessage('hovered'));
  $('.i18_stickiness').html(chrome.i18n.getMessage('stickiness'));
  $('.i18_stickiness2').html(chrome.i18n.getMessage('stickiness2'));
  $('.i18_favicons').html(chrome.i18n.getMessage('favicons'));
  $('.i18_hidetitles').html(chrome.i18n.getMessage('hidetitles'));
  $('.i18_showimages').html(chrome.i18n.getMessage('showimages'));
  $('.i18_showimages2').html(chrome.i18n.getMessage('showimages2'));
  $('.i18_showunderline').html(chrome.i18n.getMessage('showunderline'));
  $('.i18_removebold').html(chrome.i18n.getMessage('removebold'));
  $('.i18_showcontext').html(chrome.i18n.getMessage('showcontext'));
  $('.i18_showcontext2').html(chrome.i18n.getMessage('showcontext2'));
  $('.i18_showicon').html(chrome.i18n.getMessage('showicon'));
  $('.i18_showicon2').html(chrome.i18n.getMessage('showicon2'));
  $('.i18_showicon_type').html(chrome.i18n.getMessage('showicon_type'));
  $('.i18_showicon_type2').html(chrome.i18n.getMessage('showicon_type2'));
  $('.i18_showicon_title').html(chrome.i18n.getMessage('showicon_title'));
  $('.i18_showupdate').html(chrome.i18n.getMessage('showupdate'));
  $('.i18_showupdate2').html(chrome.i18n.getMessage('showupdate2'));
  $('.i18_font').html(chrome.i18n.getMessage('font'));
  $('.i18_customfont').html(chrome.i18n.getMessage('customfont'));
  $('.i18_fontsize').html(chrome.i18n.getMessage('fontsize'));
  $('.i18_color').html(chrome.i18n.getMessage('color'));
  $('.i18_colorpresets').html(chrome.i18n.getMessage('colorpresets'));
  $('.i18_colorpresetselect').html('-- ' + chrome.i18n.getMessage('colorpresetselect') + ' --');
  $('.i18_colorbackground').html(chrome.i18n.getMessage('colorbackground'));
  $('.i18_colortext').html(chrome.i18n.getMessage('colortext'));
  $('.i18_colorlink').html(chrome.i18n.getMessage('colorlink'));
  $('.i18_colortable').html(chrome.i18n.getMessage('colortable'));
  $('.i18_c1').html(chrome.i18n.getMessage('white') + ' - ' + chrome.i18n.getMessage('blue'));
  $('.i18_c2').html(chrome.i18n.getMessage('white') + ' - ' + chrome.i18n.getMessage('gray'));
  $('.i18_c3').html(chrome.i18n.getMessage('gray') + ' - ' + chrome.i18n.getMessage('blue'));
  $('.i18_c4').html(chrome.i18n.getMessage('lightred') + ' - ' + chrome.i18n.getMessage('paleblue'));
  $('.i18_c5').html(chrome.i18n.getMessage('darkbrown') + ' - ' + chrome.i18n.getMessage('offwhite'));
  $('.i18_c6').html(chrome.i18n.getMessage('black') + ' - ' + chrome.i18n.getMessage('blue'));
  $('.i18_c7').html(chrome.i18n.getMessage('black') + ' - ' + chrome.i18n.getMessage('green'));
  $('.i18_c8').html(chrome.i18n.getMessage('black') + ' - ' + chrome.i18n.getMessage('red'));
  $('.i18_c9').html(chrome.i18n.getMessage('black') + ' - ' + chrome.i18n.getMessage('pink'));
  $('.i18_c10').html(chrome.i18n.getMessage('white') + ' - ' + chrome.i18n.getMessage('green'));
  $('.i18_demo').html(chrome.i18n.getMessage('demo'));
  $('.i18_test1').html(chrome.i18n.getMessage('test1'));
  $('.i18_test2').html(chrome.i18n.getMessage('test2'));
  setText('.i18_savecolours', chrome.i18n.getMessage('savecolours'));
  setText('.i18_revertcolours', chrome.i18n.getMessage('revertcolours'));
  $('.i18_domain').html(chrome.i18n.getMessage('domain'));
  setText('.i18_addwhitelist', '+ ' + chrome.i18n.getMessage('whitelist'));
  setText('.i18_addblacklist', '+ ' + chrome.i18n.getMessage('blacklist'));
  $('.i18_whitelist').html(chrome.i18n.getMessage('whitelist'));
  $('.i18_blacklist').html(chrome.i18n.getMessage('blacklist'));
  $('.i18_clear').html(chrome.i18n.getMessage('clear'));
  setText('.i18_save', chrome.i18n.getMessage('save'));
  setText('.i18_close', chrome.i18n.getMessage('close'));
  $('#customcssdesc').html(chrome.i18n.getMessage('customcss'));
}

// Set the visible label on either an <input type="button"> or a <button>.
function setText(selector, text) {
  $(selector).each(function () {
    if (this.tagName === 'INPUT') this.value = text;
    else this.textContent = text;
  });
}

function formatShortcut(shortcut) {
  if (!shortcut) return [];
  return shortcut
    .replace(/\s*\+\s*/g, '+')
    .split('+')
    .filter(Boolean)
    .map(function (part) {
      return part.length === 1 ? part.toUpperCase() : part;
    });
}

function renderShortcuts() {
  var list = document.getElementById('shortcut-list');
  if (!list) return;
  if (!chrome.commands || !chrome.commands.getAll) {
    list.innerHTML = '<p class="note">This browser does not expose shortcut settings.</p>';
    return;
  }
  chrome.commands.getAll(function (commands) {
    list.innerHTML = '';
    (commands || []).forEach(function (command) {
      if (!command.name || command.name === '_execute_action') return;
      var row = document.createElement('div');
      row.className = 'shortcut-row' + (command.shortcut ? '' : ' unassigned');
      var label = document.createElement('span');
      label.textContent = command.description || command.name;
      row.appendChild(label);
      var keys = document.createElement('span');
      keys.className = 'shortcut-keys';
      formatShortcut(command.shortcut).forEach(function (part) {
        var kbd = document.createElement('kbd');
        kbd.textContent = part;
        keys.appendChild(kbd);
      });
      if (!command.shortcut) {
        var kbd = document.createElement('kbd');
        kbd.textContent = 'Not set';
        keys.appendChild(kbd);
      }
      row.appendChild(keys);
      list.appendChild(row);
    });
    if (!list.children.length) {
      list.innerHTML = '<p class="note">No browser commands are registered.</p>';
    }
  });
}

function openBrowserShortcuts() {
  var edge = /Edg\//.test(navigator.userAgent);
  var target = edge
    ? 'edge://extensions/shortcuts'
    : 'chrome://extensions/shortcuts';
  chrome.tabs.create({ url: target }, function () {
    if (chrome.runtime.lastError) {
      notification('Open ' + target + ' in the address bar to edit shortcuts.');
    }
  });
}

async function loadOptions() {
  document.title = 'DP + WaspLine Options';
  i18load();
  var pill = document.getElementById('versionPill');
  if (pill) pill.textContent = 'v' + version;
  renderShortcuts();

  await migrateLegacySettings();
  settings = await storageGet(DEFAULT_SETTINGS);
  settings = Object.assign({}, DEFAULT_SETTINGS, settings);

  oldglobalstate = settings.global;
  CHECKBOXES.forEach(loadCheckbox);
  ELEMENTS.forEach(loadElement);

  if ($('#hotkey').val()) $('#hotkey').val($('#hotkey').val().toUpperCase());
  if ($('#paranoidhotkey').val()) $('#paranoidhotkey').val($('#paranoidhotkey').val().toUpperCase());
  if ($('#wpHotkey').val()) $('#wpHotkey').val($('#wpHotkey').val().toUpperCase());

  if ($('#global').is(':checked')) $('#newPagesRow').css('display', 'none');
  if ($('#showIcon').is(':checked')) $('.discreeticonrow').show();
  if ($('#enableToggle').is(':checked')) $('#hotkeyrow, #paranoidhotkeyrow').show();
  $('#sampleicon').attr('src', 'img/addressicon/' + $('#iconType').val() + '.png');
  if (!$('#hidePageTitles').is(':checked')) $('#pageTitle').css('display', 'none');
  if ($('#opacity1').val() == 0) $('#collapseimageblock').css('display', 'block');
  if (
    $('#sfwmode').val() == 'SFW' ||
    $('#sfwmode').val() == 'SFW1' ||
    $('#sfwmode').val() == 'SFW2'
  )
    $('#opacityrow').show();
  if ($('#font').val() == '-Custom-') {
    if ($('#customfont').val()) $('#customfontrow').show();
    else {
      $('#font').val('Arial');
      $('#customfontrow').hide();
    }
  }

  $('#wpGradientSizeValue').text($('#wpGradientSize').val());
  updateWaspPreview();
  listUpdate();
  opacitytest();
  updateDemo();
}

function isValidColor(hex) {
  return /^[0-9a-f]{3,6}$/i.test(hex);
}

async function saveOptions() {
  updateDemo();

  if (!$('#enable').is(':checked') && !$('#global').is(':checked')) {
    $('#enable').prop('checked', true);
  }
  if ($('#global').is(':checked')) $('#newPagesRow').css('display', 'none');
  else $('#newPagesRow').css('display', 'block');
  if ($('#enableToggle').is(':checked')) $('#hotkeyrow, #paranoidhotkeyrow').show();
  else $('#hotkeyrow, #paranoidhotkeyrow').hide();
  if ($('#hidePageTitles').is(':checked')) $('#pageTitle').css('display', 'block');
  else $('#pageTitle').css('display', 'none');
  if (
    $('#sfwmode').val() == 'SFW' ||
    $('#sfwmode').val() == 'SFW1' ||
    $('#sfwmode').val() == 'SFW2'
  )
    $('#opacityrow').fadeIn('fast');
  else $('#opacityrow').hide();
  if ($('#font').val() == '-Custom-') $('#customfontrow').show();
  else $('#customfontrow').hide();
  if (!$('#hotkey').val()) $('#hotkey').val('CTRL SHIFT K');
  if (!$('#paranoidhotkey').val()) $('#paranoidhotkey').val('ALT P');
  if (!$('#wpHotkey').val()) $('#wpHotkey').val('CTRL SHIFT L');

  var patch = {};
  CHECKBOXES.forEach(function (id) {
    saveCheckbox(id);
    patch[id] = settings[id];
  });
  ELEMENTS.forEach(function (id) {
    saveElement(id);
    patch[id] = settings[id];
  });

  if ($('#showIcon').is(':checked')) $('.discreeticonrow').show();
  else $('.discreeticonrow').hide();

  if (
    isValidColor($('#s_text').val()) &&
    isValidColor($('#s_bg').val()) &&
    isValidColor($('#s_table').val()) &&
    isValidColor($('#s_link').val())
  ) {
    patch.s_text = $('#s_text').val();
    patch.s_bg = $('#s_bg').val();
    patch.s_table = $('#s_table').val();
    patch.s_link = $('#s_link').val();
    error = false;
  } else {
    error = true;
  }

  $('#customcss').val($('#customcss').val().replace(/\s*<([^>]+)>\s*/gi, ''));
  patch.customcss = $('#customcss').val();

  await storageSet(patch);
  settings = Object.assign({}, settings, patch);
  await sendBg({ reqtype: 'settings-changed' });

  updateExport();
  oldglobalstate = settings.global;
  if (!error) notification(chrome.i18n.getMessage('saved'));
  else notification(chrome.i18n.getMessage('invalidcolour'));
}

function opacitytest() {
  $('#o1').slider('option', 'value', $('#opacity1').val());
  $('#o2').slider('option', 'value', $('#opacity2').val());
  $('.sampleimage').css({ opacity: $('#opacity1').val() });
  $('.sampleimage')
    .unbind('mouseenter mouseleave')
    .hover(
      function () {
        $(this).css('opacity', $('#opacity2').val());
      },
      function () {
        $(this).css('opacity', $('#opacity1').val());
      }
    );
}

function intValidate(elm, val) {
  if (!is_int(elm.value)) {
    notification(chrome.i18n.getMessage('invalidnumber'));
    elm.value = val;
  } else saveOptions();
}

function is_int(value) {
  return value != '' && !isNaN(value);
}

function pageTitleValidation() {
  if ($.trim($('#pageTitleText').val()) == '') $('#pageTitleText').val('Google Chrome');
  else saveOptions();
}

function fontsizeValidation() {
  if (!is_int($.trim($('#fontsize').val()))) $('#fontsize').val('12');
  updateDemo();
}

function notification(msg) {
  if (!msg) return;
  $('#message').html(msg).stop().fadeIn('slow').delay(2000).fadeOut('slow');
}

function truncText(str) {
  if (str.length > 16) return str.substr(0, 16) + '...';
  return str;
}

function updateDemo() {
  if ($('#disableFavicons').is(':checked'))
    $('#demo_favicon').attr('style', 'visibility: hidden');
  else $('#demo_favicon').removeAttr('style');
  if ($('#hidePageTitles').is(':checked'))
    $('#demo_title').text(truncText($('#pageTitleText').val()));
  else $('#demo_title').text(chrome.i18n.getMessage('demo') + ' Page');
  $('#demo_content').css('backgroundColor', $('#s_bg').val());
  $('#t_link').css('color', $('#s_link').val());
  $('#test table').css('border', '1px solid #' + $('#s_table').val());
  $('#t_table, #demo_content h1').css('color', $('#s_text').val());
  if ($('#font').val() == '-Custom-' && $('#customfont').val()) {
    $('#t_table, #demo_content h1').css({
      'font-family': $('#customfont').val(),
      'font-size': $('#fontsize').val()
    });
  } else if ($('#font').val() != '-Unchanged-' && $('#font').val() != '-Custom-') {
    $('#t_table, #demo_content h1').css({
      'font-family': $('#font').val(),
      'font-size': $('#fontsize').val()
    });
  } else {
    $('#t_table, #demo_content h1').css({
      'font-family': 'Arial, sans-serif',
      'font-size': '12px'
    });
  }
  if ($('#hidePageTitles').is(':checked'))
    $('#t_link').css('textDecoration', 'underline');
  if ($('#removeBold').is(':checked'))
    $('#demo_content h1').css('font-weight', 'normal');
  else $('#demo_content h1').css('font-weight', 'bold');
  if ($('#showUnderline').is(':checked'))
    $('#t_link').css('textDecoration', 'underline');
  else $('#t_link').css('textDecoration', 'none');
  if ($('#sfwmode').val() == 'Paranoid')
    $('.sampleimage').attr('style', 'visibility: hidden');
  else if ($('#sfwmode').val() == 'NSFW')
    $('.sampleimage').attr('style', 'visibility: visible; opacity: 1 !important;').unbind();
  else opacitytest();
}

function updateWaspPreview() {
  var c1 = $('#wpColor1').val() || '#0000FF';
  var c2 = $('#wpColor2').val() || '#FF0000';
  var base = $('#wpUseDpText').is(':checked')
    ? '#' + ($('#s_text').val() || '000000')
    : $('#wpTextColor').val() || '#000000';
  $('#wp-preview').css({
    'background-image': 'linear-gradient(90deg, ' + c1 + ', ' + base + ', ' + c2 + ')',
    '-webkit-background-clip': 'text',
    'background-clip': 'text',
    color: 'transparent',
    '-webkit-text-fill-color': 'transparent',
    'font-weight': '600',
    'line-height': '1.6'
  });
}

function stylePreset(s) {
  if (!s) return;
  var bg = 'FFFFFF';
  var text = '000000';
  var link = '000099';
  var table = 'cccccc';
  switch (s) {
    case 'White - Gray':
      text = 'AAAAAA';
      link = 'AAAAAA';
      table = 'AAAAAA';
      break;
    case 'White - Green':
      link = '008000';
      break;
    case 'Gray - Blue':
      bg = 'EEEEEE';
      break;
    case 'Light Red - Pale Blue':
      bg = 'FFEEE3';
      text = '555';
      link = '7F75AA';
      break;
    case 'Black - Blue':
      bg = '000000';
      text = 'FFFFFF';
      link = '36F';
      table = '333333';
      break;
    case 'Dark Brown - Off-White':
      bg = '2c2c2c';
      text = 'e5e9a8';
      link = '5cb0cc';
      table = '7f7f7f';
      break;
    case 'Black - Green':
      bg = '000000';
      text = 'FFFFFF';
      link = '00FF00';
      table = '333333';
      break;
    case 'Black - Red':
      bg = '000000';
      text = 'FFFFFF';
      link = 'FF0000';
      table = '333333';
      break;
    case 'Black - Pink':
      bg = '000000';
      text = 'FFFFFF';
      link = 'FF1CAE';
      table = '333333';
      break;
  }
  $('#s_bg').val(bg);
  $('#s_text').val(text);
  $('#s_link').val(link);
  $('#s_table').val(table);
  updateDemo();
}

async function addList(type) {
  var domain = $('#url').val().toLowerCase();
  if (
    !domain.match(
      /^(?:[\-\w\*\?]+(\.[\-\w\*\?]+)*|((25[0-5]|2[0-4][0-9]|1[0-9]{2}|[0-9]{1,2})\.){3}(25[0-5]|2[0-4][0-9]|1[0-9]{2}|[0-9]{1,2})|\[[A-Fa-f0-9:.]+\])?$/g
    )
  ) {
    $('#listMsg')
      .html(chrome.i18n.getMessage('invaliddomain'))
      .stop()
      .fadeIn('slow')
      .delay(2000)
      .fadeOut('slow');
  } else {
    await sendBg({ reqtype: 'domain-add', domain: domain, action: type });
    $('#url').val('');
    $('#listMsg')
      .html(
        [chrome.i18n.getMessage('whitelisted'), chrome.i18n.getMessage('blacklisted')][type] +
          ' ' +
          domain +
          '.'
      )
      .stop()
      .fadeIn('slow')
      .delay(2000)
      .fadeOut('slow');
    listUpdate();
    $('#url').focus();
  }
  return false;
}

async function domainRemover(domain) {
  await sendBg({ reqtype: 'domain-add', domain: domain, action: 2 });
  listUpdate();
  return false;
}

async function listUpdate() {
  var response = await sendBg({ reqtype: 'get-lists' });
  var whiteList = response.whiteList || [];
  var blackList = response.blackList || [];

  var whitelistCompiled = '';
  if (whiteList.length == 0) whitelistCompiled = '[' + chrome.i18n.getMessage('empty') + ']';
  else {
    whiteList.sort();
    for (var i in whiteList)
      whitelistCompiled +=
        '<div class="listentry">' +
        whiteList[i] +
        ' <a href="javascript:;" style="color:#f00;float:right;" rel="' +
        whiteList[i] +
        '" class="domainRemover">X</a></div>';
  }
  var blacklistCompiled = '';
  if (blackList.length == 0) blacklistCompiled = '[' + chrome.i18n.getMessage('empty') + ']';
  else {
    blackList.sort();
    for (var j in blackList)
      blacklistCompiled +=
        '<div class="listentry">' +
        blackList[j] +
        ' <a href="javascript:;" style="color:#f00;float:right;" rel="' +
        blackList[j] +
        '" class="domainRemover">X</a></div>';
  }
  $('#whitelist').html(whitelistCompiled);
  $('#blacklist').html(blacklistCompiled);
  $('.domainRemover').unbind('click');
  $('.domainRemover').click(function () {
    domainRemover($(this).attr('rel'));
  });
  updateExport();
}

async function listclear(type) {
  if (
    confirm(
      [
        chrome.i18n.getMessage('removefromwhitelist'),
        chrome.i18n.getMessage('removefromblacklist')
      ][type] + '?'
    )
  ) {
    var patch = {};
    patch[['whiteList', 'blackList'][type]] = JSON.stringify([]);
    await storageSet(patch);
    settings[['whiteList', 'blackList'][type]] = JSON.stringify([]);
    listUpdate();
  }
  return false;
}

function revertColours() {
  $('#s_bg').val(settings['s_bg']);
  $('#s_text').val(settings['s_text']);
  $('#s_link').val(settings['s_link']);
  $('#s_table').val(settings['s_table']);
  updateDemo();
}

function colorPickLoad(id) {
  $('#' + id).ColorPicker({
    onBeforeShow: function () {
      $(this).ColorPickerSetColor(this.value);
    },
    onChange: function (hsb, hex, rgb) {
      $('#' + id).val(hex);
      updateDemo();
    }
  });
}

function downloadtxt() {
  var textToWrite = $('#settingsexport').val();
  var textFileAsBlob = new Blob([textToWrite], { type: 'text/plain' });
  var fileNameToSaveAs = 'dp-waspline-settings-' + new Date().toJSON() + '.txt';
  var downloadLink = document.createElement('a');
  downloadLink.download = fileNameToSaveAs;
  downloadLink.innerHTML = 'Download File';
  downloadLink.href = window.webkitURL.createObjectURL(textFileAsBlob);
  downloadLink.click();
  downloadLink.remove();
}

async function updateExport() {
  var stored = await storageGet(null);
  $('#settingsexport').val('');
  settingnames = [];
  for (var i in stored) {
    if (stored.hasOwnProperty(i) && i != 'version') {
      settingnames.push(i);
      $('#settingsexport').val(
        $('#settingsexport').val() +
          i +
          '|' +
          String(stored[i]).replace(/(?:\r\n|\r|\n)/g, ' ') +
          '\n'
      );
    }
  }
  $('#settingsexport').val($('#settingsexport').val().slice(0, -1));
}

async function settingsImport() {
  var importError = '';
  var raw = $('#settingsimport').val();
  var settingsLines = raw.split('\n');
  if ($.trim(raw) == '') {
    notification(chrome.i18n.getMessage('pastesettings'));
    return false;
  }
  var patch = {};
  $.each(settingsLines, function (i, v) {
    if ($.trim(v) != '') {
      var settingentry = $.trim(v).split('|');
      var key = $.trim(settingentry[0]);
      if (key in DEFAULT_SETTINGS) {
        if (key == 'whiteList' || key == 'blackList') {
          var listarray = $.trim(settingentry[1])
            .replace(/(\[|\]|")/g, '')
            .split(',')
            .filter(Boolean);
          patch[key] = JSON.stringify(listarray);
        } else {
          patch[key] = $.trim(settingentry[1]);
        }
      } else {
        importError += key + ', ';
      }
    }
  });
  await storageSet(patch);
  settings = Object.assign({}, settings, patch);
  await sendBg({ reqtype: 'settings-changed' });
  await loadOptions();
  listUpdate();
  if (!importError) {
    notification(chrome.i18n.getMessage('importsuccessoptions'));
    $('#settingsimport').val('');
  } else {
    notification(
      chrome.i18n.getMessage('importsuccesscond') + importError.slice(0, -2)
    );
  }
}