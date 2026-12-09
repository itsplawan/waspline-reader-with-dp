var version = (function () {
  var xhr = new XMLHttpRequest();
  xhr.open('GET', chrome.runtime.getURL('manifest.json'), false);
  xhr.send(null);
  return JSON.parse(xhr.responseText).version;
})();

document.addEventListener('DOMContentLoaded', function () {
  $('#title').text('Decreased Productivity + WaspLine v' + version);
  $('.i18_dpoptions').val(chrome.i18n.getMessage('dpoptions'));
  $('.i18_close').val(chrome.i18n.getMessage('close'));

  $('.i18_dpoptions').click(function () {
    location.href = 'options.html';
  });
  $('.i18_close').click(closeOptions);
});

function closeOptions() {
  window.open('', '_self', '');
  window.close();
}
