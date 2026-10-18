/* The device, drawn at its actual physical size.
 *
 * Two halves, and they take their numbers from different places:
 *
 *   - The CASE is millimetres, from Waveshare's dimension drawing for the
 *     ESP32-C6-ePaper-1.54. Lay the real board on the screen and the outlines
 *     should sit on top of each other - that is the test this half has to pass,
 *     which is why it is specified in mm and converted at the end rather than
 *     scaled to fit whatever column it lands in.
 *   - The SCREEN is panel pixels, lifted from ../../src/ui/theme.h, and the
 *     layout is a hand-mirror of ui/screen.cpp: spine down the left, event rows
 *     to the right of it, the NOW event inverted, two powerline flags along the
 *     bottom. 200px maps onto the 27.80mm of active glass, so both halves agree.
 *
 * It is a terminal rendering of the panel, not a photograph of it: square
 * corners and the app's own ink and paper rather than the e-paper's literal
 * black on white (see global.css). Fidelity that matters is the geometry and
 * the scale; fidelity that does not is the finish.
 *
 * Two deliberate departures from docs/STYLE.md, both because this is a drawing
 * of a physical object rather than app chrome: it is hand-composed rather than
 * taken from the registry, and its sizes are panel pixels and millimetres rather
 * than the app's five type sizes. No hex appears here either way.
 */

import { GAP_MM as HATCH_GAP_MM, WEIGHT as HATCH_WEIGHT } from '~/components/hatch-weight';
import { Text } from '~/components/ui/text';
import type { CalEvent } from '~/src/protocol/types';
import * as React from 'react';
import { StyleSheet, View } from 'react-native';

/* ---- the case, in millimetres ------------------------------------------- */
/* Waveshare ESP32-C6-ePaper-1.54, from the product dimension drawing:
 * 39.80 x 53.00 body on an R4.50 corner, 27.80 x 27.80 of active glass, 14.30
 * of chin below it. The side bezels and the top follow from those three. */
const MM_BODY_W = 39.8;
const MM_BODY_H = 53.0;
const MM_RADIUS = 4.5;
const MM_GLASS = 27.8;
const MM_CHIN = 14.3;
const MM_BEZEL_SIDE = (MM_BODY_W - MM_GLASS) / 2; // 6.00
const MM_BEZEL_TOP = MM_BODY_H - MM_GLASS - MM_CHIN; // 10.90

/* PWR and BOOT, on the right-hand edge. Positions are centres measured down from
 * the top of the body, off the same drawing's side view. */
const MM_BTN_W = 1.1;
const MM_BTN_H = 4.4;
const MM_BTN_MIDS = [31.0, 41.0];

/* Hatching on the housing, at the spacing a section view would use. It is what
 * makes the drawing read as a drawing rather than a rounded rectangle someone
 * forgot to fill, and it stops at the glass - which is the point, since the two
 * are different materials and the whole job here is telling them apart.
 * Shared with wordmark.tsx via hatch-weight.ts, so the logo's own hatching
 * can't drift away from this. */
const MM_HATCH_GAP = HATCH_GAP_MM;

/* The screen sits in a lowered pocket, not flush with the case - there is a
 * visible ledge all the way round it. Drawn as the housing's hatching stopping at
 * the pocket's edge: hatched face, plain ledge, then the screen. Three surfaces,
 * three treatments, which is how a section view says "this part is below that
 * one" without any shading at all. Read off the product render rather than
 * dimensioned, so it is a shape rather than a measurement. */
const MM_LIP = 1.8;

/* Every outline in the drawing is this thick - the body, the pocket and the
 * screen alike. A drawing whose line weights disagree reads as a mistake.
 * Fixed, independent of HATCH_WEIGHT - a derived ratio was tried and the
 * ratio picked was wrong, so this no longer moves when the hatch weight is
 * tuned. */
const LINE = 1;

/* A dp is defined as 1/160", so this is exact by definition - and near enough in
 * practice, since a phone's reported density is within a percent or two of its
 * real one. If a board laid on the glass reads consistently large or small, this
 * is the single number to trim. */
const DP_PER_MM = 160 / 25.4;
const mm = (n: number) => n * DP_PER_MM;

/* ---- the screen, in panel pixels, from src/ui/theme.h -------------------- */
const PANEL = 200;
const SPINE_MARGIN = 3;
const SPINE_THICKNESS = 20; // == NOW_ROW_HEIGHT
const LIST_LEFT = SPINE_MARGIN + SPINE_THICKNESS + SPINE_MARGIN;
const BODY_PAD_HOR = 8;
const BODY_PAD_VER = 2;
const ROW_HEIGHT = 16;
const ROW_GAP = 1;
const NOW_ROW_HEIGHT = 20;
const NOW_PAD_HOR = 6;
const TIME_COL_W = 32;
const TIME_TITLE_GAP = 5;
const SUMMARY_ROW_HEIGHT = 10;
const BAR_SEG_H = 13;
const BAR_MARGIN_V = 1;
const BAR_AREA_H = BAR_SEG_H + 2 * BAR_MARGIN_V;
const BAR_PAD_H = 5;
const ARROW_W = 7; // STATUSBAR_ARROW_W
/* STATUSBAR_SRC_MAX_W, evaluated: the source flag renders user data (a slot
 * name) and is right-aligned, so without a cap it grows over the mode flag. */
const SRC_MAX_W = PANEL - BODY_PAD_HOR - (LIST_LEFT + BODY_PAD_HOR) - 40 - 4;
const FONT_UI = 14;
const FONT_SMALL = 8;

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
function windowFor(count: number, current: number) {
  if (count <= MAX_VISIBLE) return { start: 0, count, earlier: 0, later: 0 };
  const maxStart = count - MAX_VISIBLE;
  const pivot = current >= 0 ? current : 0;
  const start = Math.min(Math.max(pivot - LEAD_PAST, 0), maxStart);
  return { start, count: MAX_VISIBLE, earlier: start, later: count - (start + MAX_VISIBLE) };
}

/** Mirrors model::current_index. */
function currentIndex(events: CalEvent[], nowMin: number): number {
  if (nowMin < 0) return -1;
  let found = -1;
  for (const [i, e] of events.entries()) {
    if (e.startMin <= nowMin) found = i;
    else break;
  }
  return found;
}

/** Mirrors ui/widgets/event_row.cpp's format_time12: "9:00a" / "12:30p". */
function time12(startMin: number): string {
  const h24 = Math.floor(startMin / 60) % 24;
  const m = startMin % 60;
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m).padStart(2, '0')}${h24 < 12 ? 'a' : 'p'}`;
}

/**
 * The board, life size.
 *
 * `maxWidth` is a guard, not a target: on a screen too narrow to hold 39.8mm the
 * whole drawing shrinks together rather than clipping, and it stops being 1:1.
 */
export function DeviceGlyph({ day, maxWidth }: { day: PanelDay; maxWidth?: number }) {
  const full = mm(MM_BODY_W + MM_BTN_W);
  const k = maxWidth && maxWidth < full ? maxWidth / full : 1;
  const u = (n: number) => mm(n) * k; // millimetres -> dp
  const glass = u(MM_GLASS);

  return (
    <View style={{ width: u(MM_BODY_W + MM_BTN_W), height: u(MM_BODY_H) }}>
      {/* The body: a hairline outline over 45-degree hatching, clipped to the
          rounded corner. No fill - the page shows through the hatch, so the
          outline stays the thing to line the real board up against. */}
      <View
        className="border-panel-case"
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: u(MM_BODY_W),
          height: u(MM_BODY_H),
          borderWidth: LINE,
          borderRadius: u(MM_RADIUS),
          overflow: 'hidden',
        }}>
        <Hatch w={u(MM_BODY_W)} h={u(MM_BODY_H)} gap={u(MM_HATCH_GAP)} />
      </View>

      {MM_BTN_MIDS.map((midMm) => (
        <View
          key={midMm}
          className="bg-panel-case"
          style={{
            position: 'absolute',
            left: u(MM_BODY_W) - 1,
            top: u(midMm - MM_BTN_H / 2),
            width: u(MM_BTN_W) + 1,
            height: u(MM_BTN_H),
            borderTopRightRadius: u(0.4),
            borderBottomRightRadius: u(0.4),
          }}
        />
      ))}

      {/* The pocket the screen is set into. Opaque, so the hatching stops here
          and the ledge reads as a lower, plain surface. */}
      <View
        className="border-panel-case bg-background"
        style={{
          position: 'absolute',
          left: u(MM_BEZEL_SIDE - MM_LIP) - LINE,
          top: u(MM_BEZEL_TOP - MM_LIP) - LINE,
          width: u(MM_GLASS + 2 * MM_LIP) + 2 * LINE,
          height: u(MM_GLASS + 2 * MM_LIP) + 2 * LINE,
          borderWidth: LINE,
          borderRadius: u(0.6),
        }}
      />

      {/* The screen. The border sits OUTSIDE the active area rather than inside
          it: the box is 2px wider than the glass and offset a pixel up and left,
          so the 27.80mm stays 27.80mm and all four edges of the outline survive.
          Sizing the face to the wrapper's border-box instead - the obvious way -
          lets it overflow the content box and paint out the right and bottom
          edges, which looks exactly like a border that only drew two sides. */}
      <View
        className="border-panel-case"
        style={{
          position: 'absolute',
          left: u(MM_BEZEL_SIDE) - LINE,
          top: u(MM_BEZEL_TOP) - LINE,
          width: glass + 2 * LINE,
          height: glass + 2 * LINE,
          borderWidth: LINE,
        }}>
        <PanelFace size={glass} day={day} />
      </View>
    </View>
  );
}

/* Parallel 45-degree lines across the housing.
 *
 * Each is a bar as long as the box is round, rotated about its own centre and
 * slid along the top edge; the clip on the parent trims them to the corner
 * radius. A line at 45 degrees through (cx, h/2) satisfies x + y = cx + h/2, and
 * the box spans x + y from 0 to w + h, so cx runs from -h/2 to w + h/2 and
 * nothing is drawn that would fall outside.
 *
 * Opacity on the group rather than on each line: one composite, and the colour
 * token stays a token. */
function Hatch({ w, h, gap }: { w: number; h: number; gap: number }) {
  const count = Math.ceil((w + h) / gap) + 1;
  const length = w + h; // longer than any chord it could need to cover
  return (
    <View style={{ ...StyleSheet.absoluteFillObject, opacity: 0.3 }}>
      {Array.from({ length: count }, (_, i) => (
        <View
          key={i}
          className="bg-panel-case"
          style={{
            position: 'absolute',
            left: -h / 2 + i * gap,
            top: (h - length) / 2,
            width: HATCH_WEIGHT,
            height: length,
            transform: [{ rotate: '-45deg' }],
          }}
        />
      ))}
    </View>
  );
}

/** The 200x200 of active glass - ui/screen.cpp::screen_render, to scale. */
function PanelFace({ size, day }: { size: number; day: PanelDay }) {
  // One panel pixel, in dp. Everything below is in panel pixels.
  const u = (n: number) => (n * size) / PANEL;
  const current = currentIndex(day.events, day.nowMin);
  const win = windowFor(day.events.length, current);
  const visible = day.events.slice(win.start, win.start + win.count);
  /* The card runs from SPINE_MARGIN down to the status bar's baseline, so it
   * ends on the same row as the flags rather than a few pixels short. */
  const spineHeight = PANEL - SPINE_MARGIN - BAR_MARGIN_V;

  return (
    <View className="bg-background" style={{ width: size, height: size, overflow: 'hidden' }}>
      {/* The spine. The card and the label are siblings, exactly as
          build_spine() has them - a label parented to a 20px-wide card is a
          label one overflow rule away from being clipped to nothing. */}
      <View
        className="bg-foreground"
        style={{
          position: 'absolute',
          left: u(SPINE_MARGIN),
          top: u(SPINE_MARGIN),
          width: u(SPINE_THICKNESS),
          height: u(spineHeight),
        }}
      />
      <View
        style={{
          position: 'absolute',
          left: 0,
          top: u(SPINE_MARGIN),
          width: u(PANEL),
          height: u(spineHeight),
          alignItems: 'center',
          justifyContent: 'center',
        }}>
        <Text
          numberOfLines={1}
          className="font-mono text-background"
          style={{
            width: u(spineHeight),
            textAlign: 'center',
            fontSize: u(FONT_UI),
            lineHeight: u(FONT_UI + 2),
            letterSpacing: u(1),
            /* Rotate about the label's own centre, then slide that centre from
             * the panel's mid-line onto the card's. Listed translate-first
             * because a transform list composes like CSS - the last entry is
             * applied first, so a translateX after the rotate would travel UP
             * the screen along the rotated axis. build_spine() does the same
             * shift with a centre pivot and a negative x-offset. */
            transform: [
              { translateX: -u(PANEL / 2 - (SPINE_MARGIN + SPINE_THICKNESS / 2)) },
              { rotate: '-90deg' },
            ],
          }}>
          {day.dateLabel}
        </Text>
      </View>

      {/* The event list, right of the spine and above the flags. */}
      <View
        style={{
          position: 'absolute',
          left: u(LIST_LEFT),
          top: 0,
          width: u(PANEL - LIST_LEFT),
          height: u(PANEL - BAR_AREA_H),
          paddingHorizontal: u(BODY_PAD_HOR),
          paddingVertical: u(BODY_PAD_VER),
          rowGap: u(ROW_GAP),
        }}>
        {day.placeholder && day.events.length === 0 ? (
          <Indicator text={day.placeholder} u={u} />
        ) : (
          <>
            {win.earlier > 0 ? <Indicator text={`+${win.earlier} EARLIER`} u={u} /> : null}
            {visible.map((e, i) => (
              <Row
                key={`${e.startMin}-${e.title}-${i}`}
                event={e}
                now={win.start + i === current}
                u={u}
              />
            ))}
            {win.later > 0 ? <Indicator text={`+${win.later} LATER`} u={u} /> : null}
          </>
        )}
      </View>

      {/* The two powerline flags, each a block of inverted type with a
          character nib pointing away from the edge it is anchored to. */}
      <View
        style={{
          position: 'absolute',
          left: u(LIST_LEFT + BODY_PAD_HOR),
          bottom: u(BAR_MARGIN_V),
          flexDirection: 'row',
          alignItems: 'center',
        }}>
        <FlagBody text={day.modeFlag} u={u} />
        <Nib pointRight u={u} />
      </View>
      <View
        style={{
          position: 'absolute',
          right: u(BODY_PAD_HOR),
          bottom: u(BAR_MARGIN_V),
          flexDirection: 'row',
          alignItems: 'center',
        }}>
        <Nib u={u} />
        <FlagBody text={day.sourceFlag} maxWidth={u(SRC_MAX_W)} u={u} />
      </View>
    </View>
  );
}

type Scale = (n: number) => number;

function Row({ event, now, u }: { event: CalEvent; now: boolean; u: Scale }) {
  const time = (
    <Text
      numberOfLines={1}
      className="font-mono text-foreground"
      style={{
        width: u(TIME_COL_W),
        textAlign: 'right',
        fontSize: u(FONT_SMALL),
        lineHeight: u(FONT_SMALL + 2),
      }}>
      {event.startMin === 0 ? 'all' : time12(event.startMin)}
    </Text>
  );

  if (!now) {
    return (
      <View
        style={{
          height: u(ROW_HEIGHT),
          flexDirection: 'row',
          alignItems: 'center',
          columnGap: u(TIME_TITLE_GAP),
        }}>
        <Text
          numberOfLines={1}
          className="flex-1 font-mono text-foreground"
          style={{ fontSize: u(FONT_UI), lineHeight: u(FONT_UI + 2) }}>
          {event.title}
        </Text>
        {time}
      </View>
    );
  }

  /* The NOW event: inverted, uppercase, slightly taller. The panel's entire
   * highlight vocabulary is this one shape. */
  return (
    <View
      style={{
        height: u(NOW_ROW_HEIGHT),
        flexDirection: 'row',
        alignItems: 'center',
        columnGap: u(TIME_TITLE_GAP),
      }}>
      <View
        className="flex-1 bg-foreground"
        style={{
          height: u(NOW_ROW_HEIGHT),
          paddingHorizontal: u(NOW_PAD_HOR),
          justifyContent: 'center',
        }}>
        <Text
          numberOfLines={1}
          className="font-mono text-background"
          style={{
            fontSize: u(FONT_UI),
            lineHeight: u(FONT_UI + 2),
            letterSpacing: u(1),
          }}>
          {event.title.toUpperCase()}
        </Text>
      </View>
      {time}
    </View>
  );
}

function Indicator({ text, u }: { text: string; u: Scale }) {
  return (
    <Text
      numberOfLines={1}
      className="font-mono text-foreground"
      style={{
        height: u(SUMMARY_ROW_HEIGHT),
        fontSize: u(FONT_SMALL),
        lineHeight: u(SUMMARY_ROW_HEIGHT),
        letterSpacing: u(1),
      }}>
      {text}
    </Text>
  );
}

function FlagBody({ text, maxWidth, u }: { text: string; maxWidth?: number; u: Scale }) {
  return (
    <View
      className="bg-foreground"
      style={{
        height: u(BAR_SEG_H),
        maxWidth,
        paddingHorizontal: u(BAR_PAD_H),
        justifyContent: 'center',
      }}>
      <Text
        numberOfLines={1}
        className="font-mono text-background"
        style={{
          fontSize: u(FONT_SMALL),
          lineHeight: u(FONT_SMALL + 2),
          letterSpacing: u(1),
        }}>
        {text.toUpperCase()}
      </Text>
    </View>
  );
}

/* The nib, drawn rather than set as a character. A font glyph's bearing and
 * vertical metrics are never quite flush against an adjacent block - which is
 * what the seam in a screenshot turns out to be - so this uses the classic
 * zero-size-box-with-borders triangle instead: two transparent borders (top and
 * bottom, height/2 each) plus one coloured border the width of the arrow, which
 * meet at a mitred point with no gap or rounding to tune. Mirrors draw_nib() in
 * ui/widgets/statusbar.cpp - same ARROW_W, base flush against the body's own
 * edge, apex pointing away from it. */
function Nib({ pointRight, u }: { pointRight?: boolean; u: Scale }) {
  const half = u(BAR_SEG_H) / 2;
  const point = u(ARROW_W);
  return (
    <View
      className={
        pointRight
          ? 'border-l-foreground border-y-transparent'
          : 'border-r-foreground border-y-transparent'
      }
      style={{
        width: 0,
        height: 0,
        borderTopWidth: half,
        borderBottomWidth: half,
        borderLeftWidth: pointRight ? point : 0,
        borderRightWidth: pointRight ? 0 : point,
      }}
    />
  );
}
