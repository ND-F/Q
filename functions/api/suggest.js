// Cloudflare Pages Function: /api/suggest  (2026-12-19)
// زرار «اقترح تعديلًا» فى كل صفحات الكيو آر (نفس فورم الويبسايت). مفتوح للزوار (من غير STAFF_KEY).
// بيستخدم نفس Apps Script بتاع ملاحظات الاستاف (FEEDBACK_URL + FEEDBACK_KEY فى Cloudflare): كل اقتراح = صف فى تاب feedback
// (type = suggestion، field يبدأ بـ "Visitor suggestion"، reviewer = "Visitor: <الاسم>"، والإيميل والموبايل فى comment).
// الملفات (لحد 3، كل واحد لحد 4 ميجا) بتتبعت للسكريبت فى files؛ السكريبت بيحفظها فى Drive لو نسخته فيها fbSaveFiles_
// (feedback.gs بعد 2026-12-19). النسخة القديمة بتتجاهلها والكلام بيتسجل عادى.

const ORIGINS = /^https:\/\/((mia\.nadimfoundation\.org)|(([\w-]+\.)?ndf-mia-site\.pages\.dev))$|^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
const MAX_FILES = 3, MAX_FILE_B64 = Math.ceil(4 * 1024 * 1024 * 4 / 3) + 8, MAX_BODY = 17 * 1024 * 1024;
const FILE_TYPES = /^(image\/(jpeg|png|webp|gif|heic|heif)|application\/pdf)$/;

function json(o, status) {
  return new Response(JSON.stringify(o), { status: status || 200, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
}
const cut = (v, n) => String(v == null ? "" : v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").slice(0, n).trim();

// حد للطلبات: 5 اقتراحات فى 10 دقايق لكل IP (عدّاد فى ذاكرة الفانكشن)
const LIMIT = 5, WINDOW_MS = 10 * 60000;
const hits = new Map();
function tooMany(ip) {
  const now = Date.now();
  if (hits.size > 5000) for (const [k, v] of hits) if (now - v.t > WINDOW_MS) hits.delete(k);
  let h = hits.get(ip);
  if (!h || now - h.t > WINDOW_MS) { h = { t: now, n: 0 }; hits.set(ip, h); }
  h.n++;
  return h.n > LIMIT;
}

export async function onRequestPost({ request, env }) {
  if (!env.FEEDBACK_URL || !env.FEEDBACK_KEY) return json({ ok: false, error: "not configured" }, 503);
  const origin = request.headers.get("Origin") || "";
  if (!ORIGINS.test(origin)) return json({ ok: false, error: "origin" }, 403);
  if (Number(request.headers.get("Content-Length") || 0) > MAX_BODY) return json({ ok: false, error: "too large" }, 413);
  if (tooMany(request.headers.get("CF-Connecting-IP") || "?")) return json({ ok: false, error: "too many requests" }, 429);

  let b;
  try { b = await request.json(); } catch (e) { return json({ ok: false, error: "bad json" }, 400); }
  if (cut(b.website, 50)) return json({ ok: true }); // خانة مخفية: البوتات بس اللى بتملاها

  const page = cut(b.page, 40), name = cut(b.name, 120), email = cut(b.email, 160), phone = cut(b.phone, 40);
  const item = cut(b.item, 80), message = cut(b.message, 4000), piece = cut(b.piece, 60), url = cut(b.url, 300), lang = b.lang === "en" ? "en" : "ar";
  if (!page || !name || !item || !message) return json({ ok: false, error: "missing" }, 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ ok: false, error: "email" }, 400);

  const files = [];
  for (const f of (Array.isArray(b.files) ? b.files : []).slice(0, MAX_FILES)) {
    const data = String(f && f.data || ""), type = cut(f && f.type, 60);
    if (!data || data.length > MAX_FILE_B64 || !FILE_TYPES.test(type) || !/^[A-Za-z0-9+/=]+$/.test(data)) return json({ ok: false, error: "file" }, 400);
    files.push({ name: cut(f.name, 120) || "file", type: type, data: data });
  }

  const comment = [
    "From: " + name + " <" + email + ">" + (phone ? "  Mobile: " + phone : ""),
    "Item ID: " + item + (piece ? "  (piece on screen: " + piece + ")" : ""),
    "Page: " + url + "  Language: " + lang,
    "",
    message
  ].join("\n");
  const payload = {
    action: "add", key: env.FEEDBACK_KEY, id: page, field: "Visitor suggestion: " + item, type: "suggestion",
    current: "", proposed: "", comment: comment, reviewer: "Visitor: " + name.slice(0, 70),
    req_id: cut(b.req_id, 64), files: files, email: email, phone: phone, name: name
  };
  try {
    const r = await fetch(env.FEEDBACK_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload), redirect: "follow" });
    const txt = await r.text();
    let out;
    try { out = JSON.parse(txt); } catch (e) { return json({ ok: false, error: "script reply not JSON" }, 502); }
    return json({ ok: !!out.ok, ref: out.ref || "" }, out.ok ? 200 : 502);
  } catch (e) {
    return json({ ok: false, error: "script unreachable" }, 502);
  }
}

export function onRequest() {
  return json({ ok: false, error: "POST only" }, 405);
}
