(function() {
  try {
    var p = window.location.pathname;
    var h = window.location.hash;
    if (p && p !== '/' && p !== '/index.html' && (!h || h === '#/')) {
      window.location.replace('/#' + p + (window.location.search || ''));
      return;
    }
  } catch (e) {}
  try {
    var mode = localStorage.getItem('themeMode') || localStorage.getItem('theme') || 'light';
    if (mode !== 'light' && mode !== 'dark' && mode !== 'system') {
      mode = 'light';
    }
    var isDark = mode === 'dark' || (mode === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    var root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
      root.setAttribute('data-theme', 'obsidian');
      root.style.backgroundColor = '#0C0D0E';
      root.style.colorScheme = 'dark';
    } else {
      root.classList.remove('dark');
      root.setAttribute('data-theme', 'pearl');
      root.style.backgroundColor = '#F4F5F6';
      root.style.colorScheme = 'light';
    }
    root.setAttribute('data-theme-mode', mode);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', isDark ? '#0C0D0E' : '#F4F5F6');
    }
  } catch (e) {}
})();
