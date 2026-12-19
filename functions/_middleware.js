// Cloudflare Pages middleware: يقفل ملفات الريبو اللي مش جزء من الموقع (الأدوات، الكتالوج، الإعدادات، ورك فلوز GitHub)
// الموقع بينشر الريبو كله، فالملفات دي كانت بتظهر على mia.nadimfoundation.org. نفس القايمة اللي في .assetsignore.
// _routes.json بيخلّي صفحة c والصور والخطوط والداتا ما تعدّيش عليه، عشان ما تستهلكش طلبات Functions.
const BLOCKED_DIRS = [".git", ".github", ".claude", "tools", "catalogue-import", "node_modules", "functions", "api"];
const BLOCKED_FILES = ["wrangler.jsonc", "vercel.json", "readme.md", ".assetsignore", "_routes.json", "_headers", "app.js", "style.css"]; // app.js و style.css اتشالوا، بس Cloudflare كان لسه محتفظ بنسخ قديمة منهم
const ALLOWED = ["/api/feedback", "/api/suggest"]; // ملاحظات الستاف + «اقترح تعديلًا» للزوار (2026-12-19)

export async function onRequest({ request, next }) {
  let path = new URL(request.url).pathname;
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
  return next();
}
