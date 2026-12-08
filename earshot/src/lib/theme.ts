export type Theme = 'system' | 'light' | 'dark';

export function applyTheme(t: Theme = (localStorage.getItem('earshot.theme') as Theme) || 'system') {
  const dark = t === 'dark' || (t === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', dark ? '#101113' : '#F5F3EE'));
}
