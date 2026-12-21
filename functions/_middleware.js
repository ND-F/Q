// Cloudflare Pages middleware: يقفل ملفات الريبو اللي مش جزء من الموقع (الأدوات، الكتالوج، الإعدادات، ورك فلوز GitHub)
// الموقع بينشر الريبو كله، فالملفات دي كانت بتظهر على mia.nadimfoundation.org. نفس القايمة اللي في .assetsignore.
// _routes.json بيخلّي صفحة c والصور والخطوط والداتا ما تعدّيش عليه، عشان ما تستهلكش طلبات Functions.
const BLOCKED_DIRS = [".git", ".github", ".claude", "tools", "catalogue-import", "node_modules", "functions", "api"];
const BLOCKED_FILES = ["wrangler.jsonc", "vercel.json", "readme.md", ".assetsignore", "_routes.json", "_headers", "app.js", "style.css"]; // app.js و style.css اتشالوا، بس Cloudflare كان لسه محتفظ بنسخ قديمة منهم
const ALLOWED = ["/api/feedback", "/api/suggest"]; // ملاحظات الستاف + «اقترح تعديلًا» للزوار (2026-12-19)

// ===== النقل للويبسايت (2026-12-21) =====
// كل لينك صفحة على mia.nadimfoundation.org (الكيو آرات المطبوعة) بيتحوّل من Cloudflare نفسه، فى أول رد، من غير أى صفحة
// وسيطة، لنفس الصفحة على الويبسايت:  /6?q=1 -> https://nadimfoundation.org/events/mia/6?q=1
// (كان فيه قبل كده رحلتين: 404.html وبعدها /c. دلوقتى رحلة التحويل دى وبعدها الصفحة على طول.)
// الصور والداتا والخطوط والـ API وصفحة الاستاف وشاشة المتحف (?screen=1 والقطعة اللى بتفتح جوه الشاشة) بيفضلوا هنا.
// للرجوع فى دقيقة: MOVE_TO_SITE = false والموقع ده يرجع يعرض الصفحات بنفسه زى الأول.
// التحويل 302 (مؤقت) عن قصد: الموبايل ما يحفظهوش، فلو رجعنا فى أى وقت كل الكودات ترجع هنا على طول.
const MOVE_TO_SITE = false;
const SITE = "https://nadimfoundation.org";
const MOVE_HOSTS = ["mia.nadimfoundation.org"];
const STAY_FIRST = ["images", "phone", "thumb", "fonts", "data", "api", "staff-ndf-mia-only-7k3q", "catalogue2", "catalogue3"];
const OLD_GROUP = { "67": "SSC", "69": "DSC", "70": "DLC", "71": "DEP", "72": "DRK", "73": "DGO", "76": "DAC" };

function qs(params) { const t = params.toString(); return t ? "?" + t : ""; }

// نفس قواعد 404.html و index.html و c.html بالظبط، بس على Cloudflare بدل الموبايل
export function siteTarget(url, request) {
  const dest = request.headers.get("Sec-Fetch-Dest") || "";
  if (dest === "iframe" || dest === "frame") return null;            // شاشة المتحف بتفتح القطعة جوه إطار: تفضل هنا
  let segs = url.pathname.split("/").filter(Boolean);
  let params = new URLSearchParams(url.search);
  if (segs.length && STAY_FIRST.includes(segs[0].toLowerCase())) return null;
  const last = segs.length ? segs[segs.length - 1] : "";
  if (/\.[A-Za-z0-9]+$/.test(last) && !/\.html?$/i.test(last)) return null; // ملفات (sw.js, robots.txt, ...)

  // الصفحة الرئيسية: /?6 (لينكات قديمة) = /6، غير كده كتالوج المعرض
  if (!segs.length || (segs.length === 1 && /^index\.html?$/i.test(last))) {
    const raw = url.search.substring(1);
    if (raw && /^[A-Za-z0-9_-]+(\/[A-Za-z0-9_-]+)*$/.test(raw)) { segs = raw.split("/"); params = new URLSearchParams(); }
    else return SITE + "/catalogue/" + (raw.indexOf("=") > -1 ? "?" + raw : "");
  }
  // الكتالوج: شاشة المتحف (?screen=1) تفضل هنا، غير كده كتالوج الويبسايت
  if (segs[0].toLowerCase() === "catalogue") {
    if (params.get("screen") === "1") return null;
    return SITE + "/catalogue/" + qs(params);
  }
  let segment = segs[segs.length - 1];
  if (/\.html?$/i.test(segment) && !/^(c|scan-b|scan|wide|n|artwork)\.html?$/i.test(segment)) return null; // 404.html, qr.html ...
  // رقم جرد بشرطة مائلة: /8367/2 = 8367-2، ومع البادئة /w8367/2 = w8367-2
  if (segs.length > 1 && /^(v?[qmnw])?\d+(-\d+)?$/i.test(segs[0]) && segs.slice(1).every(p => /^\d+(-\d+)?$/.test(p))) segment = segs.join("-");

  let id;
  if (/^(c|scan-b|scan|wide|n|artwork)(\.html?)?$/i.test(segment)) {      // /c?id=6 والصفحات القديمة
    id = params.get("id") || "";
    params.delete("id");
    if (!id) { params.delete("p"); return SITE + "/catalogue/" + qs(params); }
  } else {
    try { segment = decodeURIComponent(segment); } catch (e) {}
    const up = segment.toUpperCase();
    if (OLD_GROUP[segment]) id = OLD_GROUP[segment];
    else if (/^V[QMN]/.test(up)) id = "V" + segment.substring(2);
    else if (/^[QMNW]/.test(up)) id = segment.substring(1);
    else id = segment;
  }
  if (/^[A-Za-z0-9_-]+$/.test(id)) return SITE + "/events/mia/" + id + qs(params);
  params.set("id", id);                                                // رقم جرد فيه مسافة أو نقطة: الصفحة بتلاقيه من ?id=
  return SITE + "/events/mia/c?" + params.toString();
}

export async function onRequest({ request, next }) {
  const url = new URL(request.url);
  let path = url.pathname;
  try { path = decodeURIComponent(path); } catch (e) {}
  path = path.replace(/\/{2,}/g, "/").toLowerCase();
  if (ALLOWED.includes(path.replace(/\/$/, ""))) return next();
  const first = path.split("/")[1] || "";
  if (BLOCKED_DIRS.includes(first) || BLOCKED_FILES.includes(first)) {
    return new Response("Not found", {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
    });
  }
  if (MOVE_TO_SITE && MOVE_HOSTS.includes(url.hostname) && (request.method === "GET" || request.method === "HEAD")) {
    const to = siteTarget(url, request);
    if (to) return new Response(null, { status: 302, headers: { "Location": to, "Cache-Control": "no-store" } });
  }
  return next();
}
