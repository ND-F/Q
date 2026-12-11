// sw.js القديم كان بيتسجّل من scan.html على GitHub Pages (/Q/) لحد مارس 2026، وبيحفظ الصور في الكاش.
// الموقع مابقاش بيستخدمه. النسخة دي بتمسح الكاش القديم وبتشيل نفسها من أي متصفح لسه متسجّلة فيه.
// لو اتمسح الملف بدل كده، المتصفحات اللي متسجّل فيها هتفضل شغالة بالنسخة القديمة.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.map(k => caches.delete(k)));
    await self.registration.unregister();
    const clients = await self.clients.matchAll({ type: "window" });
    clients.forEach(c => c.navigate(c.url));
  })());
});
