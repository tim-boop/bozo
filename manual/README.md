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

Then open `http://localhost:4321/bozo/manual/`.

## Build

```bash
npm run build
npm run preview
```

## Publishing

The site builds as part of `.github/workflows/pages.yml` and is published on
the public Pages site under `/bozo/manual/`, alongside the web flasher.
