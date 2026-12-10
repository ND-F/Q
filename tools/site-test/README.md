# Site test

بيفتح كل قطعة على 3 محركات متصفحات، موبايل وكمبيوتر، عربي وإنجليزي، ويطلع المشاكل.
Opens every piece on 3 browser engines, phone and desktop, Arabic and English, and lists the problems.

| Engine | Covers |
|---|---|
| Chromium | Chrome, Edge, Opera, Samsung Internet, Android WebView (in-app and QR-scanner browsers) |
| WebKit | Safari, and every browser on iPhone/iPad (Apple forces WebKit on all of them) |
| Firefox | Firefox on Android and desktop |

التشغيل من GitHub: Actions > Site test > Run workflow. النتيجة في صفحة التشغيل، والصور في ملف `site-test-results`.
Run on GitHub: Actions > Site test > Run workflow. The summary is on the run page; screenshots are in the `site-test-results` artifact.

Checks: JS errors, failed requests, the right title, broken photos, sideways scrolling, hero photo shown, load time.
Plus `routes.js`: every old link kind (`/q6 /m6 /w6 /n6`, old page names, old comb codes, inventory numbers) must open the right piece.
