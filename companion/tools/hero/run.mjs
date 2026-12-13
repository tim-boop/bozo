/* Regenerate docs/readme/hero.png from the app's tokens, fonts and fixtures.
 *
 * The renderer is Chromium, same as the screenshots. This file only builds the
 * page, serves the real font files and captures the result. */

import { createReadStream, existsSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

import { chromium } from '@playwright/test';
import { buildHero } from './content.ts';
import { renderHtml } from './render.mjs';
import { readTokens } from './tokens.mjs';

const COMPANION = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const ROOT = path.resolve(COMPANION, '..');
const DEFAULT_OUT = path.join(ROOT, 'docs/readme/hero.png');

const WIDTH = 920;
const HEIGHT = 420;
const SCALE = 2;

const CHECK = process.argv.includes('--check');
const outIndex = process.argv.indexOf('--out');
const OUT = outIndex > -1 ? path.resolve(process.argv[outIndex + 1] ?? '') : DEFAULT_OUT;
const finishIndex = process.argv.indexOf('--finish');
const FINISH = finishIndex > -1 ? process.argv[finishIndex + 1] : 'ink';

const FONTS = {
  '/fonts/instrument-400.ttf':
    'node_modules/@expo-google-fonts/instrument-sans/400Regular/InstrumentSans_400Regular.ttf',
  '/fonts/instrument-600.ttf':
    'node_modules/@expo-google-fonts/instrument-sans/600SemiBold/InstrumentSans_600SemiBold.ttf',
  '/fonts/mono-400.ttf':
    'node_modules/@expo-google-fonts/jetbrains-mono/400Regular/JetBrainsMono_400Regular.ttf',
  '/fonts/mono-700.ttf':
    'node_modules/@expo-google-fonts/jetbrains-mono/700Bold/JetBrainsMono_700Bold.ttf',
};

const hsl = (value) => (value.includes('%') ? `hsl(${value})` : value);

function colours(hero) {
  const tokens = readTokens();
  const set = hero.finish === 'ink' ? tokens.ink : tokens.paper;
  return {
    bg: hsl(set.background),
    fg: hsl(set.foreground),
    card: hsl(set.card),
    cardFg: hsl(set['card-foreground']),
    muted: hsl(set['muted-foreground']),
    dim: hsl(set.dim),
    border: hsl(set.border),
    secondary: hsl(set.secondary),
    case: hsl(set['panel-case']),
    pop: hsl(hero.swatch),
    popFg: hsl(hero.popForeground),
  };
}

function serve(html) {
  const server = createServer((req, res) => {
    if (req.url === '/' || req.url === '/index.html') {
      res.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
      });
      res.end(html);
      return;
    }
    if (req.url === '/favicon.ico') {
      res.writeHead(204);
      res.end();
      return;
    }

    const font = FONTS[req.url];
    if (!font) {
      res.writeHead(404);
      res.end('not found');
      return;
    }
    const file = path.join(COMPANION, font);
    if (!existsSync(file)) {
      res.writeHead(500);
      res.end(`missing font: ${font}`);
      return;
    }
    res.writeHead(200, { 'content-type': 'font/ttf', 'cache-control': 'no-store' });
    createReadStream(file).pipe(res);
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

function samePixels(a, b) {
  if (a.width !== b.width || a.height !== b.height) return false;
  return a.data.equals(b.data);
}

async function capture(html) {
  const { server, port } = await serve(html);
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({
      viewport: { width: WIDTH, height: HEIGHT },
      deviceScaleFactor: SCALE,
      timezoneId: 'UTC',
      locale: 'en-GB',
      colorScheme: FINISH === 'ink' ? 'dark' : 'light',
      reducedMotion: 'reduce',
    });
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'load' });
    await page.evaluate(async () => {
      await document.fonts.ready;
    });
    const loaded = await page.evaluate(() => ({
      sans: document.fonts.check('15px "Instrument Sans"'),
      mono: document.fonts.check('14px "JetBrains Mono"'),
    }));
    for (const [name, ok] of Object.entries(loaded)) {
      if (!ok) throw new Error(`font did not load: ${name}`);
    }
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    );

    if (CHECK) {
      if (!existsSync(OUT)) throw new Error(`no image to compare at ${OUT}`);
      const dir = await mkdtemp(path.join(tmpdir(), 'bozo-hero-'));
      const shot = path.join(dir, 'hero.png');
      try {
        await page.screenshot({ path: shot, type: 'png', animations: 'disabled' });
        const want = PNG.sync.read(readFileSync(OUT));
        const got = PNG.sync.read(readFileSync(shot));
        if (!samePixels(want, got)) throw new Error(`hero changed: ${OUT}`);
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
      return;
    }

    await mkdir(path.dirname(OUT), { recursive: true });
    await page.screenshot({ path: OUT, type: 'png', animations: 'disabled' });
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
}

async function main() {
  if (!['ink', 'paper'].includes(FINISH)) {
    throw new Error(`--finish must be ink or paper, got ${FINISH ?? '(nothing)'}`);
  }
  if (outIndex > -1 && !process.argv[outIndex + 1]) throw new Error('--out needs a path');

  const started = Date.now();
  const hero = buildHero(FINISH);
  const colors = colours(hero);
  const html = renderHtml(hero, colors);
  await capture(html);
  const elapsed = ((Date.now() - started) / 1000).toFixed(1);
  console.log(
    `${CHECK ? '✓ matches' : '✓ wrote'} ${path.relative(ROOT, OUT)} (${FINISH}, ${elapsed}s)`
  );
}

main().catch((err) => {
  console.error(`\n✗ ${err.message}`);
  process.exit(1);
});
