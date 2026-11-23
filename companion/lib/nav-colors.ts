/* The ONE place raw colour values are allowed.
 *
 * React Navigation's chrome (tab bar, status bar) takes colour props, not
 * classNames, so these few values cannot come from the Tailwind tokens. They are
 * hand-kept in sync with global.css. If you change --background or --border
 * there, change them here too - there is no compiler that will catch it.
 *
 * Do NOT reach for this file from a screen. Screens use classNames. */
export const NAV = {
  light: { bg: '#FFFFFF', border: '#C7C7C7', muted: '#616161', fg: '#0A0A0A' },
  dark: { bg: '#0D0D0D', border: '#474747', muted: '#A6A6A6', fg: '#F7F7F7' },
};
