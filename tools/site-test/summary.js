// Summarise results.json from run.js: what failed, where, how often.
// Usage: node summary.js <out-folder>
const fs = require("fs");
const path = require("path");
const OUT = process.argv[2] || "results/run";
const { base, results } = JSON.parse(fs.readFileSync(path.join(OUT, "results.json"), "utf8"));
const key = r => `${r.engine}/${r.size}/${r.lang}`;
const groups = {};
function add(kind, detail, r) {
  const k = kind + " | " + detail;
  (groups[k] = groups[k] || { kind, detail, where: new Set(), ids: new Set() });
  groups[k].where.add(key(r)); groups[k].ids.add(r.id);
}
for (const r of results) {
  r.errors.forEach(e => add("JS error", e, r));
  r.consoleErrors.forEach(e => add("console error", e, r));
  (r.broken || []).forEach(s => add("broken photo", s, r));
  if (r.notAsked) add("photo never asked for", "shown with no address after the page settled", r);
  if (r.sideScroll) add("sideways scroll", (r.wide || []).join(", ") || (r.sideScroll + "px"), r);
  r.notes.forEach(n => add("note", n.replace(/'[^']*'/g, "'..'"), r));
  if (r.hero && !r.hero.ok) add("hero photo not shown", r.hero.src, r);
  (r.failed || []).forEach(f => {
    let k = f;
    if (/_cover\.(webp|jpg|png)/.test(f)) k = "cover photo probe (file does not exist)";
    else if (/\/images\//.test(f) && /^(4\d\d |FAIL net::ERR_BLOCKED_BY_ORB|FAIL .*NS_BINDING_ABORTED|FAIL .*cancelled)/.test(f)) k = "photo probe (file does not exist)";
    else if (/artworks\.json/.test(f) && /^FAIL/.test(f)) k = "data from the Worker took over 4 s, page used its own copy";
    add("failed request", k, r);
  });
}
const rows = Object.values(groups).sort((a, b) => b.ids.size - a.ids.size);
const per = {};
for (const r of results) { const k = key(r); per[k] = per[k] || { n: 0, bad: 0, t: [], l: [] }; per[k].n++; if (r.errors.length || r.consoleErrors.length || (r.broken || []).length || r.notAsked || r.sideScroll) per[k].bad++; if (r.titleMs) per[k].t.push(r.titleMs); if (r.loadMs) per[k].l.push(r.loadMs); }
const med = a => { a = a.slice().sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : 0; };
console.log("base", base, "pages", results.length);
console.log("\nengine/size/lang        pages  with-problems  title(ms,median)  all-loaded(ms,median)");
for (const [k, v] of Object.entries(per).sort()) console.log(k.padEnd(24), String(v.n).padStart(5), String(v.bad).padStart(14), String(med(v.t)).padStart(17), String(med(v.l)).padStart(22));
console.log("\nISSUES (most pieces first)");
for (const g of rows) {
  const ids = [...g.ids]; const where = [...g.where];
  console.log(`- [${g.kind}] ${g.detail}\n    pieces(${ids.length}): ${ids.slice(0, 25).join(" ")}${ids.length > 25 ? " ..." : ""}\n    on(${where.length}): ${where.length > 6 ? where.slice(0, 6).join(" ") + " ..." : where.join(" ")}`);
}
