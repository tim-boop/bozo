/* The board drawing's geometry, in millimetres and panel pixels.
 *
 * Pure numbers and layout helpers, shared by the RN component and the README
 * hero. The screen layout mirrors ui/screen.cpp; the case comes from
 * Waveshare's dimension drawing. Neither is a design choice. */

import { GAP_MM } from './hatch-weight.ts';
import type { CalEvent } from '../src/protocol/types.ts';

/* ---- the case, in millimetres ------------------------------------------- */
/* Waveshare ESP32-C6-ePaper-1.54, from the product dimension drawing:
 * 39.80 x 53.00 body on an R4.50 corner, 27.80 x 27.80 of active glass, 14.30
 * of chin below it. The side bezels and the top follow from those three. */
export const MM_BODY_W = 39.8;
export const MM_BODY_H = 53.0;
export const MM_RADIUS = 4.5;
export const MM_GLASS = 27.8;
export const MM_CHIN = 14.3;
export const MM_BEZEL_SIDE = (MM_BODY_W - MM_GLASS) / 2; // 6.00
export const MM_BEZEL_TOP = MM_BODY_H - MM_GLASS - MM_CHIN; // 10.90

/* PWR and BOOT, on the right-hand edge. Positions are centres measured down from
 * the top of the body, off the same drawing's side view. */
export const MM_BTN_W = 1.1;
export const MM_BTN_H = 4.4;
export const MM_BTN_MIDS = [31.0, 41.0];

/* Hatching on the housing, at the spacing a section view would use. Shared with
 * wordmark.tsx via hatch-weight.ts. */
export const MM_HATCH_GAP = GAP_MM;

/* The ledge around the lowered screen pocket. Read off the product render rather
 * than dimensioned, so it is a shape rather than a measurement. */
export const MM_LIP = 1.8;

/* Every outline in the drawing is this thick. */
export const LINE = 1;

/* ---- the screen, in panel pixels, from src/ui/theme.h -------------------- */
export const PANEL = 200;
export const SPINE_MARGIN = 3;
export const SPINE_THICKNESS = 20; // == NOW_ROW_HEIGHT
export const LIST_LEFT = SPINE_MARGIN + SPINE_THICKNESS + SPINE_MARGIN;
export const BODY_PAD_HOR = 8;
export const BODY_PAD_VER = 2;
export const ROW_HEIGHT = 16;
export const ROW_GAP = 1;
export const NOW_ROW_HEIGHT = 20;
export const NOW_PAD_HOR = 6;
export const TIME_COL_W = 32;
export const TIME_TITLE_GAP = 5;
export const SUMMARY_ROW_HEIGHT = 10;
export const BAR_SEG_H = 13;
export const BAR_MARGIN_V = 1;
export const BAR_AREA_H = BAR_SEG_H + 2 * BAR_MARGIN_V;
export const BAR_PAD_H = 5;
export const ARROW_W = 7; // STATUSBAR_ARROW_W
/* STATUSBAR_SRC_MAX_W, evaluated: the source flag renders user data (a slot
 * name) and is right-aligned, so without a cap it grows over the mode flag. */
export const SRC_MAX_W = PANEL - BODY_PAD_HOR - (LIST_LEFT + BODY_PAD_HOR) - 40 - 4;
export const FONT_UI = 14;
export const FONT_SMALL = 8;

/* ---- model::MAX_VISIBLE / LEAD_PAST, from src/model/day.h ---------------- */
const MAX_VISIBLE = 9;
const LEAD_PAST = 2;

export interface PanelDay {
  /** "TUESDAY 22 JUL" - see model::date_spine_label. */
  dateLabel: string;
  events: CalEvent[];
  /** Minutes since midnight, or -1 when the viewed day is not today. */
  nowMin: number;
  /** The mode flag, bottom-left. "DAY" / "EVT" / "SRC". */
  modeFlag: string;
  /** The source flag, bottom-right: the slot's name, or a SYNC / ERR badge. */
  sourceFlag: string;
  /** Drawn in place of the whole list when there is nothing to draw. */
  placeholder?: string;
}

/** Mirrors model::window_for with no manual scroll. */
export function windowFor(count: number, current: number) {
  if (count <= MAX_VISIBLE) return { start: 0, count, earlier: 0, later: 0 };
  const maxStart = count - MAX_VISIBLE;
  const pivot = current >= 0 ? current : 0;
  const start = Math.min(Math.max(pivot - LEAD_PAST, 0), maxStart);
  return { start, count: MAX_VISIBLE, earlier: start, later: count - (start + MAX_VISIBLE) };
}

/** Mirrors model::current_index. */
export function currentIndex(events: CalEvent[], nowMin: number): number {
  if (nowMin < 0) return -1;
  let found = -1;
  for (const [i, e] of events.entries()) {
    if (e.startMin <= nowMin) found = i;
    else break;
  }
  return found;
}

/** Mirrors ui/widgets/event_row.cpp's format_time12: "9:00a" / "12:30p". */
export function time12(startMin: number): string {
  const h24 = Math.floor(startMin / 60) % 24;
  const m = startMin % 60;
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m).padStart(2, '0')}${h24 < 12 ? 'a' : 'p'}`;
}
