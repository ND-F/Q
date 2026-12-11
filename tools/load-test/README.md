# Load test

بيشوف الموقع هيستحمل كام زائر في نفس الوقت، وإيه أول حاجة بتبطّأ أو بتقع.
Checks how many visitors at the same time the site holds, and what slows down or fails first.

التشغيل من GitHub: Actions > Load test > Run workflow (الموقع، أقصى عدد زوار، دقايق الذروة). التشغيل يدوي بس.
Run on GitHub: Actions > Load test > Run workflow. Manual only: it sends real load to the site.

- 4 runners climb together: 5%, 12.5%, 25%, 50%, 75%, 100% of the peak, 2 minutes each, then the peak for `hold` minutes.
- One visitor = `/<id>` (404.html router) > `/c?id=<id>` > `data/artworks.json` + `data/files.json` + fonts + logos > first photo > the other photos, exactly the files c.html asks for (from `data/files.json`). 80% phones (`phone/` copies), 20% desktop (originals). Reads 20–60 s, then opens another piece.
- Each visitor has its own connections (max 6) and its own cache, following `_headers`.
- Stops by itself if more than 10% of requests fail over 30 s.
- No JavaScript runs: Google Analytics, the feedback function and the old-page functions are not touched.
- Report: median and p95 per step for page, data and photos, full-visit time, errors, Cloudflare blocks (`cf-mitigated`, 429), Mbps.

Local try (any local server that falls back to 404.html):

```
node tools/load-test/load.js http://127.0.0.1:8787 out --users=40 --step=10 --hold=0.5 --think=2-4
node tools/load-test/report.js out
```
