// Link test: every kind of link that may be printed or shared must still open the right piece.
// Usage: node routes.js <base-url>
const { chromium, devices } = require("playwright");
const BASE = (process.argv[2] || "https://mia.nadimfoundation.org").replace(/\/$/, "");
// [path, what it should open: id shown, or "Preface"]
const CASES = [
  ["/6", "6"], ["/12", "12"], ["/Preface", "Preface"], ["/", "Preface"], ["/zzz-not-a-piece", "Preface"],
  ["/DEP", "DEP"], ["/SSC", "SSC"], ["/71", "DEP"], ["/67", "SSC"], ["/76", "DAC"],
  ["/1066", "1"], ["/q4927", "comb"], ["/4927", "comb"],
  ["/q6", "6"], ["/Q6", "6"], ["/m6", "6"], ["/w6", "6"], ["/n6", "6"], ["/vq6", "?"],
  ["/qDEP", "DEP"], ["/q12?p=1", "12"],
  ["/c.html?id=6", "6"], ["/c?id=6", "6"],
  ["/scan-b.html?id=6", "6"], ["/scan.html?id=6", "6"], ["/wide.html?id=6", "6"], ["/n.html?id=6", "6"],
  ["/scan-b?id=6", "6"], ["/artwork.html?id=6", "6"],
  ["/ha", "Preface"], ["/aq", "Preface"], ["/gw", "gw"], ["/gn", "gn"], ["/0", "0"],
  ["/6?q=1", "6"],
];
(async () => {
  const b = await chromium.launch();
  const out = [];
  for (const [p, want] of CASES) {
    const ctx = await b.newContext({ ...devices["Pixel 7"], locale: "ar-EG" });
    await ctx.addInitScript(() => { try { localStorage.setItem("mia_staff", "1"); } catch (e) {} });
    await ctx.route(/google-analytics\.com|googletagmanager\.com/, r => r.abort());
    const page = await ctx.newPage();
    let row = { path: p, want };
    try {
      await page.goto(BASE + p, { waitUntil: "domcontentloaded", timeout: 30000 });
      await page.waitForFunction(() => { const t = document.getElementById("title"); return t && t.textContent.trim(); }, null, { timeout: 20000 });
      await page.waitForTimeout(800);
      row = { ...row, ...(await page.evaluate(() => ({
        file: (performance.getEntriesByType("navigation")[0] || {}).name.replace(location.origin, ""),
        url: location.pathname + location.search,
        title: document.getElementById("title").textContent.trim().slice(0, 50),
        comb: (document.body.innerText.match(/(القطعة|Piece) [^\n]{1,15}/) || [""])[0],
      }))) };
    } catch (e) { row.error = String(e.message).split("\n")[0].slice(0, 120); }
    out.push(row);
    console.log(JSON.stringify(row));
    await ctx.close();
  }
  await b.close();
})();
