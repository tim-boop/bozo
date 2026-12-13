/* The ONE place raw colour values are allowed.
 *
 * React Navigation's chrome (tab bar, status bar) takes colour props, not
 * classNames, so these few values cannot come from the Tailwind tokens. They are
 * hand-kept in sync with global.css. If you change --background or --border
 * there, change them here too - there is no compiler that will catch it.
 *
 * Do NOT reach for this file from a screen. Screens use classNames. */
export const NAV = {
  light: { bg: '#FEFDFA', border: '#E1DBCE', muted: '#625D52', fg: '#15130F' },
  dark: { bg: '#000000', border: '#1F1C18', muted: '#ACA497', fg: '#F6F1E6' },
};
