# Life Lab: infinite Game of Life simulator

Plain HTML + CSS + vanilla JS (ES modules). No build step, no dependencies, no backend.
Standard Conway rules only (B3/S23) on an effectively infinite board (about +/- 33 million cells from the origin).

## What's in it

| Feature | Where |
|---|---|
| Draw / stamp / random soup / RLE import | toolbar, "Patterns", "Random soup", "Save / share / RLE" |
| Play, pause, step, step back, restart, run N, speed 1 to ~316 gen/s | toolbar |
| Live object tally (still lifes, oscillators, spaceships, active clusters) | right panel |
| Persistent object IDs, birth and end events | right panel + report |
| Focus mode: click an object, camera frames it and follows it, others dim | "Focus" tool or object list |
| Heatmap: zooms out to every cell ever used, coloured by generations alive | "Heatmap" button (H) |
| Report: counts, end type, peak population, longest-lived objects, heat highlights; export JSON / CSV / print | "Report" button |
| Timeline with population graph and birth/death markers, click to jump | bottom bar |
| Shareable link (start position in the URL), named saves in localStorage | "Save / share / RLE" |

## Project layout

```
life-sim/
  public/              <- this folder is what you deploy
    index.html
    style.css
    js/
      life.js          engine: sparse Set grid, step(), RLE, cycle hash
      objects.js       object detection, classification, ID tracking
      patterns.js      pattern library (RLE strings)
      app.js           UI, rendering, camera, heatmap, report
  test/engine.test.js  Node tests for engine + classifier (optional)
  package.json
```

## 1. Run it locally

ES modules do not load from `file://`, so use a tiny local server. From the `life-sim` folder, either:

```bash
python3 -m http.server 8000 --directory public
# or
npx serve public
```

Open http://localhost:8000. Optional engine tests (Node 18+): `npm test`.

## 2. Put it on GitHub

```bash
cd life-sim
git init
git add .
git commit -m "Life Lab v1"
git branch -M main
# create an empty repo on github.com first, then:
git remote add origin git@github.com:<you>/life-sim.git
git push -u origin main
```

## 3. Deploy on Cloudflare Pages

Option A: Git integration (auto-deploys on every push)

1. Cloudflare dashboard > Workers & Pages > Create application > Pages > Connect to Git.
2. Authorize GitHub and pick the `life-sim` repo.
3. Build settings: Framework preset `None`, Build command empty, Build output directory `public`.
4. Save and Deploy. You get a `<project>.pages.dev` URL in about a minute.

Option B: Direct upload from the terminal (no Git needed)

```bash
npx wrangler login
npx wrangler pages deploy public --project-name life-sim
```

Re-run the deploy command whenever you change something.

## 4. Attach your domain

In the dashboard: Workers & Pages > your project > Custom domains > Set up a domain, then enter the hostname.

- **Apex / root domain** (`example.com`): the domain must be a zone on the same Cloudflare account, with your registrar's nameservers pointed to Cloudflare. Cloudflare then creates the DNS record for you.
- **Subdomain** (`life.example.com`): works even if DNS stays elsewhere. Add a CNAME at your DNS provider pointing `life` to `<project>.pages.dev`.

Add the domain inside the Pages project first, then the DNS record. A CNAME made before that tends to give a 522 error. HTTPS certificates are issued automatically; allow a few minutes.

## How the pieces work (so you can modify them)

- **Board**: a `Set` of numbers. `key = (x + 2^25) * 2^26 + (y + 2^25)`, so a neighbour is `key + dx * 2^26 + dy`. `step()` counts neighbours in a `Map` and applies B3/S23, so cost scales with live cells, not board size.
- **Objects**: live cells within 2 cells of each other form one group. Each group is simulated alone (up to 40 generations, groups of 80 cells or fewer) until it repeats. A repeat in place is a still life (period 1) or oscillator; a repeat shifted is a spaceship; no repeat is an "active cluster". Shapes are matched against the pattern library (all rotations/reflections, all phases) to get names like Block, Toad, Glider.
- **Tracking**: each analysis matches groups to the previous ones by name and bounding-box overlap to keep IDs. A group that vanishes ends as "vanished"; groups that merge or turn into something else end as "interaction -> ...".
- **End type**: the whole board is hashed each generation (translation-invariant). A repeat means periodic, stable or travelling. Otherwise, if no active clusters remain and nothing happened for 20 generations, the report says "Settled".
- **Heatmap**: a `Map` of cell to number of generations alive. Heatmap mode auto-fits the camera to the bounding box of every cell ever alive; zoomed far out it paints per pixel.
- **Step back**: replays from the starting position, so heat, tallies and reports stay exact. Very long runs rewind more slowly (capped at 30,000 generations).

## Known limits

- Busy regions (guns, soups) are grouped by proximity, so counts there are approximate: one object can be split or merged between frames, which inflates "ever seen" counts.
- Above 1,500 live cells the analysis runs every 4 generations, above 8,000 every 16. Fast spaceships can be mis-tracked at those intervals.
- Editing the board (draw, stamp, soup, clear) pauses and starts a fresh run from the edited position.
- No pinch zoom on touch screens; use the + and - buttons.

## Ideas for later

Batch soup experiments, other rule sets (HighLife, Day & Night), GIF export, a Web Worker for the simulation loop.
