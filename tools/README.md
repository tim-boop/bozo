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

## `pii_scan.py` — keep personal data out of git

```bash
python3 tools/pii_scan.py                      # uses ~/.config/bozo/pii-terms
python3 tools/pii_scan.py --history --explain  # also commits, and show the pattern
```

Two layers:

- **Personal terms** from `~/.config/bozo/pii-terms` or the `PII_TERMS` CI
  secret. Always fatal, and the list never enters git.
- **Generic shapes** — emails, phone numbers, meeting links and street
  addresses — in every tracked file, filename, image (OCR) and PDF. Mocks and
  screenshots must use the fictional values in `tools/pii_allowlist.txt`
  (`*@bozo.example` / `*@example.com`, `+61 2 5550 0100`, `12 Example Street`);
  anything else fails.

Add a new safe fake to the allowlist rather than weakening a pattern. Personal
terms come first, so a real value is never rescued by an allowlist entry. Hits
print as `file:line [label]`, never the value, because CI logs become public.

## `secrets_scan.py` — no committed credentials

```bash
python3 tools/secrets_scan.py            # tracked tree
python3 tools/secrets_scan.py --history  # every commit's added lines
```

Provider prefixes (AWS, GitHub, Google, Slack, Stripe, OpenAI, Anthropic), PEM
private keys, JWTs, bearer headers and generic `api_key = "..."` assignments.
Documentation placeholders such as `your-key-here` or `${API_KEY}` are skipped;
`tools/secrets_allowlist.txt` is for the rare rest. A hit means rotate first,
then remove; a revert does not remove it from history.

## `fmt.sh` — format every language

```bash
./tools/fmt.sh            # fix
./tools/fmt.sh --check    # CI mode
```

Runs Ruff (Python), clang-format (C++; vendored `src/platform/port_*` and
`epaper_config.h` excluded) and Prettier (companion). CI pins the same versions
in `.github/workflows/checks.yml`.
