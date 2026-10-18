#ifndef APP_APP_H
#define APP_APP_H

namespace app {

/* Top-level wiring. begin() brings up hardware and draws the first screen;
 * tick() is pumped from the Arduino loop to service buttons and re-render when
 * navigation changes. This is the only layer allowed to know about all the
 * others (see ARCHITECTURE.md). */
void begin();
void tick();

}  // namespace app

#endif  // APP_APP_H
