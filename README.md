# Life Lab — Conway's Game of Life

An infinite-board Game of Life simulator (rule B3/S23) in plain HTML, CSS and JavaScript.
There is no build step, no dependencies, and no backend, so it can be hosted as a static site.

## Features
- Infinite board (sparse set of live cells), pan, zoom, minimap
- Draw or erase by click-drag, random soups (size + density), pattern library, RLE/plaintext import and export
- Play, pause, step, step back (500 gens of history), speed 1–1000 gens/sec, Run N, Run until stable, Reset to start
- Live object detection: every separate piece is simulated alone and labelled still life, oscillator (with period),
  spaceship (with velocity) or active region, then named from a catalog (block, beehive, glider, LWSS, pulsar…)
- Running tally: how many of each object are on the board now and how many have ever appeared
- Focus mode: click an object (Select tool) or a tally row to follow it, auto-zoom and dim everything else
- Heatmap: how many generations each cell was alive, on the board (H) and in the report
- Report: end type (extinct / stable / periodic P / stable + spaceships / evolving), generations, object counts by type,
  peak population, population chart, full object table. Export JSON, CSV, heatmap PNG, or print
- Saved snapshots (browser localStorage) and shareable links (`#rle=...`)

## Files
```
index.html      page layout
styles.css      styling
js/life.js      engine: step rule, hashing, RLE parse/export
js/objects.js   segmentation, classification, naming, tracking (tunable CONFIG at the top)
js/patterns.js  pattern library and naming catalog
js/app.js       UI, rendering, input, simulation loop (tunable settings at the top)
js/report.js    report modal and exports
_headers        Cloudflare Pages caching/security headers
```

## Run it locally
The JS uses ES modules, which browsers will not load from `file://`. Serve the folder instead:
```bash
cd path/to/repo
python3 -m http.server 8000
# open http://localhost:8000
```
(or `npx serve .`)

## Put it on GitHub
Extract the zip into your empty repo folder so that `index.html` sits at the top level, then:
```bash
git add .
git commit -m "Life Lab: Game of Life simulator"
git branch -M main
git remote add origin git@github.com:YOUR_USER/YOUR_REPO.git   # skip if already set
git push -u origin main
```

## Host on Cloudflare Pages (free)
1. Go to the Cloudflare dashboard → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**.
2. Pick your repo and the `main` branch.
3. Build settings: **Framework preset: None**, **Build command: (leave empty)**, **Build output directory: `/`**.
4. Click **Save and Deploy**. You'll get a `your-project.pages.dev` URL in about a minute.
   Every `git push` to `main` redeploys automatically.

(Cloudflare's newer UI may steer you toward "Workers". If so, choose the Pages / "static assets" option, or
in the Workers flow set no build command and the assets directory to `.`.)

### Use your own domain
- **Domain already on Cloudflare (nameservers point to Cloudflare):** Pages project → **Custom domains** →
  **Set up a custom domain** → enter `life.yourdomain.com` (or the apex `yourdomain.com`). Cloudflare adds the DNS record for you.
- **Domain at another registrar:** either move its nameservers to Cloudflare (Add a site in the dashboard, then
  change nameservers at the registrar), or for a subdomain just add a **CNAME** record at your registrar:
  `life` → `your-project.pages.dev`, then add the same domain under **Custom domains** in Pages.
- HTTPS certificates are issued automatically; it can take a few minutes to go live.

### No GitHub? Direct upload
Pages → **Create** → **Upload assets** → drag the extracted folder in. Or with the CLI:
```bash
npx wrangler pages deploy . --project-name life-lab
```

## Tuning
Settings that change behaviour are constants at the top of the files:
- `js/objects.js` → `CONFIG`: `MERGE_DIST` (how close cells must be to count as one object), `CLASSIFY_GENS`,
  `MAX_OBJ_CELLS`, `CONFIRM_GENS` (how long an object must survive before it is counted), `MAX_TRACK_POP`.
- `js/app.js`: `HISTORY_LIMIT`, `HASH_WINDOW`, `UNTIL_STABLE_CAP`, `SHIP_STABLE_GENS`.

## How object detection works
1. Live cells within `MERGE_DIST` of each other are grouped into one piece (connected components).
2. Each piece is simulated alone on an empty infinite plane for up to `CLASSIFY_GENS` generations.
   If its shape returns to the starting shape after `p` generations with offset `(dx, dy)`, it is a still life (`p = 1`),
   an oscillator (offset 0) or a spaceship (nonzero offset). Otherwise it is an "active region".
3. The name comes from the canonical form (smallest of the 8 rotations/reflections across all phases), matched against
   the catalog in `patterns.js`. Unknown objects get a generated name such as `P2 oscillator 12c #h59d`.
4. Pieces are matched to the previous frame by name and position to keep a persistent ID. A piece is added to the
   "ever seen" tally once it has survived `CONFIRM_GENS` generations.

The board end type uses exact hashing of the whole board (finds still and periodic endings) plus the object classifier
(finds endings where gliders or other spaceships fly away forever, which never repeat exactly).

## Shortcuts
Space play/pause · → step · ← step back · [ ] speed · D draw · P pan · S select · F fit · H heatmap ·
C color by type · G grid · R rotate stamp · Esc unfocus. Right- or middle-drag pans, scroll zooms.
