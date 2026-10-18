#ifndef UI_WIDGETS_STATUSBAR_H
#define UI_WIDGETS_STATUSBAR_H

#include "lvgl.h"
#include "ui/theme.h"

namespace ui {

/* A lualine / powerline-style status bar pinned to the bottom-left: two black
 * "flags", each a filled block of white text with a right-pointing triangle nib
 * (the neovim `` separator, drawn by hand since it isn't in the Montserrat
 * fonts). The first flag is the active nav mode ("DAY"/"EVT"/"SRC"), the second
 * is the source name. Each flag is sized to its text - only as big as needed.
 *
 * Either argument may be nullptr, which omits that flag. The two are positioned
 * independently (bottom-left / bottom-right), so one can be drawn without the
 * other and nothing moves. The resting view uses this - see ui/view_model.h.
 *
 * `mode_max_w`/`src_max_w` cap each flag's BODY width (arrow excluded, same
 * convention as STATUSBAR_SRC_MAX_W) - 0 means grow freely. The defaults are
 * the ordinary calendar screen's assumptions (mode is a fixed 3-letter token,
 * so it never needs capping); the pairing screen's "BLUETOOTH" mode flag is
 * wider and passes STATUSBAR_PAIR_MODE_BODY_MAX_W / STATUSBAR_PAIR_SRC_MAX_W
 * instead - see theme.h. */
void build_statusbar(lv_obj_t *parent, const char *mode, const char *source,
                     int32_t mode_max_w = 0,
                     int32_t src_max_w = STATUSBAR_SRC_MAX_W);

}  // namespace ui

#endif  // UI_WIDGETS_STATUSBAR_H
