# manual

The bozo documentation site, built with [Astro](https://astro.build/) and
[Starlight](https://starlight.astro.build/). It is a static site: `npm run build`
writes plain HTML, CSS and JS to `dist/`.

Pages are Markdown/MDX files under `src/content/docs/`. Navigation is configured
in `astro.config.mjs`; theme tokens and component tweaks live in
`src/styles/custom.css`. Fonts in `public/fonts/` are copied from
`webflasher/fonts/` and carry their own OFL licences.

## Run it locally

```bash
npm install
npm run dev
```

Then open `http://localhost:4321`.

## Build

```bash
npm run build
npm run preview
```

## Publishing

The site is a mockup for now and is not wired into the Pages workflow yet. The
intended home is the existing `tim-boop.github.io/bozo/` Pages site (for example
under `/manual/`), alongside the web flasher.
