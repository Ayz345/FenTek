/* Site adı tek yerden: değiştirmek için yalnız bu satırı düzenle. */
window.SITE_NAME = 'Bir Sonraki Santral';
(function () {
  function apply() {
    document.querySelectorAll('[data-site-name]').forEach(function (e) { e.textContent = window.SITE_NAME; });
    document.title = document.title.replace(/Karbonsuz Şebeke|Bir Sonraki Santral/, window.SITE_NAME);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', apply); else apply();
})();
