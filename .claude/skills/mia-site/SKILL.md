---
name: mia-site
description: How the NADIM × Museum of Islamic Art QR site (ND-F/Q, mia.nadimfoundation.org) works and how to change it safely — short-link routing in 404.html, the c.html piece page (the only page since 2026-12-10), artworks.json from the Google Sheet, photo file names and photo rules, comb groups, prebuilt PDFs, hosting, and how to test. Use for any change to the piece pages, links, photos, QR targets, or the sheet columns.
---

# MIA QR site (ND-F/Q)

Short copy for claude.ai web sessions. The master is the owner's private skill `NDF-MIA-QR` (updated 2026-12-10).

## Hosting
- **https://mia.nadimfoundation.org** = Cloudflare Pages `ndf-mia-site` (since 2026-10-11, GoDaddy CNAME `mia`). Vercel
  still deploys every push as backup; Cloudflare Worker `ndf-mia` serves JSON + images to the pages.
- Unknown paths render `404.html` (JS router). Cloudflare 308-redirects `c.html` to `/c`: use `curl -L`.
- `_headers`: `/data/*` no-cache, `/images/*` `max-age=300`. A big push can fail the Worker build: retry with an empty commit.
- The owner also uploads files on github.com: always fetch/rebase before pushing.

## Data flow
- Source of truth: Google Sheet **"QR"** (`1HWtUoPtuSHi8XwwvxRrCXHycdeM7M1jsYj_5OIsatF8`), tab `data` (pieces + one row per
  comb group) and tab `combs` (one row per comb). Columns are read **by header name**.
- The Sheet's Apps Script `exportJSON` commits `data/artworks.json` (menu MIA > Publish now, or auto after edits, or
  10:00/15:00 Cairo). **Never hand-edit artworks.json**: change the sheet.
- Keys: `id inventory_number title_* from_* desc_* date_* dimensions_* section_* hall_* material_* info_en1..N info_ar1..N
  dsc_en1..N dsc_ar1..N video_url video_url2 video_url3 reel_url reel_url2 reel_url3 LINK QR registered_* acquisition_*
  catalogue_no catalogue_page image1..N`. N is open-ended (min 5, max 52); pages use `slotCount()`/`imageList()`, never a fixed 5.
- Pages render `dsc_*` paragraphs when any exist, otherwise `desc_*`. Slot N photo goes with `info_<lang>N` (caption) and
  `dsc_<lang>N` (paragraph after it).
- Public catalogue `/catalogue` (2026-12-14): one file `catalogue/index.html` (reads artworks.json + files.json; excluded
  from Functions in `_routes.json`). Piece count = printed catalogue numbers in `catalogue_no` (184); special pieces =
  `SPECIAL_IDS` in the page; layout fixed in the English order in both languages. Change it only when the owner asks.
- Staff review notes: the staff catalogue (`/staff-ndf-mia-only-7k3q`) posts to `functions/api/feedback.js` (Cloudflare Pages
  Function, env `FEEDBACK_URL` + `FEEDBACK_KEY`) -> the Sheet's Apps Script `doPost` -> tab `feedback`. Notes are never applied
  automatically; the owner edits tab `data` by hand.

## Photo file names (`.webp` INSIDE `images/`, case-sensitive)
| Slot | File (piece `6`) |
|---|---|
| 1 (hero) | `6.webp` |
| 2..26 | `6b.webp` .. `6z.webp` |
| 27..52 | `6aa.webp` .. `6az.webp` (`a` + letter of slot-26) |
- Front + back side by side: hero `6.webp` + `6a.webp`; slot 2..26 `6b.webp` + `6bb.webp`. `b` = a different second photo.
  Pair is `direction: ltr` (front always left, also in Arabic), centred vertically.
- Up to 3 side by side (2026-12-06): slot 2..26 `6b` + `6bb` + `6bbb` (hero stays 2: `6aa` = slot 27). One caption per image: write `info_<lang><n>` as `cap1 || cap2 || cap3` (left to right = file order); no `||` = one shared caption as before. Phones keep them side by side too (smaller caption font). Code: `groupSrcs`/`fillGroup` in c.html (page + PDF); staff page shows `pair3`.
- `q6.webp`, `q6b.webp` ... were for the removed `/q6` viewer page: nothing shows them now.
- Comb photos: `images/combs/<CODE>/<inventory with / as ->.webp`, extras `...b/c/d.webp`.
- A new slot photo appears after the next exporter run (it lists `images/` to decide which slots exist).

## Speed: phone copies + photo list (2026-12-10)
- `tools/photos/build.js` (Action **Phone photo copies**, `.github/workflows/photos.yml`, runs on every push to `images/**`
  and commits the result): `phone/<path>.webp` (fit 1200x2000, q80; only when < 85% of the original), `thumb/combs/...`
  (240 px, comb strip + views), `data/files.json` = every piece/comb photo `[w, h, hash, phone?, thumb?]`. Originals untouched.
- c.html reads `files.json` with the data: asks only for files that exist (no slot/pair/cover guessing), loads a slot's
  photos together, reserves their space (`reserveSpace`), phones (short screen side <= 600) get `phone/...?v=<hash>`,
  zoom shows the copy at once then swaps to the original. No `files.json` = old behaviour (probe and see).
- HD zoom (2026-12-13): 4096 px copies live on a separate free Cloudflare Worker `mia-hd` (https://mia-hd.ebraheem-shaar.workers.dev/,
  `hd.json` + `i/<path>.webp?v=<hash>`, NOT in this repo). After all page photos load, c.html downloads the HD copies of the
  page photos one by one; zoom past 1.8x shows HD. Off for Save-Data and automated browsers. Changing a photo here does
  not update its HD copy: rebuild + upload it from the owner's PC (`C:\ClaudeWork\mia_hd\README.md`).
- Everything from the same site: data, photos, logos (`images/logo-mia-web.webp` 39 KB in the header; `logo-mia.svg`
  980 KB stays for PDFs), Tajawal in `fonts/`, 4 Font Awesome icons as inline SVG. The `ndf-mia` Worker is no longer used
  by the page. Analytics (gtag) loads after the first photo or 8 s. `_headers`: `/phone /thumb /fonts` cached 1 year.
- **No lazy-loading** (owner rejected it: photos were still loading when visitors reached them).
- Old page addresses `/scan-b /scan /wide /n` = Pages Functions (`functions/*.js`) that 302 to `/c?...` (Cloudflare had
  7-day saved copies of them).

## Photo rules (owner's)
- webp, each <= 1000 KB. **Never crop** without asking. Long side 2048; very elongated pieces (ratio > 3) up to 4096.
- Orientation like the NF-MIA catalogue; front and back same orientation; plain backs are removed; combs teeth UP.
- Visitors can't save photos (right-click / long-press / drag blocked); the PDF download stays.

## Routing (`404.html`, last path segment)
**c.html is the only page** (2026-12-10). The old trial pages (scan-b /q, scan /m, wide /w, n /n) were removed; their code
is in git history (last commit with them: c67616e). Their links still work: `/q6 /m6 /w6 /n6` = `/6`, and the old file
names (`scan-b.html?id=6`, `scan.html`, `wide.html`, `n.html`, `artwork.html`) open `c.html` with the same query.
Everything lands on `c.html` (**printed QR stickers**; id first, then inventory number).
- Comb groups: `/<CODE>` (SSC DSC DLC DEP DRK DGD DGR DGO DVG DZM DAC) = viewer + thumbnails, fields switch per comb.
- Unknown id or no id = redirect to `/Preface` (`goPreface()`).
- Inventory numbers open their piece (`findArtwork()`, id always wins). `404.html` joins numeric paths: `/8367/2` = `8367-2`.

## Rules that must not break
- **Printed ids are permanent.** Old: 0, aq, gw, ha, gn, 1–77 (74/75 unused; `ha` and `aq` were taken out of the exhibition 2026-12-10 and open the Preface on purpose, never reuse those ids); old group codes 67=SSC 69=DSC 70=DLC 71=DEP
  72=DRK 73=DGO 76=DAC redirect in 404.html. Catalogue pieces from 80. Never renumber; new pieces take the next free number.
- **No previous/next piece navigation** (removed on purpose).
- Edit `c.html` only; change only what was asked.

## Downloaded PDF
Prebuilt: `.github/workflows/pdfs.yml` runs `tools/pdf/build.js` (headless Chrome per id × ar/en, the page's own
`prDoc`/`prGroupDoc`) and force-pushes to branch `pdfs` (+ `manifest.json`); the button downloads from jsDelivr @sha.
PDFShift (`api/pdf.js`) is retired: never call it.
Groups with more than 80 comb photos (only DEP) use 480 px photos instead of 700 so the PDF stays under jsDelivr's
~20 MB limit (DEP 17.5 MB).

## Testing
- Use a tiny node server that serves files and falls back to `404.html` (python http.server does not route).
- Full test on 3 browser engines: `tools/site-test` (GitHub: Actions > Site test > Run workflow).
- Device × language matrix (`localStorage.nadim_lang = 'ar'|'en'`): no page errors, `scrollWidth - innerWidth == 0`.
- `let` globals (`artwork`, `allArtworks`) are not on `window`: wait with `typeof artwork !== 'undefined' && artwork`.
- Safari: no bare `inset:`; pair `backdrop-filter` with `-webkit-backdrop-filter`.
- Dark mode: keep `<meta name="color-scheme" content="light dark">` and `body{color-scheme:light} body.dark{color-scheme:dark}` in c.html, else phone browsers force their own dark colours. Start theme: saved moon/sun choice wins, else follow the device dark setting.
