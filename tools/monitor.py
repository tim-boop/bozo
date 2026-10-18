#!/usr/bin/env python3
"""Reset the board and capture its serial log for N seconds, then exit.

`pio device monitor` needs a TTY, so it cannot run from a non-interactive shell
(a script, a CI step, an agent). This does the same job and always terminates.

Needs pyserial, which PlatformIO's own venv already has:

    ~/.platformio/penv/bin/python tools/monitor.py [PORT] [SECONDS] [--no-reset]

The DTR/RTS pulse drives EN low on the C6's USB-Serial/JTAG bridge, i.e. a hard
reset - which is what you want, because the interesting log lines are the ones
from boot. Pass --no-reset to attach to a board that is already running (a sleep
cycle, say) without restarting it.
"""

import sys
import time

import serial


def main() -> int:
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    port = args[0] if args else "/dev/ttyACM0"
    secs = float(args[1]) if len(args) > 1 else 20.0
    reset = "--no-reset" not in sys.argv

    s = serial.Serial(port, 115200, timeout=0.2)
    if reset:
        s.setDTR(False)
        s.setRTS(True)
        time.sleep(0.1)
        s.setDTR(True)
        s.setRTS(False)
        time.sleep(0.1)
        s.setDTR(False)
    s.reset_input_buffer()

    end = time.time() + secs
    while time.time() < end:
        data = s.read(4096)
        if data:
            sys.stdout.write(data.decode("utf-8", "replace"))
            sys.stdout.flush()
    s.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
