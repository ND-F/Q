// QR audit, quality part: Lighthouse (speed, accessibility, best practices, SEO) on a slow phone network,
// axe accessibility check (Arabic + English, phone + desktop), cost of the extra 404 hop, broken links.
// Usage: node quality.mjs <base-url> <out-folder> [--ids=6,12,80,SSC,DEP,Preface]
// Runs in the official Playwright image (Chromium inside). Writes <out>/quality.md and <out>/lighthouse/*.json
import fs from "node:fs";
import path from "node:path";
import { chromium, devices } from "playwright";
import { AxeBuilder } from "@axe-core/playwright";
import lighthouse from "lighthouse";
import desktopConfig from "lighthouse/core/config/desktop-config.js";
import * as chromeLauncher from "chrome-launcher";

const BASE = (process.argv[2] || "https://mia.nadimfoundation.org").replace(/\/$/, "");
const OUT = process.argv[3] || "out";
const arg = k => (process.argv.find(a => a.startsWith("--" + k + "=")) || "").split("=")[1];
const IDS = (arg("ids") || "6,12,50,80,gw,SSC,DEP,Preface").split(",");
const LH_IDS = (arg("lh") || "6,80,SSC,Preface").split(",");
const RUNS = parseInt(arg("runs") || "3", 10);
fs.mkdirSync(path.join(OUT, "lighthouse"), { recursive: true });
const md = [];
const say = s => { md.push(s); console.log(s); };
const median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : NaN; };
const UA_TAG = " NadimQrAudit/1.0";

// Lighthouse "slow 4G" = 150 ms round trip, 1.6 Mbps down, 750 kbps up (same numbers as its phone test)
const SLOW4G = { offline: false, latency: 150, downloadThroughput: 1.6e6 / 8, uploadThroughput: 750e3 / 8 };

async function waitTitle(page) {
  await page.waitForFunction(() => { const t = document.getElementById("title"); return t && t.textContent.trim().length > 0; }, null, { timeout: 45000 });
}

// ---------- 1) Lighthouse ----------
async function runLighthouse() {
  say("## Lighthouse (phone = slow 4G + slow CPU, desktop = fast)\n");
  say("| page | device | lang | speed | access. | best pr. | SEO | first paint | biggest paint (LCP) | layout shift | blocking |");
  say("|---|---|---|---|---|---|---|---|---|---|---|");
  const fails = {};
  for (const id of LH_IDS) for (const device of ["phone", "desktop"]) for (const lang of ["ar", "en"]) {
    // the page picks its language from the browser language when nothing is saved
    const chrome = await chromeLauncher.launch({ chromePath: chromium.executablePath(),
      chromeFlags: ["--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--lang=" + (lang === "ar" ? "ar" : "en-US")] });
    try {
      const flags = { port: chrome.port, output: "json", logLevel: "error", onlyCategories: ["performance", "accessibility", "best-practices", "seo"], locale: "en-US" };
      const url = BASE + "/" + id; // the real QR address, 404 hop included
      const r = await lighthouse(url, flags, device === "desktop" ? desktopConfig : undefined);
      const lhr = r.lhr;
      fs.writeFileSync(path.join(OUT, "lighthouse", `${id}-${device}-${lang}.json`), JSON.stringify(lhr));
      const c = k => lhr.categories[k] && lhr.categories[k].score != null ? Math.round(lhr.categories[k].score * 100) : "-";
      const a = k => (lhr.audits[k] && lhr.audits[k].displayValue) || "-";
      say(`| ${id} | ${device} | ${lang} | ${c("performance")} | ${c("accessibility")} | ${c("best-practices")} | ${c("seo")} | ${a("first-contentful-paint")} | ${a("largest-contentful-paint")} | ${a("cumulative-layout-shift")} | ${a("total-blocking-time")} |`);
      for (const [k, au] of Object.entries(lhr.audits)) {
        if (au.score !== null && au.score < 0.9 && au.scoreDisplayMode !== "informative" && au.scoreDisplayMode !== "notApplicable" && au.scoreDisplayMode !== "manual") {
          (fails[k] = fails[k] || { title: au.title, where: new Set() }).where.add(`${id}/${device}/${lang}`);
        }
      }
    } catch (e) { say(`| ${id} | ${device} | ${lang} | error: ${String(e.message).slice(0, 80)} |`); }
    finally { await chrome.kill(); }
  }
  say("\nLighthouse items under 90/100 (how many runs):\n");
  Object.entries(fails).sort((x, y) => y[1].where.size - x[1].where.size).slice(0, 30)
    .forEach(([k, v]) => say(`- ${v.title} (\`${k}\`): ${v.where.size} runs, e.g. ${[...v.where].slice(0, 3).join(", ")}`));
  say("");
}

// ---------- 2) axe ----------
async function runAxe(browser) {
  say("## Accessibility (axe, WCAG 2.1 A + AA)\n");
  const all = {};
  for (const id of IDS) for (const size of ["phone", "desktop"]) for (const lang of ["ar", "en"]) {
    const ctx = await browser.newContext(size === "phone" ? { ...devices["Pixel 7"] } : { viewport: { width: 1366, height: 900 } });
    await ctx.addInitScript(l => { try { localStorage.setItem("nadim_lang", l); } catch (e) {} }, lang);
    const page = await ctx.newPage();
    try {
      await page.goto(BASE + "/c?id=" + encodeURIComponent(id), { waitUntil: "domcontentloaded", timeout: 45000 });
      await waitTitle(page);
      await page.waitForTimeout(1500);
      const res = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
      for (const v of res.violations) {
        const e = all[v.id] = all[v.id] || { impact: v.impact, help: v.help, pages: new Set(), nodes: new Map() };
        e.pages.add(`${id}/${size}/${lang}`);
        v.nodes.slice(0, 3).forEach(n => e.nodes.set(n.target.join(" "), (n.failureSummary || "").split("\n")[1] || ""));
      }
    } catch (e) { say(`- ${id}/${size}/${lang}: could not test (${String(e.message).slice(0, 100)})`); }
    await ctx.close();
  }
  const order = { critical: 0, serious: 1, moderate: 2, minor: 3 };
  const list = Object.entries(all).sort((a, b) => (order[a[1].impact] ?? 9) - (order[b[1].impact] ?? 9));
  if (!list.length) say("No axe problems found.");
  for (const [k, v] of list) {
    say(`- **${v.impact}** ${v.help} (\`${k}\`): ${v.pages.size} of ${IDS.length * 4} page views`);
    [...v.nodes].slice(0, 3).forEach(([t, f]) => say(`  - \`${t.slice(0, 90)}\` ${f.trim().slice(0, 120)}`));
  }
  say("");
}

// ---------- 3) cost of the 404 hop ----------
async function runHop(browser) {
  say(`## Extra hop: QR link /<id> (404.html then /c) vs direct /c?id=<id>, slow 4G, empty cache, median of ${RUNS}\n`);
  say("| piece | via QR link: title shown | direct: title shown | difference | via QR: first photo | direct: first photo |");
  say("|---|---|---|---|---|---|");
  for (const id of IDS.filter(i => i !== "Preface").slice(0, 4)) {
    const m = { hop: [], direct: [], hopImg: [], directImg: [] };
    for (let r = 0; r < RUNS; r++) for (const kind of ["hop", "direct"]) {
      const ctx = await browser.newContext({ ...devices["Pixel 7"], userAgent: devices["Pixel 7"].userAgent + UA_TAG });
      const page = await ctx.newPage();
      const cdp = await ctx.newCDPSession(page);
      await cdp.send("Network.enable");
      await cdp.send("Network.emulateNetworkConditions", SLOW4G);
      const t0 = Date.now();
      try {
        await page.goto(BASE + (kind === "hop" ? "/" + id : "/c?id=" + encodeURIComponent(id)), { waitUntil: "commit", timeout: 60000 });
        await waitTitle(page);
        m[kind].push(Date.now() - t0);
        await page.waitForFunction(() => { const i = document.querySelector("#heroSection img, #pgImg, #articleBody img"); return !i || (i.complete && i.naturalWidth > 0); }, null, { timeout: 60000 });
        m[kind + "Img"].push(Date.now() - t0);
      } catch (e) { }
      await ctx.close();
    }
    const h = median(m.hop), d = median(m.direct);
    say(`| ${id} | ${h} ms | ${d} ms | ${Number.isFinite(h - d) ? (h - d > 0 ? "+" : "") + (h - d) + " ms" : "-"} | ${median(m.hopImg)} ms | ${median(m.directImg)} ms |`);
  }
  say("");
}

// ---------- 4) links on the pages ----------
async function runLinks(browser) {
  say("## Links and photos on the sample pages\n");
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const seen = new Map();
  for (const id of IDS) for (const lang of ["ar", "en"]) {
    const page = await ctx.newPage();
    await page.addInitScript(l => { try { localStorage.setItem("nadim_lang", l); } catch (e) {} }, lang);
    const bad = [];
    page.on("response", r => { if (r.status() >= 400 && !r.url().includes("google-analytics")) bad.push(r.status() + " " + r.url()); });
    try {
      await page.goto(BASE + "/c?id=" + encodeURIComponent(id), { waitUntil: "domcontentloaded", timeout: 45000 });
      await waitTitle(page);
      try { await page.waitForLoadState("networkidle", { timeout: 20000 }); } catch (e) {}
      const links = await page.$$eval("a[href]", as => as.map(a => a.href).filter(h => /^https?:/.test(h)));
      const yt = await page.$$eval(".yt-facade[data-embed], iframe[src]", els => els.map(e => e.getAttribute("data-embed") || e.src));
      [...links, ...yt].forEach(u => { if (!seen.has(u)) seen.set(u, `${id}/${lang}`); });
      bad.forEach(b => say(`- ${id}/${lang}: request failed ${b}`));
    } catch (e) { say(`- ${id}/${lang}: could not open (${String(e.message).slice(0, 80)})`); }
    await page.close();
  }
  for (const [u, where] of seen) {
    let st = "?";
    try { const r = await fetch(u, { method: "GET", redirect: "follow", headers: { "User-Agent": "Mozilla/5.0" + UA_TAG } }); st = r.status; }
    catch (e) { st = "error " + String(e.message).slice(0, 40); }
    if (!(st >= 200 && st < 400)) say(`- broken link on ${where}: ${st} ${u}`);
  }
  say(`Checked ${seen.size} different links (pages' own links + videos). Lines above = problems; none = all fine.\n`);
  await ctx.close();
}

const browser = await chromium.launch();
try {
  await runAxe(browser);
  await runHop(browser);
  await runLinks(browser);
} finally { await browser.close(); }
await runLighthouse();
fs.writeFileSync(path.join(OUT, "quality.md"), md.join("\n") + "\n");
