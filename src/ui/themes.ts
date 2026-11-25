/** Color themes (styles/themes.css). The first is the default. */
export const THEMES = [
  { id: 'martell-dark', label: 'Fidelis Dark', mode: 'dark' },
  { id: 'martell-light', label: 'Fidelis Light', mode: 'light' },
  { id: 'midnight', label: 'Midnight', mode: 'dark' },
  { id: 'graphite', label: 'Graphite', mode: 'dark' },
  { id: 'nord', label: 'Nord', mode: 'dark' },
  { id: 'dracula', label: 'Dracula', mode: 'dark' },
  { id: 'one-dark', label: 'One Dark', mode: 'dark' },
  { id: 'tokyo-night', label: 'Tokyo Night', mode: 'dark' },
  { id: 'catppuccin-mocha', label: 'Catppuccin Mocha', mode: 'dark' },
  { id: 'catppuccin-latte', label: 'Catppuccin Latte', mode: 'light' },
  { id: 'github-dark', label: 'GitHub Dark', mode: 'dark' },
  { id: 'github-light', label: 'GitHub Light', mode: 'light' },
  { id: 'solarized-dark', label: 'Solarized Dark', mode: 'dark' },
  { id: 'solarized-light', label: 'Solarized Light', mode: 'light' },
  { id: 'gruvbox-dark', label: 'Gruvbox Dark', mode: 'dark' },
  { id: 'gruvbox-light', label: 'Gruvbox Light', mode: 'light' },
  { id: 'sepia', label: 'Sepia', mode: 'light' },
  { id: 'high-contrast', label: 'High Contrast', mode: 'dark' },
] as const;

export type ThemeId = (typeof THEMES)[number]['id'];

export function applyTheme(theme: string): void {
  const known = THEMES.some((t) => t.id === theme) ? theme : THEMES[0].id;
  document.documentElement.dataset.theme = known;
}
