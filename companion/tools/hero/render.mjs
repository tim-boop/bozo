/* Render the README hero to HTML for Chromium. The composition is the original
 * hero's: wordmark, label, callout, three spec labels, device. Colours arrive
 * resolved from global.css; no hex lives here. */

import {
  ARROW_W,
  BAR_MARGIN_V,
  BAR_PAD_H,
  BAR_SEG_H,
  BODY_PAD_HOR,
  BODY_PAD_VER,
  FONT_SMALL,
  FONT_UI,
  LINE,
  LIST_LEFT,
  MM_BEZEL_SIDE,
  MM_BEZEL_TOP,
  MM_BODY_H,
  MM_BODY_W,
  MM_BTN_H,
  MM_BTN_MIDS,
  MM_BTN_W,
  MM_GLASS,
  MM_HATCH_GAP,
  MM_LIP,
  MM_RADIUS,
  NOW_PAD_HOR,
  NOW_ROW_HEIGHT,
  PANEL,
  ROW_GAP,
  ROW_HEIGHT,
  SPINE_MARGIN,
  SPINE_THICKNESS,
  SUMMARY_ROW_HEIGHT,
  TIME_COL_W,
  TIME_TITLE_GAP,
  currentIndex,
  time12,
  windowFor,
} from '../../components/panel-geometry.ts';
import { wordmarkGeometry } from '../../components/wordmark-geometry.ts';

const C = {
  sans: "'Instrument Sans', sans-serif",
  mono: "'JetBrains Mono', monospace",
};

const esc = (value) =>
  String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/* JetBrains Mono's advance is 0.6em. Good enough to mirror RN's tail ellipsis
 * without a text engine. */
function fitMono(text, maxWidth, fontSize, letterSpacing = 0, upper = false) {
  const value = upper ? text.toUpperCase() : text;
  const advance = fontSize * 0.6 + letterSpacing;
  if (value.length * advance <= maxWidth) return value;
  const ellipsis = '...';
  const chars = Math.max(1, Math.floor((maxWidth - ellipsis.length * advance) / advance));
  return value.slice(0, chars) + ellipsis;
}

function renderWordmark({ height, hatchGap, fg, bg }) {
  const g = wordmarkGeometry(height, hatchGap);
  const lines = g.lines
    .map(
      (line) =>
        `<line x1="${line.cx}" y1="${line.y1}" x2="${line.cx}" y2="${line.y2}" transform="rotate(-45 ${line.cx} ${g.midY})" />`
    )
    .join('');
  const word = (paint) =>
    `<text x="${g.text.x}" y="${g.text.y}" text-anchor="middle" font-family="${C.mono}" font-weight="700" font-size="${g.text.fontSize}" letter-spacing="${g.text.letterSpacing}" fill="${paint}"${paint === bg ? ` stroke="${bg}" stroke-width="${g.haloWidth}"` : ''}>bozo</text>`;

  return `<svg class="wordmark" width="${g.width}" height="${g.height}" viewBox="0 0 ${g.width} ${g.height}" aria-hidden="true">
    <defs><clipPath id="wordmarkHatch"><rect x="${g.hatch.x}" y="${g.hatch.y}" width="${g.hatch.w}" height="${g.hatch.h}" /></clipPath></defs>
    <g clip-path="url(#wordmarkHatch)" transform="translate(${g.hatch.x}, ${g.hatch.y})" stroke="${fg}" stroke-width="0.4">${lines}</g>
    ${word(bg)}
    ${word(fg)}
  </svg>`;
}

function renderPanelFace(day, fg, bg) {
  const current = currentIndex(day.events, day.nowMin);
  const win = windowFor(day.events.length, current);
  const visible = day.events.slice(win.start, win.start + win.count);
  const listRight = PANEL - BODY_PAD_HOR;
  const titleLeft = LIST_LEFT + BODY_PAD_HOR;
  const titleWidth = listRight - TIME_COL_W - TIME_TITLE_GAP - titleLeft;
  const timeX = listRight;
  const maxTitle = titleWidth;
  const maxNowTitle = titleWidth - NOW_PAD_HOR * 2;
  const out = [];

  out.push(`<rect width="${PANEL}" height="${PANEL}" fill="${bg}" />`);
  out.push(
    `<rect x="${SPINE_MARGIN}" y="${SPINE_MARGIN}" width="${SPINE_THICKNESS}" height="${PANEL - SPINE_MARGIN - BAR_MARGIN_V}" fill="${fg}" />`
  );
  out.push(
    `<text transform="translate(${SPINE_MARGIN + SPINE_THICKNESS / 2}, ${PANEL / 2}) rotate(-90)" text-anchor="middle" dominant-baseline="central" font-family="${C.mono}" font-size="${FONT_UI}" letter-spacing="1" fill="${bg}">${esc(day.dateLabel)}</text>`
  );

  let y = BODY_PAD_VER;
  const row = (text, top, height) => {
    out.push(
      `<rect x="${titleLeft}" y="${top}" width="${titleWidth}" height="${height}" fill="${fg}" />`
    );
    out.push(
      `<text x="${titleLeft + NOW_PAD_HOR}" y="${top + height / 2}" dominant-baseline="central" font-family="${C.mono}" font-size="${FONT_UI}" letter-spacing="1" fill="${bg}">${esc(fitMono(text, maxNowTitle, FONT_UI, 1, true))}</text>`
    );
  };
  const plain = (text, top, height) => {
    out.push(
      `<text x="${titleLeft}" y="${top + height / 2}" dominant-baseline="central" font-family="${C.mono}" font-size="${FONT_UI}" fill="${fg}">${esc(fitMono(text, maxTitle, FONT_UI))}</text>`
    );
  };
  const indicator = (text) => {
    out.push(
      `<text x="${titleLeft}" y="${y + SUMMARY_ROW_HEIGHT / 2}" dominant-baseline="central" font-family="${C.mono}" font-size="${FONT_SMALL}" letter-spacing="1" fill="${fg}">${esc(text.toUpperCase())}</text>`
    );
    y += SUMMARY_ROW_HEIGHT;
  };
  const time = (event, top, height) => {
    out.push(
      `<text x="${timeX}" y="${top + height / 2}" text-anchor="end" dominant-baseline="central" font-family="${C.mono}" font-size="${FONT_SMALL}" fill="${fg}">${esc(event.startMin === 0 ? 'all' : time12(event.startMin))}</text>`
    );
  };

  if (day.placeholder && day.events.length === 0) {
    indicator(day.placeholder);
  } else {
    if (win.earlier > 0) indicator(`+${win.earlier} EARLIER`);
    visible.forEach((event, index) => {
      const now = win.start + index === current;
      const height = now ? NOW_ROW_HEIGHT : ROW_HEIGHT;
      const top = y;
      if (now) row(event.title, top, height);
      else plain(event.title, top, height);
      time(event, top, height);
      y = top + height + ROW_GAP;
    });
    if (win.later > 0) indicator(`+${win.later} LATER`);
  }

  const flagY = PANEL - BAR_MARGIN_V - BAR_SEG_H;
  const flag = (text, x, pointRight) => {
    const width = text.length * (FONT_SMALL * 0.6 + 1) + BAR_PAD_H * 2;
    const bodyX = pointRight ? x : x - width;
    out.push(
      `<rect x="${bodyX}" y="${flagY}" width="${width}" height="${BAR_SEG_H}" fill="${fg}" />`
    );
    out.push(
      `<text x="${bodyX + BAR_PAD_H}" y="${flagY + BAR_SEG_H / 2}" dominant-baseline="central" font-family="${C.mono}" font-size="${FONT_SMALL}" letter-spacing="1" fill="${bg}">${esc(text.toUpperCase())}</text>`
    );
    const nib = pointRight
      ? `${bodyX + width},${flagY} ${bodyX + width + ARROW_W},${flagY + BAR_SEG_H / 2} ${bodyX + width},${flagY + BAR_SEG_H}`
      : `${bodyX},${flagY} ${bodyX - ARROW_W},${flagY + BAR_SEG_H / 2} ${bodyX},${flagY + BAR_SEG_H}`;
    out.push(`<polygon points="${nib}" fill="${fg}" />`);
  };
  flag(day.modeFlag, titleLeft, true);
  flag(day.sourceFlag, listRight, false);

  return out.join('');
}

function renderDevice(day, colors) {
  const K = 6.3; // px per mm, the original hero's device scale
  const W = MM_BODY_W * K;
  const H = MM_BODY_H * K;
  const R = MM_RADIUS * K;
  const glass = MM_GLASS * K;
  const btnW = MM_BTN_W * K;
  const btnH = MM_BTN_H * K;
  const btnR = 0.4 * K;
  const pad = 1;
  const totalW = W + btnW + pad * 2;
  const totalH = H + pad * 2;
  const gap = MM_HATCH_GAP * K;
  const length = W + H;
  const midY = H / 2;
  const count = Math.ceil(length / gap) + 1;
  const hatch = Array.from({ length: count }, (_, i) => {
    const cx = -H / 2 + i * gap;
    return `<line x1="${cx}" y1="${midY - length / 2}" x2="${cx}" y2="${midY + length / 2}" transform="rotate(-45 ${cx} ${midY})" />`;
  }).join('');

  const buttons = MM_BTN_MIDS.map((mid) => {
    const top = (mid - MM_BTN_H / 2) * K;
    const x = W - 1;
    const w = btnW + 1;
    return `<path d="M ${x} ${top} H ${x + w - btnR} Q ${x + w} ${top} ${x + w} ${top + btnR} V ${top + btnH - btnR} Q ${x + w} ${top + btnH} ${x + w - btnR} ${top + btnH} H ${x} Z" />`;
  }).join('');

  const pocketX = (MM_BEZEL_SIDE - MM_LIP) * K - LINE;
  const pocketY = (MM_BEZEL_TOP - MM_LIP) * K - LINE;
  const pocketSize = (MM_GLASS + 2 * MM_LIP) * K + 2 * LINE;
  const screenX = MM_BEZEL_SIDE * K - LINE;
  const screenY = MM_BEZEL_TOP * K - LINE;

  return `<svg class="device-svg" width="${totalW}" height="${totalH}" viewBox="0 0 ${totalW} ${totalH}" aria-hidden="true">
    <defs>
      <clipPath id="bodyClip"><rect x="0" y="0" width="${W}" height="${H}" rx="${R}" /></clipPath>
      <clipPath id="faceClip"><rect x="0" y="0" width="${PANEL}" height="${PANEL}" /></clipPath>
    </defs>
    <g transform="translate(${pad}, ${pad})">
      <g clip-path="url(#bodyClip)" opacity="0.3" stroke="${colors.case}" stroke-width="1">${hatch}</g>
      <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="${R}" fill="none" stroke="${colors.case}" stroke-width="${LINE}" />
      <g fill="${colors.case}">${buttons}</g>
      <rect x="${pocketX}" y="${pocketY}" width="${pocketSize}" height="${pocketSize}" rx="${0.6 * K}" fill="${colors.bg}" stroke="${colors.case}" stroke-width="${LINE}" />
      <rect x="${screenX}" y="${screenY}" width="${glass + 2 * LINE}" height="${glass + 2 * LINE}" fill="none" stroke="${colors.case}" stroke-width="${LINE}" />
      <g transform="translate(${MM_BEZEL_SIDE * K}, ${MM_BEZEL_TOP * K}) scale(${glass / PANEL})">
        <g clip-path="url(#faceClip)">${renderPanelFace(day, colors.fg, colors.bg)}</g>
      </g>
    </g>
  </svg>`;
}

function renderCallout(hero) {
  return `<section class="card">
    <p class="headline">${esc(hero.headline)}</p>
    <p class="body">${esc(hero.body)}</p>
  </section>`;
}

function renderSpecs(specs) {
  return `<section class="specs">${specs
    .map((spec) => `<span class="spec">${esc(spec)}</span>`)
    .join('')}</section>`;
}

export function renderHtml(hero, colors) {
  const vars = {
    background: colors.bg,
    foreground: colors.fg,
    card: colors.card,
    'card-foreground': colors.cardFg,
    'muted-foreground': colors.muted,
    dim: colors.dim,
    border: colors.border,
    secondary: colors.secondary,
    'panel-case': colors.case,
    pop: colors.pop,
    'pop-foreground': colors.popFg,
  };
  const styleVars = Object.entries(vars)
    .map(([key, value]) => `--${key}: ${value};`)
    .join('\n    ');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${esc(hero.title)}</title>
<style>
  @font-face { font-family: 'Instrument Sans'; font-weight: 400; font-display: block; src: url('/fonts/instrument-400.ttf') format('truetype'); }
  @font-face { font-family: 'Instrument Sans'; font-weight: 600; font-display: block; src: url('/fonts/instrument-600.ttf') format('truetype'); }
  @font-face { font-family: 'JetBrains Mono'; font-weight: 400; font-display: block; src: url('/fonts/mono-400.ttf') format('truetype'); }
  @font-face { font-family: 'JetBrains Mono'; font-weight: 700; font-display: block; src: url('/fonts/mono-700.ttf') format('truetype'); }

  :root {
    ${styleVars}
  }

  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; width: 920px; height: 420px; overflow: hidden; }
  body {
    background: var(--background);
    color: var(--foreground);
    font-family: ${C.sans};
    -webkit-font-smoothing: antialiased;
    text-rendering: geometricPrecision;
  }
  .hero {
    position: relative;
    width: 920px;
    height: 420px;
    overflow: hidden;
    border: 1px solid var(--border);
    border-radius: 18px;
    background: var(--background);
  }
  .left { position: absolute; left: 56px; top: 54px; width: 476px; }
  .wordmark { display: block; margin-left: -7px; }
  .label {
    margin-top: 18px;
    font-weight: 600;
    font-size: 11px;
    line-height: 16px;
    color: var(--muted-foreground);
  }
  .card {
    position: relative;
    width: 476px;
    margin-top: 24px;
    padding: 20px 20px 20px 22px;
    overflow: hidden;
    border: 1px solid var(--border);
    border-radius: 18px;
    background: var(--card);
  }
  .card::before {
    content: '';
    position: absolute;
    left: 0;
    top: 0;
    bottom: 0;
    width: 2.5px;
    background: var(--pop);
  }
  .headline {
    margin: 0;
    font-weight: 600;
    font-size: 15px;
    line-height: 22px;
  }
  .body {
    max-width: 340px;
    margin: 6px 0 0;
    font-size: 13px;
    line-height: 18px;
    color: var(--muted-foreground);
  }
  .specs {
    display: grid;
    grid-template-columns: 142px 142px 164px;
    gap: 14px;
    margin-top: 30px;
    font-family: ${C.mono};
    font-size: 11px;
    line-height: 16px;
    letter-spacing: 0.02em;
    white-space: nowrap;
  }
  .spec:first-child { color: var(--pop); }
  .right { position: absolute; left: 597px; top: 42px; }
  .device-svg { display: block; }
</style>
</head>
<body>
  <main class="hero">
    <div class="left">
      ${renderWordmark({ height: hero.wordmarkHeight, hatchGap: hero.hatchGap, fg: colors.fg, bg: colors.bg })}
      <div class="label">${esc(hero.label)}</div>
      ${renderCallout(hero)}
      ${renderSpecs(hero.specs)}
    </div>
    <div class="right">
      ${renderDevice(hero.panel, colors)}
    </div>
  </main>
</body>
</html>`;
}
