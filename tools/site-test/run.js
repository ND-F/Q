// MIA QR site test: every piece on Chromium (Chrome/Edge/Opera/Samsung), Firefox, WebKit (Safari + every iPhone browser).
// Usage: node run.js <base-url> <out-folder> [--only=chromium,firefox,webkit] [--ids=6,12] [--sizes=phone,desktop] [--langs=ar,en]
// Checks: JS errors, failed requests, right title, broken photos, photos never asked for, sideways scroll, hero photo loaded, load time.
const { chromium, firefox, webkit, devices } = require("playwright");
const fs = require("fs");
const path = require("path");

const BASE = (process.argv[2] || "https://mia.nadimfoundation.org").replace(/\/$/, "");
const OUT = process.argv[3] || "results/run";
const arg = k => (process.argv.find(a => a.startsWith("--" + k + "=")) || "").split("=")[1];
const ENGINES = (arg("only") || "chromium,firefox,webkit").split(",");
const SIZES = (arg("sizes") || "phone,desktop").split(",");
const LANGS = (arg("langs") || "ar,en").split(",");
const PER_ENGINE = parseInt(arg("par") || "4", 10);
const SHOT_IDS = (arg("shots") || "6,3,12,50,4,DEP,SSC,Preface,gw,1").split(",");
fs.mkdirSync(path.join(OUT, "shots"), { recursive: true });

const DATA = JSON.parse(fs.readFileSync(arg("data") || "../Q/data/artworks.json", "utf8"));
const LIST = Array.isArray(DATA) ? DATA : Object.values(DATA);
const IDS = arg("ids") ? arg("ids").split(",") : LIST.map(a => String(a.id));
const byId = Object.fromEntries(LIST.map(a => [String(a.id), a]));
const strip = s => String(s || "").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();

function ctxOptions(engine, size) {
  if (size === "phone") {
    if (engine === "webkit") return { ...devices["iPhone 13"] };
    if (engine === "chromium") return { ...devices["Pixel 7"] };
    return { viewport: { width: 412, height: 915 }, deviceScaleFactor: 2.6, hasTouch: true,
      userAgent: "Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0" };
  }
  if (size === "tablet") {
    if (engine === "webkit") return { ...devices["iPad (gen 7)"] };
    if (engine === "chromium") return { ...devices["Galaxy Tab S4"] };
    return { viewport: { width: 800, height: 1280 }, hasTouch: true };
  }
  return { viewport: { width: 1366, height: 768 } };
}

const BLOCK = /google-analytics\.com|googletagmanager\.com|doubleclick\.net/;

async function testOne(browser, engine, size, lang, id) {
  const ctx = await browser.newContext({ ...ctxOptions(engine, size), locale: lang === "ar" ? "ar-EG" : "en-US" });
  await ctx.addInitScript(l => { try { localStorage.setItem("nadim_lang", l); localStorage.setItem("mia_staff", "1"); localStorage.setItem("nadim_theme", "light"); } catch (e) {} }, lang);
  await ctx.route(BLOCK, r => r.abort());
  const page = await ctx.newPage();
  const r = { engine, size, lang, id, errors: [], consoleErrors: [], failed: [], notes: [] };
  page.on("pageerror", e => r.errors.push(String(e.message || e).slice(0, 300)));
  page.on("console", m => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) r.consoleErrors.push(m.text().slice(0, 300)); });
  page.on("response", res => {
    const u = res.url();
    // since 2026-12-10 everything comes from the site itself: flag any other server except YouTube thumbnails and analytics
    try { const h = new URL(u).hostname; if (!u.startsWith(BASE) && !/(^|\.)(youtube\.com|ytimg\.com|google-analytics\.com|googletagmanager\.com)$/.test(h) && !r.notes.includes("outside server: " + h)) r.notes.push("outside server: " + h); } catch (e) {}
    if (res.status() >= 400 && !BLOCK.test(u)) {
      const isRouterHop = res.request().resourceType() === "document" && res.status() === 404;
      if (!isRouterHop) r.failed.push(res.status() + " " + u.replace(BASE, "").replace("https://ndf-mia.ebraheem-shaar.workers.dev", "[worker]"));
    }
  });
  page.on("requestfailed", req => { const u = req.url(); if (req.resourceType() === "document") return; if (!BLOCK.test(u)) r.failed.push("FAIL " + (req.failure() || {}).errorText + " " + u.slice(0, 160)); });
  const t0 = Date.now();
  try {
    await page.goto(BASE + "/" + id, { waitUntil: "domcontentloaded", timeout: 45000 });
    await page.waitForFunction(() => { const t = document.getElementById("title"); return t && t.textContent.trim().length > 0; }, null, { timeout: 30000 });
    r.titleMs = Date.now() - t0;
    try { await page.waitForLoadState("networkidle", { timeout: 30000 }); } catch (e) { r.notes.push("network not idle after 30s"); }
    // Playwright fires "networkidle" only once per page. On a slow engine (Firefox phone) it can fire while the page is still
    // reading artworks.json, before any photo is asked for. The page asks for the photos under the first one only after the
    // first one arrives (or 6 s), so they sit with no address for a while. Wait until every shown photo has an address and finished.
    try {
      await page.waitForFunction(() => {
        const vis = el => { const s = getComputedStyle(el); const b = el.getBoundingClientRect(); return s.display !== "none" && s.visibility !== "hidden" && b.width > 0 && b.height > 0 && el.offsetParent !== null; };
        return [...document.querySelectorAll("img")].every(i => !vis(i) || (i.getAttribute("src") && i.complete));
      }, null, { timeout: 30000, polling: 250 });
    } catch (e) { r.notes.push("photos still loading after 30s"); }
    r.loadMs = Date.now() - t0;
    await page.waitForTimeout(600);
    const info = await page.evaluate(() => {
      const vis = el => { const s = getComputedStyle(el); const b = el.getBoundingClientRect(); return s.display !== "none" && s.visibility !== "hidden" && b.width > 0 && b.height > 0 && el.offsetParent !== null; };
      const imgs = [...document.querySelectorAll("img")];
      // a photo with no address yet is not broken: the page just hasn't asked for it (see the wait above)
      const broken = imgs.filter(i => vis(i) && i.getAttribute("src") && i.complete && i.naturalWidth === 0).map(i => i.getAttribute("src"));
      const notAsked = imgs.filter(i => vis(i) && !i.getAttribute("src")).length;
      const pending = imgs.filter(i => vis(i) && !i.complete).map(i => i.getAttribute("src"));
      const de = document.documentElement;
      const wide = [...document.querySelectorAll("body *")].filter(el => { const b = el.getBoundingClientRect(); return b.width > 0 && (b.right > innerWidth + 2 || b.left < -2) && getComputedStyle(el).position !== "fixed"; })
        .filter(el => !el.closest(".pg-thumbs, .modal, #fullscreenModal, [style*='overflow']")).slice(0, 3)
        .map(el => el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + (el.className && typeof el.className === "string" ? "." + el.className.split(" ")[0] : "") + " " + Math.round(el.getBoundingClientRect().left) + ".." + Math.round(el.getBoundingClientRect().right));
      const hero = document.querySelector("#heroSection img");
      return {
        url: location.pathname + location.search,
        title: (document.getElementById("title") || {}).textContent || "",
        dir: getComputedStyle(document.body).direction,
        imgs: imgs.filter(vis).length, broken, pending, notAsked,
        sideScroll: de.scrollWidth > de.clientWidth + 2 ? (de.scrollWidth - de.clientWidth) : 0,
        wide,
        hero: hero && vis(hero) ? { ok: hero.complete && hero.naturalWidth > 0, src: hero.getAttribute("src") } : null,
        textLen: document.body.innerText.length,
        pdfBtn: !!document.getElementById("pdfBtn"),
      };
    });
    Object.assign(r, info);
    const a = byId[id];
    if (a) {
      const want = strip(lang === "ar" ? a.title_ar : a.title_en);
      if (want && strip(info.title) !== want) r.notes.push("title differs: '" + strip(info.title).slice(0, 60) + "' vs sheet '" + want.slice(0, 60) + "'");
      if (!/^(\/|\/c)/.test(info.url)) r.notes.push("unexpected url " + info.url);
      if (info.url.split("?")[0] !== "/" + id) r.notes.push("url is " + info.url + " (expected /" + id + ")");
    }
    if (info.dir !== (lang === "ar" ? "rtl" : "ltr")) r.notes.push("direction " + info.dir + " for " + lang);
    if (SHOT_IDS.includes(id)) {
      await page.screenshot({ path: path.join(OUT, "shots", `${engine}-${size}-${lang}-${id}.png`) });
      if (size === "phone" && lang === "ar") await page.screenshot({ path: path.join(OUT, "shots", `${engine}-${size}-${lang}-${id}-full.png`), fullPage: true });
    }
  } catch (e) {
    r.errors.push("TEST: " + String(e.message || e).split("\n")[0].slice(0, 300));
    try { await page.screenshot({ path: path.join(OUT, "shots", `FAIL-${engine}-${size}-${lang}-${id}.png`) }); } catch (_) {}
  }
  await ctx.close();
  return r;
}

(async () => {
  const launchers = { chromium, firefox, webkit };
  const all = [];
  const started = Date.now();
  await Promise.all(ENGINES.map(async engine => {
    const browser = await launchers[engine].launch();
    const jobs = [];
    for (const size of SIZES) for (const lang of LANGS) for (const id of IDS) jobs.push([size, lang, id]);
    let i = 0;
    await Promise.all(Array.from({ length: PER_ENGINE }, async () => {
      while (i < jobs.length) {
        const [size, lang, id] = jobs[i++];
        let r = await testOne(browser, engine, size, lang, id);
        if (r.errors.some(e => e.startsWith("TEST:"))) { r = await testOne(browser, engine, size, lang, id); r.retried = true; }
        all.push(r);
        const bad = r.errors.length + r.consoleErrors.length + (r.broken || []).length + (r.notAsked ? 1 : 0) + (r.sideScroll ? 1 : 0) + r.notes.length;
        process.stdout.write(bad ? "x" : ".");
      }
    }));
    await browser.close();
    process.stdout.write(`\n${engine} done\n`);
  }));
  fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify({ base: BASE, when: new Date().toISOString(), seconds: Math.round((Date.now() - started) / 1000), results: all }, null, 1));
  console.log("pages tested", all.length, "in", Math.round((Date.now() - started) / 1000), "s");
})();
