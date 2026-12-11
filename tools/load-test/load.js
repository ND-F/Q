// Load test: many visitors opening pieces at the same time, like people scanning QR stickers in the museum.
// زوار كتير بيفتحوا القطع في نفس الوقت (زي ناس بتصوّر أكواد QR في المتحف)، والحمل بيطلع على درجات لحد الذروة.
//
// Usage: node load.js <base-url> <out-folder> [--users=2000] [--shard=1/1] [--start=<epoch ms>]
//                     [--step=120] [--hold=5] [--think=20-60] [--phone=80] [--abort=10]
//                     [--data=../../data/artworks.json] [--files=../../data/files.json]
//   --users  peak visitors at the same time for THIS runner (the workflow splits 2000 over 4 runners = 500 each)
//   --shard  i/n: this runner's part; the steps below are the whole test's numbers, each runner takes 1/n of them
//   --start  wall-clock start so every runner climbs together (the workflow sets it)
//   --step   seconds per step (30 s climb + the rest steady); --hold = minutes at the peak
//   --think  seconds a visitor reads a piece before scanning the next one
//   --phone  % of visitors on a phone (phone/ copies), the rest get the original photos (desktop / tablet)
//   --abort  stop early if more than this % of requests fail over the last 30 s
//
// One visit (what c.html really asks for, read from data/files.json the same way the page does):
//   GET /<id> (404.html router) -> GET /c?id=<id> -> data/artworks.json + data/files.json + fonts + logos -> first photo -> the other photos.
// Each visitor has its own connections (max 6, like a browser) and its own cache: fonts/phone/thumb are kept,
// images/ for 5 minutes, html/json are asked again with If-None-Match (all as in _headers).
// No JavaScript runs, so Google Analytics and the feedback function are never touched. No Pages Function is called.

const fs = require("fs");
const path = require("path");
const http = require("http");
const https = require("https");

const arg = (n, d) => { const a = process.argv.find(x => x.startsWith("--" + n + "=")); return a ? a.split("=").slice(1).join("=") : d; };
const BASE = (process.argv[2] || "https://mia.nadimfoundation.org").replace(/\/$/, "");
const OUT = process.argv[3] || "out";
const PEAK = +arg("users", 2000);
const [SHARD, SHARDS] = arg("shard", "1/1").split("/").map(Number);
const START = +arg("start", Date.now());
const STEP_S = +arg("step", 120);
const HOLD_S = +arg("hold", 5) * 60;
const [THINK_MIN, THINK_MAX] = arg("think", "20-60").split("-").map(Number);
const PHONE_PCT = +arg("phone", 80);
const ABORT_PCT = +arg("abort", 10);
const TIMEOUT_MS = 30000;
const UA = "NadimLoadTest/1.0 (ND-F/Q tools/load-test)";
const lib = BASE.startsWith("https:") ? https : http;
fs.mkdirSync(OUT, { recursive: true });

// ---- the climb: share of the peak at each step (whole test: 100, 250, 500, 1000, 1500, 2000 for a 2000 peak) ----
const SHARES = [0.05, 0.125, 0.25, 0.5, 0.75, 1];
const STEPS = SHARES.map((s, i) => ({
  i, share: s, users: Math.max(1, Math.round(PEAK * s)),
  totalUsers: Math.round(PEAK * SHARDS * s),
  from: i * STEP_S, to: i === SHARES.length - 1 ? i * STEP_S + Math.max(HOLD_S, STEP_S) : (i + 1) * STEP_S,
}));
const END_S = STEPS[STEPS.length - 1].to;
const RAMP_S = Math.min(30, STEP_S / 2);
// visitors wanted at second t: climb over RAMP_S at the start of each step, then steady
function wanted(t) {
  if (t < 0 || t >= END_S) return 0;
  const st = STEPS.find(s => t >= s.from && t < s.to);
  const prev = st.i ? STEPS[st.i - 1].users : 0;
  const k = Math.min(1, (t - st.from) / RAMP_S);
  return Math.round(prev + (st.users - prev) * k);
}
const stepAt = t => (STEPS.find(s => t >= s.from && t < s.to) || STEPS[STEPS.length - 1]).i;

// ---- what each piece asks for (same rules as c.html shownSrc/thumbSrc) ----
const artworks = JSON.parse(fs.readFileSync(arg("data", path.join(__dirname, "../../data/artworks.json")), "utf8"));
const FILES = JSON.parse(fs.readFileSync(arg("files", path.join(__dirname, "../../data/files.json")), "utf8")).files;
const key = s => s.replace(/^images\//, "").replace(/\.[^.]+$/, ".webp");
const shown = (k, phone) => (phone && FILES[k][3]) ? "/phone/" + key(k) + "?v=" + FILES[k][2] : "/" + k;
const thumb = (k, phone) => FILES[k][4] ? "/thumb/" + key(k) + "?v=" + FILES[k][2] : shown(k, phone);
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const IDS = artworks.map(a => String(a.id)).filter(Boolean);
function photosFor(id, phone) {
  const keys = Object.keys(FILES);
  if (/^[A-Z]{3}$/.test(id)) { // comb group: strip of small photos + the first comb's photos
    const inGroup = keys.filter(k => k.startsWith("images/combs/" + id + "/")).sort();
    const mains = inGroup.filter(k => /\/[\d-]+\.webp$/.test(k));
    const first = mains[0] ? inGroup.filter(k => k.startsWith(mains[0].replace(/\.webp$/, ""))) : [];
    return [...first.map(k => shown(k, phone)), ...mains.slice(1).map(k => thumb(k, phone))];
  }
  const re = new RegExp("^images/" + esc(id) + "[a-z]*\\.webp$");
  const list = keys.filter(k => re.test(k)).sort((a, b) => a.length - b.length || (a < b ? -1 : 1));
  return list.map(k => shown(k, phone));
}
const PLAN = {};
for (const id of IDS) PLAN[id] = { phone: photosFor(id, true), desk: photosFor(id, false) };
const SHELL = ["/images/logo-v-teal-tight.svg", "/images/logo-mia-web.webp", "/images/pattern-beige.svg?v=2", "/images/icon-teal.svg?v=2"];
const FONTS = { ar: ["500-arabic", "800-arabic", "900-arabic"], en: ["500-latin", "800-latin", "900-latin"] };

// ---- results: per step and kind, log-scale histograms (2% buckets) so runners can be merged ----
const B = Math.log(1.02);
const bucket = ms => Math.max(0, Math.floor(Math.log(Math.max(1, ms)) / B));
function stat() { return { n: 0, err: 0, blocked: 0, bytes: 0, codes: {}, total: {}, ttfb: {} }; }
const res = STEPS.map(s => ({ step: s.i, users: s.totalUsers, kinds: {}, visits: { n: 0, total: {} } }));
const recent = []; // [time, failed] for the abort check
function record(kind, t0, ttfb, ms, code, bytes, failed, blocked) {
  const r = res[stepAt((t0 - START) / 1000)];
  const k = r.kinds[kind] = r.kinds[kind] || stat();
  k.n++; k.bytes += bytes; k.codes[code] = (k.codes[code] || 0) + 1;
  if (failed) k.err++;
  if (blocked) k.blocked++;
  if (!failed) { const b = bucket(ms); k.total[b] = (k.total[b] || 0) + 1; if (ttfb != null) { const c = bucket(ttfb); k.ttfb[c] = (k.ttfb[c] || 0) + 1; } }
  recent.push([Date.now(), failed ? 1 : 0]);
}

// ---- one request, with the visitor's cache ----
function get(v, url, kind, okCodes) {
  const now = Date.now();
  const c = v.cache[url];
  if (c && c.until > now) return Promise.resolve();
  const headers = { "User-Agent": UA, "Accept-Encoding": "gzip, br", "Accept-Language": v.lang === "ar" ? "ar-EG,ar;q=0.9" : "en-US,en;q=0.9" };
  if (c && c.etag) headers["If-None-Match"] = c.etag;
  return new Promise(done => {
    const t0 = Date.now(); let ttfb = null, bytes = 0, fin = false;
    const end = (code, failed, blocked) => { if (fin) return; fin = true; record(kind, t0, ttfb, Date.now() - t0, code, bytes, failed, blocked); done(); };
    const req = lib.get(BASE + url, { agent: v.agent, headers, timeout: TIMEOUT_MS }, r => {
      ttfb = Date.now() - t0;
      r.on("data", d => { bytes += d.length; });
      r.on("end", () => {
        const code = r.statusCode;
        const blocked = !!r.headers["cf-mitigated"] || code === 429 || (code === 403 && /cloudflare/i.test(r.headers.server || ""));
        const ok = (okCodes || [200]).includes(code) || code === 304;
        if (ok) {
          const cc = r.headers["cache-control"] || "";
          const age = /immutable/.test(cc) ? 365 * 86400 : +((cc.match(/max-age=(\d+)/) || [])[1] || 0);
          v.cache[url] = { etag: r.headers.etag || (c && c.etag), until: Date.now() + age * 1000 };
        }
        end(code, !ok, blocked);
      });
      r.on("error", () => end("cut", true, false));
    });
    req.on("timeout", () => { req.destroy(new Error("timeout")); end("timeout", true, false); });
    req.on("error", e => end(/timeout/.test(e.message) ? "timeout" : (e.code || "neterr"), true, false));
  });
}

// ---- one visitor: scan a piece, read it, scan another, until the climb no longer wants them ----
let stop = false, abortReason = "", maxLag = 0;
async function visitor(n) {
  const v = { lang: Math.random() < 0.5 ? "ar" : "en", phone: Math.random() * 100 < PHONE_PCT, cache: {},
    agent: new lib.Agent({ keepAlive: true, maxSockets: 6 }) };
  try {
    while (!stop && n < wanted((Date.now() - START) / 1000)) {
      const id = IDS[Math.floor(Math.random() * IDS.length)];
      const t0 = Date.now();
      await get(v, "/" + encodeURIComponent(id), "page", [200, 404]);
      await get(v, "/c?id=" + encodeURIComponent(id), "page", [200]);
      await Promise.all([get(v, "/data/artworks.json", "data"), get(v, "/data/files.json", "data"),
        ...FONTS[v.lang].map(f => get(v, "/fonts/tajawal-" + f + ".woff2", "font")),
        ...SHELL.map(s => get(v, s, "logo"))]);
      const photos = v.phone ? PLAN[id].phone : PLAN[id].desk;
      if (photos[0]) await get(v, photos[0], "photo");
      await Promise.all(photos.slice(1).map(p => get(v, p, "photo")));
      const r = res[stepAt((t0 - START) / 1000)];
      r.visits.n++; const b = bucket(Date.now() - t0); r.visits.total[b] = (r.visits.total[b] || 0) + 1;
      // reading time, but leave early when the climb goes down / ends
      const until = Date.now() + (THINK_MIN + Math.random() * (THINK_MAX - THINK_MIN)) * 1000;
      while (!stop && Date.now() < until && n < wanted((Date.now() - START) / 1000)) await sleep(1000);
    }
  } finally { v.agent.destroy(); }
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  console.log(`shard ${SHARD}/${SHARDS}: up to ${PEAK} visitors here (${PEAK * SHARDS} in all), ${IDS.length} pieces, ${END_S} s, base ${BASE}`);
  if (Date.now() < START) await sleep(START - Date.now());
  else maxLag = Date.now() - START;
  const running = new Set();
  let next = 0; // visitors are numbered; visitor n lives while wanted() > n
  const tick = setInterval(() => {
    const t = (Date.now() - START) / 1000;
    // abort: too many failures in the last 30 s
    const cut = Date.now() - 30000; while (recent.length && recent[0][0] < cut) recent.shift();
    const bad = recent.reduce((s, x) => s + x[1], 0);
    if (!stop && recent.length >= 200 && bad * 100 / recent.length > ABORT_PCT) {
      stop = true; abortReason = `stopped at ${Math.round(t)} s (step ${stepAt(t) + 1}): ${Math.round(bad * 100 / recent.length)}% of requests failed in the last 30 s`;
      console.log(abortReason);
    }
    if (stop || t >= END_S) return;
    const w = wanted(t);
    for (let n = 0; n < w; n++) {
      if (running.has(n)) continue;
      running.add(n);
      visitor(n).catch(e => console.log("visitor error", e.message)).finally(() => running.delete(n));
    }
    if (Math.floor(t) % 30 === 0) console.log(`${Math.round(t)} s: ${running.size} visitors`);
  }, 1000);
  while (!stop && (Date.now() - START) / 1000 < END_S) await sleep(1000);
  clearInterval(tick);
  const waitEnd = Date.now() + 40000; // let open visits finish (or time out)
  while (running.size && Date.now() < waitEnd) { stop = true; await sleep(500); }
  const file = path.join(OUT, `shard-${SHARD}.json`);
  fs.writeFileSync(file, JSON.stringify({ base: BASE, shard: SHARD, shards: SHARDS, peak: PEAK * SHARDS, start: START, lagMs: maxLag,
    stepSeconds: STEP_S, holdSeconds: HOLD_S, phonePct: PHONE_PCT, think: [THINK_MIN, THINK_MAX], abort: abortReason, leftOpen: running.size, steps: res }));
  console.log("wrote " + file + (abortReason ? " (" + abortReason + ")" : ""));
  process.exit(0);
})();
