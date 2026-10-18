# tools/ — host-side helpers (run on the laptop, not the device)

## `fetch_lvgl.sh` — get the LVGL source

```bash
./tools/fetch_lvgl.sh
```

Downloads LVGL 9.3.0 into `lib/lvgl/` (git-ignored). Run once after cloning;
`pio run` cannot find LVGL without it.

## `build.sh` — a low-parallelism build

```bash
tools/build.sh                                  # build
tools/build.sh --target upload --upload-port /dev/ttyACM0
```

Runs `pio run -j 2`, which keeps a full build from saturating the machine. Set
`PIO_JOBS` to change the job count. All args pass through to `pio run`.

## `monitor.py` — capture a serial log and exit

```bash
~/.platformio/penv/bin/python tools/monitor.py /dev/ttyACM0 20 [--no-reset]
```

Resets the board, captures N seconds of log, and exits. `pio device monitor`
needs a TTY, so it can't run from a script or an agent; this can. Needs pyserial,
which PlatformIO's own venv already has. `--no-reset` attaches to a board that's
already running (a sleep cycle, say) without restarting it.

## `power_report.py` — turn a soak log into a power verdict

```bash
python3 tools/power_report.py soak.log
```

Summarises the firmware's `[ledger]` lines into the numbers worth comparing
before and after a change, and flags the failure modes behind the original ~12h
battery life. Exits 1 if any warning fired, so it can gate a soak in a script.
