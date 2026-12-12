// Runs before first paint so there is no white flash in dark mode. Only a display preference is stored.
(function () {
  try { var t = localStorage.getItem('theme') || 'light'; document.documentElement.setAttribute('data-theme', t === 'dark' || t === 'system' ? t : 'light'); } catch (e) { document.documentElement.setAttribute('data-theme', 'light'); }
})();
