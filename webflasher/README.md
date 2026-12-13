# webflasher

The browser flasher published to GitHub Pages. It lists every published release
and flashes the selected one over USB with [ESP Web Tools](https://esphome.github.io/esp-web-tools/),
no toolchain required.

**Desktop Chrome or Edge only** — Web Serial isn't in Firefox or on phones, and
the flasher is for the bozo board (Waveshare ESP32-C6-ePaper-1.54) alone.

## How a release reaches the page

1. Push a `v*` tag. `.github/workflows/release.yml` builds the firmware, takes
   PlatformIO's merged image (`.pio/build/esp32-c6/firmware.factory.bin`, flashed
   at offset 0) and attaches it to a GitHub release.
2. That release publishes, which runs `.github/workflows/pages.yml`. It calls
   `tools/build_flasher_site.py` to copy every release's bin into the site and
   write `firmware/index.json`, then deploys to Pages.

Bins are served from the Pages origin, never from the release asset URL: GitHub
release assets carry no CORS header, so `fetch` would be blocked.

## Run it locally

The page needs a server (Web Serial wants `https` or `localhost`) and a firmware
index to show:

```bash
python3 tools/build_flasher_site.py --repo tim-boop/bozo --out _site
python3 -m http.server -d _site 8000
```

Then open `http://localhost:8000`. If the repo is private, add
`--token "$(gh auth token)"` — unauthenticated release lookups 404.

The site only works if the repo is public: Pages on a private repo needs a paid
plan, and ESP Web Tools can only reach firmware it can fetch without auth.
