#include <cstdint>
#include <cstdio>

#include "model/event.h"

static void show(const char *label, const model::EventList &l) {
  printf("%s %08x\n", label, model::event_list_signature(l));
}

int main() {
  {
    model::EventList l{};
    l.count = 0;
    show("empty", l);
  }
  {
    model::EventList l{};
    l.items[0] = {540, false, "Standup"};
    l.items[1] = {780, false, "Lunch with Ada"};
    l.count = 2;
    show("two", l);
  }
  {
    model::EventList l{};
    l.items[0] = {0, true, "All-day offsite"};
    l.count = 1;
    show("allday", l);
  }
  {
    model::EventList l{};
    l.items[0] = {0, false, "Midnight launch"};
    l.count = 1;
    show("midnight", l);
  }
  {
    // 39 'x' - exactly TITLE_MAX-1, the truncation boundary
    static char t[40];
    for (int i = 0; i < 39; i++) t[i] = 'x';
    t[39] = 0;
    model::EventList l{};
    l.items[0] = {540, false, t};
    l.count = 1;
    show("trunc39", l);
  }
  {
    // multi-byte UTF-8, to prove both sides hash BYTES not codepoints
    model::EventList l{};
    l.items[0] = {615, false, "Café résumé"};
    l.count = 1;
    show("utf8", l);
  }
  {
    // full day, to exercise the count byte and a long chain
    model::EventList l{};
    static char names[32][40];
    for (int i = 0; i < 32; i++) {
      snprintf(names[i], sizeof(names[i]), "Event %d", i);
      l.items[i] = {i * 45, false, names[i]};
    }
    l.count = 32;
    show("full32", l);
  }
  return 0;
}
