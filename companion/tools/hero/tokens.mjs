/* Read the app's own colour tokens out of global.css. The hero never keeps a
 * second palette: a token rename breaks the build instead of drifting. */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const CSS = fileURLToPath(new URL('../../global.css', import.meta.url));

const REQUIRED = [
  'background',
  'foreground',
  'card',
  'card-foreground',
  'muted-foreground',
  'dim',
  'border',
  'secondary',
  'panel-case',
  'radius',
];

function block(css, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = css.match(new RegExp(`${escaped}\\s*\\{([\\s\\S]*?)\\n\\s*\\}`, 'm'));
  if (!match) throw new Error(`global.css: missing ${selector} block`);
  const vars = {};
  for (const line of match[1].replace(/\/\*[\s\S]*?\*\//g, '').split('\n')) {
    const found = line.match(/^\s*--([\w-]+)\s*:\s*([^;]+);/);
    if (found) vars[found[1]] = found[2].trim();
  }
  return vars;
}

export function readTokens() {
  const css = readFileSync(CSS, 'utf8');
  const light = block(css, ':root');
  const dark = block(css, '.dark:root');

  for (const [name, set] of [
    ['paper', light],
    ['ink', dark],
  ]) {
    for (const key of REQUIRED) {
      if (!set[key]) throw new Error(`global.css: ${name} is missing --${key}`);
    }
  }
  return { paper: light, ink: dark };
}
