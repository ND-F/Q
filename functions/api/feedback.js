// Cloudflare Pages Function: /api/feedback
// صفحة الاستاف بتبعت هنا ملاحظات المراجعة، والفانكشن بتوصّلها لـ Apps Script بتاع شيت QR (doPost في feedback.gs).
// رابط السكريبت والمفتاح متخزنين في Cloudflare (Settings > Variables and Secrets)، مش في الريبو لأنه public:
//   FEEDBACK_URL = رابط الـ Web app (.../exec)      FEEDBACK_KEY = نفس قيمة FEEDBACK_KEY في Script Properties
//   STAFF_KEY    = كلمة سر للاستاف (جديد 2026-12-11). أول مرة صفحة الاستاف بتسأل عليها وبتحفظها في المتصفح.
//                  من غيرها أي حد يعرف اللينك (موجود في الريبو العام) كان يقدر يقرا كل الملاحظات بأسماء المراجعين ويضيف ملاحظات.
//                  لو STAFF_KEY مش متسجّلة في Cloudflare، الفانكشن بتشتغل زي الأول (عشان الرفع ما يوقفش الاستاف قبل ما تضيفها).

const ORIGINS = /^https:\/\/((mia\.nadimfoundation\.org)|(([\w-]+\.)?ndf-mia-site\.pages\.dev))$|^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
const TYPES = ["correction", "suggestion", "comment"];

function json(o, status) {
  return new Response(JSON.stringify(o), { status: status || 200, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
}
const cut = (v, n) => String(v == null ? "" : v).slice(0, n);

// حد للطلبات (2026-12-13): 20 طلب في الدقيقة لكل IP. العدّاد في ذاكرة الفانكشن، فبيوقف سكريبت واحد بيضرب بسرعة
// (Origin ممكن يتزوّر من بره المتصفح)، بس مش هجوم من أجهزة كتير: ده محتاج قاعدة Rate limiting في Cloudflare.
const LIMIT = 20, WINDOW_MS = 60000;
const hits = new Map();
function tooMany(ip) {
  const now = Date.now();
  if (hits.size > 5000) for (const [k, v] of hits) if (now - v.t > WINDOW_MS) hits.delete(k);
  let h = hits.get(ip);
  if (!h || now - h.t > WINDOW_MS) { h = { t: now, n: 0 }; hits.set(ip, h); }
  h.n++;
  return h.n > LIMIT;
}

// مقارنة من غير ما الوقت يكشف الحروف الصح (constant time)
async function sameKey(a, b) {
  const enc = new TextEncoder();
  const [x, y] = await Promise.all([a, b].map(v => crypto.subtle.digest("SHA-256", enc.encode(String(v)))));
  const p = new Uint8Array(x), q = new Uint8Array(y);
  let d = 0;
  for (let i = 0; i < p.length; i++) d |= p[i] ^ q[i];
  return d === 0;
}

export async function onRequestPost({ request, env }) {
  if (!env.FEEDBACK_URL || !env.FEEDBACK_KEY) return json({ ok: false, error: "not configured" }, 503);
  // المتصفح دايمًا بيبعت Origin مع POST من fetch؛ طلب من غيره = سكريبت من بره
  if (tooMany(request.headers.get("CF-Connecting-IP") || "?")) {
    return new Response(JSON.stringify({ ok: false, error: "too many requests" }), { status: 429, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "Retry-After": "60" } });
  }
  const origin = request.headers.get("Origin") || "";
  if (!ORIGINS.test(origin)) return json({ ok: false, error: "origin" }, 403);
  if (env.STAFF_KEY && !(await sameKey(request.headers.get("X-Staff-Key") || "", env.STAFF_KEY))) return json({ ok: false, error: "staff key" }, 401);
  if (Number(request.headers.get("Content-Length") || 0) > 40000) return json({ ok: false, error: "too large" }, 413);

  let b;
  try { b = await request.json(); } catch (e) { return json({ ok: false, error: "bad json" }, 400); }

  let payload;
  if (b.action === "list") payload = { action: "list" };
  else if (b.action === "add") {
    payload = {
      action: "add", id: cut(b.id, 40), field: cut(b.field, 120), type: TYPES.includes(b.type) ? b.type : "comment",
      current: cut(b.current, 5000), proposed: cut(b.proposed, 5000), comment: cut(b.comment, 5000), reviewer: cut(b.reviewer, 80),
      req_id: cut(b.req_id, 64) // نفس الملاحظة لو اتبعتت تاني (إعادة محاولة) ما تتكتبش مرتين في الشيت
    };
    if (!payload.id || !payload.field) return json({ ok: false, error: "missing id/field" }, 400);
    if (!payload.proposed.trim() && !payload.comment.trim()) return json({ ok: false, error: "empty" }, 400);
  } else return json({ ok: false, error: "action" }, 400);
  payload.key = env.FEEDBACK_KEY;

  try {
    // Apps Script بيرد بـ 302 لصفحة النتيجة؛ fetch بيتبعها لوحده
    const r = await fetch(env.FEEDBACK_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload), redirect: "follow" });
    const txt = await r.text();
    let out;
    try { out = JSON.parse(txt); } catch (e) { return json({ ok: false, error: "script reply not JSON (check the Web app deploy: Execute as Me, Anyone)" }, 502); }
    return json(out, out.ok ? 200 : (out.error === "key" ? 401 : 400));
  } catch (e) {
    return json({ ok: false, error: "script unreachable" }, 502);
  }
}

export function onRequest() {
  return json({ ok: false, error: "POST only" }, 405);
}
