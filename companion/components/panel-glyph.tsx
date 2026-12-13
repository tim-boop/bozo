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
 * Two deliberate departures from ../../DESIGN.md, both because this is a drawing
 * of a physical object rather than app chrome: it is hand-composed rather than
 * taken from the registry, and its sizes are panel pixels and millimetres rather
 * than the app's five type sizes. No hex appears here either way.
 */

import { WEIGHT as HATCH_WEIGHT } from '~/components/hatch-weight';
import { mm } from '~/components/mm';
import {
  ARROW_W,
  BAR_AREA_H,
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
  SRC_MAX_W,
  SUMMARY_ROW_HEIGHT,
  TIME_COL_W,
  TIME_TITLE_GAP,
  currentIndex,
  time12,
  windowFor,
  type PanelDay,
} from '~/components/panel-geometry';
import { Text } from '~/components/ui/text';
import type { CalEvent } from '~/src/protocol/types';
import * as React from 'react';
import { StyleSheet, View } from 'react-native';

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
          className="font-tech text-background"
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
      className="font-tech text-foreground"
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
          className="flex-1 font-tech text-foreground"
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
          className="font-tech text-background"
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
      className="font-tech text-foreground"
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
        className="font-tech text-background"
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
