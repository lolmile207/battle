const btn = document.getElementById('btn-theme');

function applyTheme(dark) {
    document.documentElement.classList.toggle('dark-mode', dark);
    if (btn) btn.textContent = dark ? 'Jour' : 'Nuit';
}

const saved = localStorage.getItem('arene_theme');
const isDark = saved ? saved === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
applyTheme(isDark);

btn?.addEventListener('click', () => {
    const next = !document.documentElement.classList.contains('dark-mode');
    localStorage.setItem('arene_theme', next ? 'dark' : 'light');
    applyTheme(next);
});