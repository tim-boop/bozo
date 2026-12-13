/* Regenerates the eight README screenshots from the real app, in Chromium.
 *
 *   node tools/screens/run.mjs             write docs/readme/screen-*.png
 *   node tools/screens/run.mjs --check     compare without writing
 *
 * The app is exported as a web bundle with Metro's screenshot aliases on. The
 * browser is seeded from fixtures.ts through localStorage, which is the same
 * store AsyncStorage uses on web, so no production module needs a test branch. */

import { spawnSync } from 'node:child_process';
import { createReadStream, existsSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromium } from '@playwright/test';
import { PNG } from 'pngjs';

import * as fixtures from './fixtures.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const COMPANION = path.resolve(HERE, '../..');
const REPO = path.resolve(COMPANION, '..');
const OUT = path.join(REPO, 'docs/readme');

const CHECK = process.argv.includes('--check');
const KEEP = process.argv.includes('--keep');

/* Pixel 7: 412 x 915 dp at 420 dpi (2.625x). */
const VIEWPORT = { width: 412, height: 915 };
const DEVICE_SCALE = 2.625;

/* Status bar and gesture nav on a Pixel 7. The app's SafeAreaProvider reads
 * these as env(safe-area-inset-*); the strip stays app background, so no phone
 * chrome enters the image. */
const SAFE_AREA = { top: 24, bottom: 16, left: 0, right: 0 };

/* The eight files README.md links, four a row: dark first, light below. */
const SHOTS = [
  {
    file: 'screen-today-dark.png',
    route: '/',
    theme: 'dark',
    accent: 'mustard',
    ready: '4 events',
  },
  {
    file: 'screen-notes-dark.png',
    route: '/notes',
    theme: 'dark',
    accent: 'mustard',
    ready: 'Pick up the parcel before six.',
  },
  {
    file: 'screen-slots-dark.png',
    route: '/slots',
    theme: 'dark',
    accent: 'mustard',
    ready: 'Studio',
  },
  {
    file: 'screen-settings-dark.png',
    route: '/settings',
    theme: 'dark',
    accent: 'mustard',
    ready: 'Whisper Tiny (Q5)',
  },
  {
    file: 'screen-today-light.png',
    route: '/',
    theme: 'light',
    accent: 'rust',
    ready: '4 events',
  },
  {
    file: 'screen-notes-light.png',
    route: '/notes',
    theme: 'light',
    accent: 'rust',
    ready: 'Pick up the parcel before six.',
  },
  {
    file: 'screen-slots-light.png',
    route: '/slots',
    theme: 'light',
    accent: 'rust',
    ready: 'Studio',
  },
  {
    file: 'screen-settings-light.png',
    route: '/settings',
    theme: 'light',
    accent: 'rust',
    ready: 'Whisper Tiny (Q5)',
  },
];

const EDGE_CSS = `
  html, body, #root {
    margin: 0 !important;
    padding: 0 !important;
    height: 100% !important;
    min-height: 100% !important;
    background: transparent !important;
  }
  html, body { overflow: hidden !important; }
  * {
    scrollbar-width: none !important;
    -ms-overflow-style: none !important;
    caret-color: transparent !important;
  }
  *::-webkit-scrollbar { display: none !important; }
  ::selection { background: transparent !important; }
`;

/* The design tokens the edge check exists to defend. The paper value is the
 * one DESIGN.md names; the app's hsl token resolves within one 8-bit step. */
const EDGE_COLOURS = {
  dark: [0, 0, 0],
  light: [0xfe, 0xfd, 0xfa],
};
const EDGE_TOLERANCE = 1;

function storageFor(theme, accent) {
  const settings = { ...fixtures.SETTINGS, theme, accentId: accent };
  return {
    [fixtures.STORAGE_KEYS.settings]: JSON.stringify(settings),
    [fixtures.STORAGE_KEYS.accounts]: JSON.stringify(fixtures.ACCOUNTS),
    [fixtures.STORAGE_KEYS.board]: JSON.stringify(fixtures.BOARD),
    [fixtures.STORAGE_KEYS.lastSync]: JSON.stringify(fixtures.LAST_SYNC),
    [fixtures.STORAGE_KEYS.notes]: JSON.stringify(fixtures.NOTES),
    [fixtures.STORAGE_KEYS.activity]: JSON.stringify(fixtures.ACTIVITY),
  };
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

function serve(root) {
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      let rel = decodeURIComponent(url.pathname);
      if (rel.endsWith('/')) rel += 'index.html';

      let file = path.join(root, rel);
      const relative = path.relative(root, file);
      if (relative.startsWith('..') || path.isAbsolute(relative)) {
        res.writeHead(403).end('forbidden');
        return;
      }

      try {
        if ((await stat(file)).isDirectory()) file = path.join(file, 'index.html');
      } catch {
        // A client-side route has no file of its own; fall through to index.html.
      }

      if (!existsSync(file)) file = path.join(root, 'index.html');
      const type = MIME[path.extname(file)] ?? 'application/octet-stream';
      res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' });
      createReadStream(file).pipe(res);
    } catch (err) {
      res.writeHead(500).end(String(err));
    }
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, port: server.address().port });
    });
  });
}

function screenshotPath(dir, shot) {
  return path.join(dir, shot.file);
}

function readPng(file) {
  return PNG.sync.read(readFileSync(file));
}

function assertEdges(file, theme) {
  const png = readPng(file);
  const expected = EDGE_COLOURS[theme];
  const close = (a, b) => Math.abs(a - b) <= EDGE_TOLERANCE;

  if (
    png.width !== Math.round(VIEWPORT.width * DEVICE_SCALE) ||
    png.height !== Math.round(VIEWPORT.height * DEVICE_SCALE)
  ) {
    throw new Error(
      `${path.basename(file)}: expected ${Math.round(VIEWPORT.width * DEVICE_SCALE)}x${Math.round(
        VIEWPORT.height * DEVICE_SCALE
      )}, got ${png.width}x${png.height}`
    );
  }

  const pixel = (x, y) => {
    const i = (y * png.width + x) * 4;
    return [png.data[i], png.data[i + 1], png.data[i + 2]];
  };

  const check = (x, y, where) => {
    const got = pixel(x, y);
    if (!got.every((v, i) => close(v, expected[i]))) {
      throw new Error(
        `${path.basename(file)}: ${where} is rgb(${got.join(', ')}), expected the ${
          theme === 'dark' ? 'ink' : 'paper'
        } edge rgb(${expected.join(', ')}). A status bar, notch, gutter or screenshot chrome got in.`
      );
    }
  };

  const w = png.width;
  const h = png.height;
  for (let x = 0; x < w; x++) check(x, 0, `top edge at x=${x}`);
  for (let y = 0; y < h; y++) check(0, y, `left edge at y=${y}`);
  for (let y = 0; y < h; y++) check(w - 1, y, `right edge at y=${y}`);
  for (let x = 0; x < w; x++) check(x, h - 1, `bottom edge at x=${x}`);
}

async function capture(browser, base, shot, outDir) {
  const storage = storageFor(shot.theme, shot.accent ?? fixtures.SETTINGS.accentId);
  const context = await browser.newContext({
    viewport: VIEWPORT,
    deviceScaleFactor: DEVICE_SCALE,
    colorScheme: shot.theme,
    reducedMotion: 'reduce',
    timezoneId: 'UTC',
    locale: 'en-GB',
  });
  const page = await context.newPage();

  const client = await context.newCDPSession(page);
  await client.send('Emulation.setSafeAreaInsetsOverride', { insets: SAFE_AREA });

  page.on('pageerror', (err) => console.error(`[browser] ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.error(`[browser] ${msg.text()}`);
  });

  await page.clock.setFixedTime(new Date(fixtures.NOW));
  await page.addInitScript(
    ({ entries }) => {
      window.localStorage.clear();
      for (const [key, value] of Object.entries(entries)) {
        window.localStorage.setItem(key, value);
      }
    },
    { entries: storage }
  );

  await page.goto(`${base}${shot.route}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(
    (theme) => document.documentElement.classList.contains('dark') === (theme === 'dark'),
    shot.theme,
    { timeout: 30_000 }
  );
  await page.getByText(shot.ready, { exact: false }).first().waitFor({
    state: 'visible',
    timeout: 30_000,
  });
  await page.evaluate(async () => {
    const wanted = [
      'InstrumentSans_400Regular',
      'InstrumentSans_500Medium',
      'InstrumentSans_600SemiBold',
      'InstrumentSans_700Bold',
      'Fraunces_400Regular',
      'Fraunces_500Medium',
      'Fraunces_600SemiBold',
      'JetBrainsMono_400Regular',
      'JetBrainsMono_500Medium',
      'JetBrainsMono_700Bold',
    ];
    await Promise.all(wanted.map((family) => document.fonts.load(`16px "${family}"`)));
    await document.fonts.ready;
  });

  const fonts = await page.evaluate(() => {
    const wanted = [
      'InstrumentSans_400Regular',
      'InstrumentSans_500Medium',
      'InstrumentSans_600SemiBold',
      'InstrumentSans_700Bold',
      'Fraunces_400Regular',
      'Fraunces_500Medium',
      'Fraunces_600SemiBold',
      'JetBrainsMono_400Regular',
      'JetBrainsMono_500Medium',
      'JetBrainsMono_700Bold',
    ];
    const loaded = [...document.fonts]
      .filter((face) => face.status === 'loaded')
      .map((face) => face.family.replaceAll('"', ''));
    return { wanted, loaded };
  });
  const missing = fonts.wanted.filter((family) => !fonts.loaded.includes(family));
  if (missing.length > 0) {
    throw new Error(
      `${shot.file}: font(s) ${missing.join(', ')} did not load; the image would use a system fallback.`
    );
  }

  await page.addStyleTag({ content: EDGE_CSS });
  await page.waitForTimeout(250);

  const file = screenshotPath(outDir, shot);
  await page.screenshot({ path: file, type: 'png', animations: 'disabled' });
  await context.close();

  assertEdges(file, shot.theme);
  return file;
}

async function main() {
  if (!existsSync(path.join(COMPANION, 'node_modules/.bin/expo'))) {
    throw new Error('Run npm ci in companion/ first.');
  }

  const exportDir = await mkdtemp(path.join(tmpdir(), 'bozo-screens-export-'));
  const captureDir = await mkdtemp(path.join(tmpdir(), 'bozo-screens-images-'));
  const started = Date.now();
  let server;

  try {
    console.log('› exporting the web bundle…');
    const exportStarted = Date.now();
    const result = spawnSync(
      path.join(COMPANION, 'node_modules/.bin/expo'),
      ['export', '--platform', 'web', '--output-dir', exportDir, '--clear'],
      {
        cwd: COMPANION,
        env: {
          ...process.env,
          CI: '1',
          EXPO_NO_TELEMETRY: '1',
          EXPO_PUBLIC_SCREENSHOT_MODE: '1',
        },
        stdio: 'inherit',
      }
    );
    if (result.status !== 0) {
      throw new Error(`expo export exited with ${result.status ?? result.signal}`);
    }
    const exportMs = Date.now() - exportStarted;

    const listening = await serve(exportDir);
    server = listening.server;
    const browser = await chromium.launch();

    try {
      const captureStarted = Date.now();
      for (const shot of SHOTS) {
        const file = await capture(browser, `http://127.0.0.1:${listening.port}`, shot, captureDir);
        console.log(`  ✓ ${shot.file}`);
        if (KEEP) console.log(`    ${file}`);
      }
      const captureMs = Date.now() - captureStarted;

      await mkdir(OUT, { recursive: true });
      const changed = [];
      for (const shot of SHOTS) {
        const generated = screenshotPath(captureDir, shot);
        const committed = screenshotPath(OUT, shot);
        const before = existsSync(committed) ? await readFile(committed) : null;
        const after = await readFile(generated);

        if (CHECK) {
          if (!before || !before.equals(after)) changed.push(shot.file);
        } else {
          await writeFile(committed, after);
        }
      }

      if (CHECK) {
        if (changed.length > 0) {
          console.error(`\n✗ ${changed.length} image(s) differ: ${changed.join(', ')}`);
          process.exitCode = 1;
        } else {
          console.log('\n✓ screenshots match the committed images');
        }
      } else {
        console.log(`\n✓ wrote ${SHOTS.length} images to docs/readme/`);
      }

      const totalMs = Date.now() - started;
      console.log(
        `  export ${(exportMs / 1000).toFixed(1)}s · capture ${(captureMs / 1000).toFixed(
          1
        )}s · total ${(totalMs / 1000).toFixed(1)}s`
      );
    } finally {
      await browser.close();
    }
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (!KEEP) {
      await rm(exportDir, { recursive: true, force: true });
      await rm(captureDir, { recursive: true, force: true });
    } else {
      console.log(`  kept export: ${exportDir}`);
      console.log(`  kept images: ${captureDir}`);
    }
  }
}

main().catch((err) => {
  console.error(`\n✗ ${err.message}`);
  process.exit(1);
});
