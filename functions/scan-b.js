// Cloudflare Pages Function: /scan-b (صفحة قديمة اتشالت 2026-12-10، الموقع بقى c.html بس)
// Cloudflare كان محتفظ بنسخة قديمة من الصفحة دي لمدة أسبوع (s-maxage=604800) ومفيش زرار مسح للدومين بتاعنا.
// الفانكشن بتشتغل قبل النسخة المحفوظة: بتحوّل الزائر لنفس القطعة على c.html، ومن غير ما الرد يتحفظ.
export function onRequest({ request }) {
  const u = new URL(request.url);
  return new Response(null, { status: 302, headers: { Location: "/c" + u.search, "Cache-Control": "no-store" } });
}
