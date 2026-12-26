# Rough Draft artwork

Everything below is generated, so it stays in step with the game:

```sh
npm run dev        # in one terminal
npm run artwork    # in another (add a URL if the dev server isn't on port 5173: node scripts/artwork.mjs URL)
```

It needs Playwright's headless Chromium or Chrome (set `CHROME_BIN` to point elsewhere), and ImageMagick.

- **Icons** (`public/assets/ui/`): drawn from `brand/icon.svg`, the red corner sign filling the whole square. They are full-bleed, because iOS and Android cut their own corners.
- **Logo** (`brand/logo.png`, `public/assets/ui/logo.webp`): the rally plate in `brand/logo.svg`. Its lettering is live text, so it is rendered on a page of the game's, which has the fonts.
- **Social card** (`public/assets/img/og-image.jpg`): the running game, posed by `brand/og-image.js`, with the logo on top. The pose and the dust are fixed, so it comes out the same every time.

## Colours

They are in `COLOUR` in `src/game/Ink.ts`.

| | |
| --- | --- |
| Paper, launch and theme colour | `#f6f3ea` |
| Ink | `#1d1d1d` |
| Pencil | `#8d8a84` |
| Green, yellow, orange, red | `#2e9e5b` `#e9b91c` `#ee7a1d` `#d8322c` |
