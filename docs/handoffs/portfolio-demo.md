# Embed the Flüd demo

[The road to the ER](https://tidalbyte.vercel.app/demo/index.html) is a short interactive model of Houston’s Texas Medical Center. Press **Play storm**, scrub between four stages, or turn the model by dragging it. The rotation buttons and timeline also work with a keyboard. Playback starts on demand and stops at the last stage.

## Add it to a portfolio

Paste this into an HTML or custom embed block. The height leaves room for the map, playback controls and credits on a phone.

```html
<iframe
  src="https://tidalbyte.vercel.app/demo/index.html"
  title="Flüd — a Houston flood and ambulance routing demo"
  loading="lazy"
  style="display:block; width:100%; height:clamp(38rem,65vw,42rem); border:0"
></iframe>
```

To host your own copy, move the entire [demo folder](../../apps/web/public/demo) to your site’s public directory and point the iframe to its `index.html`. The five files use relative paths and run on an ordinary static HTTP server. The link to the full simulator opens the matching Houston region in a new tab from an embed. Keep the map credits with the data.

## What the replay measures

The 620 × 480 m model shows buildings and roads around the Red Duke Trauma Institute. AquaGrid moves a six-hour, 125 mm/h hypothetical rainfall footprint towards Fannin Street and evaluates the full road graph at each saved position. At the start, the modeled ambulance trip is 1.57 km. At peak flooding, 41 road segments in the displayed area close and the full trip reroutes to 2.61 km. The timeline follows the position of the storm along its track.

Street widths and some building heights are estimates. Blue bands show the modeled depth sampled on road segments. The scene is a planning example and carries no live road or hospital status. The JSON records the geometry licenses, model fingerprint, assumptions and evaluation against its training simulator. The player works without provider keys, an inference server or live map tiles.

## Reproduce and verify

From a clean checkout, serve the committed demo directly with `python -m http.server 8080 --directory apps/web/public` and open `http://localhost:8080/demo/`. For new snapshots, prepare `medical-center-brays` following the [simulator setup](../../simulator/README.md), then run `python scripts/export_portfolio_demo.py` from the repository root in the simulator Python environment.

Run `npm ci --prefix simulator/qa` and `node simulator/qa/verify-portfolio-demo.mjs` for a cross-origin embed test at 390, 768 and 1440 pixels. Set `QA_CHROME_PATH` to a local Chrome binary or install Playwright Chromium. Set `QA_DEMO_URL` to test a deployed copy. The check writes screenshots to the system temporary directory.
