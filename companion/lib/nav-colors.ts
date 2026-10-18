/* The ONE place raw colour values are allowed.
 *
 * React Navigation's chrome (tab bar, status bar) takes colour props, not
 * classNames, so these few values cannot come from the Tailwind tokens. They are
 * hand-kept in sync with global.css. If you change --background or --border
 * there, change them here too - there is no compiler that will catch it.
 *
 * Do NOT reach for this file from a screen. Screens use classNames. */
export const NAV = {
  light: { bg: '#FFFFFF', border: '#E3E3E3', muted: '#6B6B6B', fg: '#0A0A0A' },
  dark: { bg: '#0D0D0D', border: '#292929', muted: '#949494', fg: '#F5F5F5' },
};
