#ifndef UI_THEME_H
#define UI_THEME_H

#include "lvgl.h"

/* Every visual constant lives here - fonts, colours, and the pixel dimensions
 * that make the layout fit the 200x200 1-bit panel. Tune the look from this one
 * file. The row budget below must stay able to fit model::MAX_VISIBLE rows plus
 * the header and overflow indicators (see the note at the bottom). */

// ---- Panel -----------------------------------------------------------------
#define PANEL_WIDTH  200
#define PANEL_HEIGHT 200

// ---- Event rows ------------------------------------------------------------
/* One size for everything - no dynamic fitting. montserrat_14's line height is
 * 16, so a 16px row holds it exactly. */
#define UI_FONT    (&lv_font_montserrat_14)
#define ROW_HEIGHT 16
#define ROW_GAP    1

/* Small start time, right-aligned in a fixed column so times line up. */
#define TIME_FONT      (&lv_font_montserrat_8)
#define TIME_COL_W     32
#define TIME_TITLE_GAP 5

// ---- The "NOW" event -------------------------------------------------------
/* An inverted row: black fill, white uppercase title, a touch taller than a
 * plain row so the bar has room to breathe. */
#define NOW_PAD_HOR    6
#define NOW_PAD_VER    2
#define NOW_RADIUS     3
#define NOW_ROW_HEIGHT (ROW_HEIGHT + 2 * NOW_PAD_VER)

// ---- Status bar (lualine-style powerline flags, bottom-left) ---------------
/* Two black flags - active nav mode + source name - each a filled block with a
 * white label and a right-pointing triangle nib. Sized to content; only these
 * knobs set how big. STATUSBAR_AREA_H is the vertical slice reserved for the
 * bar so the event list stops above it. */
#define STATUSBAR_FONT     (&lv_font_montserrat_8)
#define STATUSBAR_SEG_H    13   // flag height (odd -> a true centre row for the nib apex)
#define STATUSBAR_PAD_H    5    // text padding inside a flag body
#define STATUSBAR_ARROW_W  7    // length of the triangle nib (incl. 1px apex breathing room)
#define STATUSBAR_MARGIN_V 1    // inset from the panel's bottom edge
#define STATUSBAR_AREA_H   (STATUSBAR_SEG_H + 2 * STATUSBAR_MARGIN_V)

/* Hard ceiling on the SOURCE flag's width. The flags are sized to their content,
 * and the source flag is right-aligned, so an over-long calendar name grows
 * LEFTWARD and overlaps the mode flag. Calendar names are user data - they
 * arrive from the phone (see data/ble_wire.h's kSlotNameBytes) - so this has to
 * be enforced here in pixels: the wire's byte cap is not a width guarantee,
 * because wide glyphs (W, M) are far wider than the ~5px average this budget
 * assumes.
 *
 * Arithmetic: the mode flag starts at LIST_LEFT + BODY_PAD_HOR and the source
 * flag's right edge sits BODY_PAD_HOR in from the panel's right edge; reserve the
 * mode flag ("DAY"/"EVT"/"SRC" plus its nib) and a gap out of what's between. */
#define STATUSBAR_MODE_RESERVE 40  // widest 3-char mode flag incl. nib, rounded up
#define STATUSBAR_GAP          4   // minimum visible gap between the two flags
#define STATUSBAR_SRC_MAX_W                                              \
  (PANEL_WIDTH - BODY_PAD_HOR - (LIST_LEFT + BODY_PAD_HOR) -             \
   STATUSBAR_MODE_RESERVE - STATUSBAR_GAP)

// ---- Pairing badge (BLE build only) -----------------------------------------
/* The pairing screen's centred word - PAIRING/OFF/CONNECTED/NO BT - drawn the
 * same way as every other black-block-white-text element (see spine, NOW
 * row, statusbar). montserrat_16, not _36: usable width is only 166px
 * (PANEL_WIDTH - LIST_LEFT - BODY_PAD_HOR) and CONNECTED needs ~180px at
 * size 36, which would make the badge jump font size as the link changes
 * state. */
#define BADGE_FONT   (&lv_font_montserrat_16)
#define BADGE_PAD_HOR 10
#define BADGE_PAD_VER  6
#define BADGE_RADIUS   4

/* The pairing screen's mode flag reads "BLUETOOTH", not a 3-letter axis
 * token, so it needs its own reserve/cap pair rather than
 * STATUSBAR_MODE_RESERVE (sized for DAY/EVT/SRC). Capped defensively via
 * build_statusbar's mode_max_w, not just widened in this arithmetic, so a
 * slightly-off width estimate still can't push it into the source flag. */
#define STATUSBAR_PAIR_MODE_BODY_MAX_W 55  // "BLUETOOTH" body, arrow excluded
#define STATUSBAR_PAIR_MODE_RESERVE \
  (STATUSBAR_PAIR_MODE_BODY_MAX_W + STATUSBAR_ARROW_W)
#define STATUSBAR_PAIR_SRC_MAX_W                                         \
  (PANEL_WIDTH - BODY_PAD_HOR - (LIST_LEFT + BODY_PAD_HOR) -             \
   STATUSBAR_PAIR_MODE_RESERVE - STATUSBAR_GAP)

// ---- Overflow indicators ("+N EARLIER" / "+N LATER") -----------------------
#define SUMMARY_FONT       (&lv_font_montserrat_8)
#define SUMMARY_ROW_HEIGHT 10

// ---- List body padding -----------------------------------------------------
#define BODY_PAD_HOR 8
#define BODY_PAD_VER 2

// ---- Spine (rotated date card down the left edge) --------------------------
/* Thickness matches the NOW bar's height so the two black elements read as one
 * system; SPINE_MARGIN insets it from the panel edge and gaps it from the list. */
#define SPINE_MARGIN    3
#define SPINE_THICKNESS NOW_ROW_HEIGHT
#define LIST_LEFT       (SPINE_MARGIN + SPINE_THICKNESS + SPINE_MARGIN)

// ---- Voice-note overlay ----------------------------------------------------
/* Replaces the event list while a note is recorded, transcribed or read back.
 * The header uses montserrat_16 like the pairing badge; the transcript body is
 * montserrat_14 wrapped inside the content column. */
#define NOTE_HEADER_FONT (&lv_font_montserrat_16)
#define NOTE_BODY_FONT   UI_FONT
#define NOTE_FOOT_FONT   (&lv_font_montserrat_8)
#define NOTE_BODY_W      140
#define NOTE_BODY_H      (6 * ROW_HEIGHT)
#define NOTE_PAD_VER     10
#define NOTE_GAP         5
#define NOTE_DOT         7
#define NOTE_WAVE_H      30
#define NOTE_BAR_W       6
#define NOTE_BAR_GAP     4
#define NOTE_BAR_RADIUS  2

/* Vertical budget: the event list gets PANEL_HEIGHT - STATUSBAR_AREA_H (= 184),
 * usable body = that - 2*BODY_PAD_VER = 180:
 *   earlier 10 + [8 plain rows @16 + 1 NOW @20 = 148] + later 10 + gaps (~10)
 *   ~= 178  <= 180.  Keep MAX_VISIBLE at 9. */

#endif  // UI_THEME_H
