// Merge the runners' results and write the report (run page summary + notice + report.md).
// بيجمع نتايج الأجهزة ويكتب التقرير: السرعة والأخطاء عند كل درجة، وأول درجة بطّأت أو وقعت.
// Usage: node report.js <folder with shard-*.json> [out.md]
const fs = require("fs");
const path = require("path");
const DIR = process.argv[2] || "out";
const OUTMD = process.argv[3] || path.join(DIR, "report.md");
const files = [];
(function walk(d) { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else if (/^shard-\d+\.json$/.test(f)) files.push(p); } })(DIR);
if (!files.length) { console.log("no shard-*.json in " + DIR); process.exit(0); }
const shards = files.map(f => JSON.parse(fs.readFileSync(f, "utf8"))).sort((a, b) => a.shard - b.shard);
const S0 = shards[0];

const add = (a, b) => { for (const k in b) a[k] = (a[k] || 0) + b[k]; return a; };
const steps = S0.steps.map((s, i) => {
  const m = { step: i, users: 0, kinds: {}, visits: { n: 0, total: {} } };
  for (const sh of shards) {
    const x = sh.steps[i]; if (!x) continue;
    m.users += x.users / shards.length; // every runner writes the whole-test number
    m.visits.n += x.visits.n; add(m.visits.total, x.visits.total);
    for (const [k, v] of Object.entries(x.kinds)) {
      const t = m.kinds[k] = m.kinds[k] || { n: 0, err: 0, blocked: 0, bytes: 0, codes: {}, total: {}, ttfb: {} };
      t.n += v.n; t.err += v.err; t.blocked += v.blocked; t.bytes += v.bytes; add(t.codes, v.codes); add(t.total, v.total); add(t.ttfb, v.ttfb);
    }
  }
  m.users = Math.round(m.users);
  m.seconds = i === S0.steps.length - 1 ? Math.max(S0.holdSeconds, S0.stepSeconds) : S0.stepSeconds;
  return m;
});
function pct(h, p) {
  const keys = Object.keys(h).map(Number).sort((a, b) => a - b);
  const n = keys.reduce((s, k) => s + h[k], 0); if (!n) return null;
  let c = 0; for (const k of keys) { c += h[k]; if (c >= n * p) return Math.round(Math.pow(1.02, k + 0.5)); }
}
const sec = ms => ms == null ? "-" : ms < 1000 ? ms + " ms" : (ms / 1000).toFixed(ms < 10000 ? 1 : 0) + " s";
const both = h => `${sec(pct(h, 0.5))} / ${sec(pct(h, 0.95))}`;
const KINDS = { page: "الصفحة page", data: "البيانات data", photo: "الصور photos", font: "الخط fonts", logo: "اللوجوهات logos" };
const all = s => Object.values(s.kinds).reduce((a, k) => ({ n: a.n + k.n, err: a.err + k.err, blocked: a.blocked + k.blocked, bytes: a.bytes + k.bytes }), { n: 0, err: 0, blocked: 0, bytes: 0 });

// verdict: first step that got slow / started failing, and what went first
const base = steps[0];
let slow = null, fail = null, used = steps.filter(s => all(s).n);
for (const s of used) {
  const a = all(s);
  if (!fail && a.n && a.err / a.n > 0.01) fail = { s, what: Object.entries(s.kinds).filter(([, k]) => k.n).sort((x, y) => y[1].err / y[1].n - x[1].err / x[1].n)[0][0] };
  if (!slow && s !== base) {
    const worse = Object.keys(KINDS).filter(k => {
      const b = base.kinds[k] && pct(base.kinds[k].total, 0.95), now = s.kinds[k] && pct(s.kinds[k].total, 0.95);
      return b && now && now > 2 * b && now - b > (k === "photo" ? 2000 : 800);
    });
    if (worse.length) slow = { s, what: worse };
  }
}
const lines = [];
const L = x => lines.push(x);
L(`## اختبار الضغط / Load test`);
L(``);
L(`${S0.base}، لحد ${S0.peak} زائر في نفس الوقت على ${shards.length} أجهزة، ${S0.phonePct}% موبايل، كل زائر بيقرا ${S0.think[0]}–${S0.think[1]} ثانية وبعدين يفتح قطعة تانية.`);
L(``);
const aborts = shards.filter(s => s.abort).map(s => `runner ${s.shard}: ${s.abort}`);
const lag = Math.max(...shards.map(s => s.lagMs || 0));
if (aborts.length) L(`**الاختبار اتوقف بدري / stopped early:** ${aborts.join("; ")}`), L(``);
if (lag > 15000) L(`ملحوظة: جهاز بدأ متأخر ${Math.round(lag / 1000)} ثانية، فأول الدرجات كان الحمل أقل شوية من المكتوب.`), L(``);
L(`| الزوار users | طلب/ث req/s | الصفحة page p50/p95 | البيانات data p50/p95 | الصور photos p50/p95 | الزيارة كلها full visit p50/p95 | أخطاء errors | حجب Cloudflare blocked | استلام Mbps |`);
L(`|---|---|---|---|---|---|---|---|---|`);
for (const s of used) {
  const a = all(s), k = n => s.kinds[n] ? both(s.kinds[n].total) : "-";
  L(`| ${s.users} | ${Math.round(a.n / s.seconds)} | ${k("page")} | ${k("data")} | ${k("photo")} | ${both(s.visits.total)} | ${(a.err * 100 / a.n).toFixed(2)}% | ${a.blocked} | ${Math.round(a.bytes * 8 / s.seconds / 1e6)} |`);
}
L(``);
L(`### الخلاصة / Verdict`);
L(slow ? `- أول بطء: عند ${slow.s.users} زائر (${slow.what.map(w => KINDS[w]).join("، ")}: الـ p95 بقى أكتر من الضعف عن أول درجة).` : `- مفيش درجة بطّأت بشكل واضح (الـ p95 ما وصلش لضعف أول درجة).`);
L(fail ? `- أول أخطاء فوق 1%: عند ${fail.s.users} زائر، وأكتر نوع وقع: ${KINDS[fail.what] || fail.what}.` : `- الأخطاء فضلت تحت 1% في كل الدرجات.`);
const blockedAll = used.reduce((x, s) => x + all(s).blocked, 0);
if (blockedAll) L(`- Cloudflare حجب أو طلب تحقق في ${blockedAll} طلب: ده حماية Cloudflare من الاختبار نفسه، مش الموقع واقع.`);
L(``);
L(`### الردود / Response codes`);
const codes = {};
for (const s of used) for (const [k, v] of Object.entries(s.kinds)) for (const [c, n] of Object.entries(v.codes)) codes[k + " " + c] = (codes[k + " " + c] || 0) + n;
L(Object.entries(codes).sort((a, b) => b[1] - a[1]).map(([c, n]) => `\`${c}\` ${n}`).join(" · "));
L(``);
L(`الأرقام: p50 = نص الطلبات أسرع من كده، p95 = 95% من الطلبات أسرع من كده (من أول ما الطلب يتبعت لحد آخر بايت). الزيارة كلها = من فتح اللينك لحد آخر صورة. "استلام Mbps" = كل الأجهزة مع بعض.`);
const md = lines.join("\n") + "\n";
fs.writeFileSync(OUTMD, md);
fs.writeFileSync(path.join(path.dirname(OUTMD), "report.json"), JSON.stringify({ base: S0.base, peak: S0.peak, aborts, steps }, null, 1));
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
const esc = s => s.replace(/%/g, "%25").replace(/\r/g, "").replace(/\n/g, "%0A");
const chunks = md.match(/[\s\S]{1,3500}(\n|$)/g) || [];
chunks.slice(0, 5).forEach((c, i) => console.log(`::notice title=load-test ${i + 1}/${Math.min(chunks.length, 5)}::${esc(c)}`));
console.log(md);
