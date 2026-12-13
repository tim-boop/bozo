#!/usr/bin/env python3
"""Summarise a captured serial log into a power report.

Parses firmware `[ledger]` lines (src/app/power_ledger.h) and exits 1 if any
duty-cycle or sleep-gate warning fires.

Usage:
    python3 tools/power_report.py soak.log
    python3 tools/power_report.py < soak.log
"""

import re
import sys

LEDGER = re.compile(
    r"\[ledger\]\s+(?P<tag>\S+)\s+up=(?P<up>\S+)\s+boots=(?P<boots>\d+)\s+"
    r"\(cold (?P<cold>\d+) timer (?P<timer>\d+) btn (?P<btn>\d+)\)\s+"
    r"awake=(?P<awake>\S+)\s+\((?P<duty>[\d.]+)%\)\s+radio=(?P<radio>\d+)s\s+"
    r"light=(?P<light>\d+)s\s+paints=(?P<paints>\d+)"
)
EST = re.compile(r"est=(?P<ma>[\d.]+)mA\s+->\s+~(?P<days>[\d.]+)d\s+on\s+(?P<cell>[\d.]+)mAh")
SLEEP_LINE = re.compile(r"\[power\] deep sleep (?P<sec>\d+)s")
WAKE_LINE = re.compile(r"\[power\] wake=(?P<cause>\w+) batt=(?P<mv>-?\d+)mV usb=(?P<usb>\d)")
RADIO_OFF = re.compile(r"\[ble\] controller down")

DURATION = re.compile(r"(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$")


def parse_duration(text):
    """'3h12m' / '5m03s' / '48s' -> seconds. None if unparseable."""
    m = DURATION.fullmatch(text.strip())
    if not m or not any(m.groups()):
        return None
    h, mi, s = (int(g) if g else 0 for g in m.groups())
    return h * 3600 + mi * 60 + s


def parse(lines):
    samples, extras = [], {"sleeps": [], "wakes": [], "radio_offs": 0}
    for line in lines:
        m = LEDGER.search(line)
        if m:
            d = {k: m.group(k) for k in ("tag", "up", "awake", "duty")}
            d.update(
                {
                    k: int(m.group(k))
                    for k in ("boots", "cold", "timer", "btn", "radio", "light", "paints")
                }
            )
            d["duty"] = float(d["duty"])
            d["up_s"] = parse_duration(d["up"])
            d["awake_s"] = parse_duration(d["awake"])
            est = EST.search(line)
            if est:
                d["ma"] = float(est.group("ma"))
                d["days"] = float(est.group("days"))
                d["cell"] = float(est.group("cell"))
            samples.append(d)
            continue
        m = SLEEP_LINE.search(line)
        if m:
            extras["sleeps"].append(int(m.group("sec")))
            continue
        m = WAKE_LINE.search(line)
        if m:
            extras["wakes"].append((m.group("cause"), int(m.group("mv")), m.group("usb") == "1"))
            continue
        if RADIO_OFF.search(line):
            extras["radio_offs"] += 1
    return samples, extras


def warnings_for(last, extras):
    """The failure modes that look fine in a log unless you know them."""
    out = []
    up_s = last.get("up_s") or 0
    awake_s = last.get("awake_s") or 0

    if up_s > 90 * 60 and last["timer"] == 0:
        out.append(
            "NOT SLEEPING: over 90 min of uptime and zero timer wakes. The "
            "hourly deep sleep never happened -- check g_on_usb (a gauge "
            "reading of -1 or a cell above the USB threshold keeps the "
            "board always-on)."
        )
    if up_s > 10 * 60 and last["duty"] > 20.0:
        out.append(
            f"DUTY CYCLE {last['duty']:.1f}%: the board is awake for most of "
            "its life. Expect well under 1% once the activity window and the "
            "wake cadence are behaving."
        )
    if awake_s > 60 and last["radio"] > 0.5 * awake_s:
        out.append(
            f"RADIO UP {last['radio']}s of {awake_s}s awake: the radio is "
            "staying on far past the sync that needed it."
        )
    if awake_s > 120 and last["light"] == 0:
        out.append(
            "LIGHT SLEEP NEVER ENTERED: the active window is spinning at "
            "160MHz. Check the gates in app::idle_light_sleep() -- a USB "
            "host being enumerated disables it by design."
        )
    if extras["wakes"]:
        bad = [mv for _, mv, _ in extras["wakes"] if mv < 0]
        if bad:
            out.append(
                f"BATTERY GAUGE returned -1 on {len(bad)} boot(s): no usable "
                "ADC reading, so low-battery protection is blind."
            )
        forced_usb = [c for c, mv, usb in extras["wakes"] if usb and 0 <= mv < 4250]
        if forced_usb:
            out.append(
                f"usb=1 while the cell read below the 4250mV backstop on "
                f"{len(forced_usb)} boot(s): a USB host was enumerated. "
                "Expected on the bench; on battery it would block sleep."
            )
    return out


def main():
    if len(sys.argv) > 2:
        sys.exit(__doc__)
    if len(sys.argv) == 2:
        with open(sys.argv[1], "r", errors="replace") as fh:
            samples, extras = parse(fh)
    else:
        samples, extras = parse(sys.stdin)

    if not samples:
        print(
            "No [ledger] lines found. Is this a log from a build that includes\n"
            "app/power_ledger, and did it get far enough to print a boot line?"
        )
        return 1

    last = samples[-1]
    up_s = last.get("up_s") or 0
    up_h = up_s / 3600.0 if up_s else 0.0

    print(f"samples: {len(samples)} ledger line(s), last tagged '{last['tag']}'")
    print(f"window:  {last['up']} of accumulated wall time")
    print()
    print(
        f"  boots         {last['boots']}  (cold {last['cold']}, "
        f"timer {last['timer']}, button {last['btn']})"
    )
    print(f"  awake         {last['awake']}  ({last['duty']:.2f}% duty cycle)")
    print(f"  radio on      {last['radio']}s")
    print(f"  light sleep   {last['light']}s")
    print(f"  paints        {last['paints']}")
    if "ma" in last:
        print(
            f"  estimated     {last['ma']:.2f}mA avg  ->  ~{last['days']:.1f} days "
            f"on {last['cell']:.0f}mAh"
        )
    else:
        print(
            "  estimated     n/a (device clock was never synced, so there is no "
            "wall-clock reference)"
        )

    if up_h >= 0.05:
        print()
        print("rates (per hour of wall time):")
        print(f"  wakes         {last['boots'] / up_h:.1f}")
        print(f"  radio         {last['radio'] / up_h:.1f}s")
        print(f"  awake         {(last['awake_s'] or 0) / up_h:.1f}s")
        print(f"  paints        {last['paints'] / up_h:.1f}")

    if extras["sleeps"]:
        n = len(extras["sleeps"])
        print()
        print(
            f"deep sleeps entered: {n} "
            f"(shortest {min(extras['sleeps'])}s, longest {max(extras['sleeps'])}s)"
        )
        short = [s for s in extras["sleeps"] if s < 900]
        if short:
            print(
                f"  of which {len(short)} were under 15 min "
                "(event-boundary early wakes, or a CAL_SLEEP_TEST build)"
            )
    if extras["radio_offs"]:
        print(f"radio explicitly stopped: {extras['radio_offs']} time(s)")

    warns = warnings_for(last, extras)
    if warns:
        print()
        for w in warns:
            print(f"!! {w}")
        return 1

    print()
    print("no warnings -- duty cycle, wake cadence and radio time all look sane.")
    print("NOTE: this measures TIME IN EACH STATE, never current. A parked-looking")
    print("board with a live peripheral rail looks perfect here; confirm deep-sleep")
    print("draw with a meter (expect tens of uA, not milliamps).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
