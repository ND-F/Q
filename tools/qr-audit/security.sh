#!/usr/bin/env bash
# QR audit, security part (passive: a few normal requests, no attack tools).
# Usage: bash security.sh <base-url> <out-folder>
# Checks: security headers, http -> https, TLS version + certificate, old TLS refused, files that should not be public, /api/feedback lock.
set -u
BASE="${1:-https://mia.nadimfoundation.org}"; BASE="${BASE%/}"
OUT="${2:-out}"; mkdir -p "$OUT"
HOST="$(echo "$BASE" | sed -E 's#^https?://##; s#/.*##')"
R="$OUT/security.md"
UA="NadimQrAudit/1.0"
: > "$R"
say() { echo "$*" >> "$R"; }

say "## Security headers"
say ""
say "| page | status | HSTS | CSP | nosniff | Referrer | Permissions | frame |"
say "|---|---|---|---|---|---|---|---|"
for p in "/" "/6" "/c?id=6" "/c" "/SSC" "/Preface" "/data/artworks.json" "/staff-ndf-mia-only-7k3q/"; do
  h="$(curl -sS -m 30 -A "$UA" -o /dev/null -D - "$BASE$p" 2>&1 | tr -d '\r')"
  st="$(echo "$h" | awk 'NR==1{print $2}')"
  has() { echo "$h" | grep -qi "^$1:" && echo "yes" || echo "**no**"; }
  csp="$(echo "$h" | grep -qi '^content-security-policy:' && echo yes || (echo "$h" | grep -qi '^content-security-policy-report-only:' && echo "report-only" || echo "**no**"))"
  fr="$(echo "$h" | grep -qiE '^x-frame-options:|^content-security-policy:.*frame-ancestors' && echo yes || echo "**no**")"
  say "| \`$p\` | $st | $(has strict-transport-security) | $csp | $(has x-content-type-options) | $(has referrer-policy) | $(has permissions-policy) | $fr |"
done
say ""
say "Full headers of \`/c?id=6\`:"
say '```'
curl -sS -m 30 -A "$UA" -o /dev/null -D - "$BASE/c?id=6" | tr -d '\r' >> "$R"
say '```'

say ""
say "## Redirect chain of a QR link (/6)"
say '```'
curl -sS -m 30 -A "$UA" -o /dev/null -L -w '%{num_redirects} redirects, final %{url_effective} status %{http_code}, total %{time_total}s\n' "$BASE/6" >> "$R" 2>&1
curl -sS -m 30 -A "$UA" -o /dev/null -D - "$BASE/6" | tr -d '\r' | grep -iE '^HTTP|^location|^cache-control|^cf-cache-status' >> "$R"
say '```'

say ""
say "## http:// goes to https://"
say '```'
curl -sS -m 30 -A "$UA" -o /dev/null -D - "http://$HOST/6" 2>&1 | tr -d '\r' | grep -iE '^HTTP|^location' >> "$R"
say '```'

say ""
say "## TLS and certificate"
say '```'
echo | openssl s_client -connect "$HOST:443" -servername "$HOST" 2>/dev/null | grep -E 'Protocol|Cipher|Verify return' | sort -u >> "$R"
echo | openssl s_client -connect "$HOST:443" -servername "$HOST" 2>/dev/null | openssl x509 -noout -subject -issuer -dates -ext subjectAltName 2>/dev/null >> "$R"
for v in tls1 tls1_1; do
  if echo | openssl s_client -connect "$HOST:443" -servername "$HOST" -"$v" -cipher 'DEFAULT:@SECLEVEL=0' >/dev/null 2>&1; then echo "$v: ACCEPTED (old, should be off)" >> "$R"; else echo "$v: refused (good)" >> "$R"; fi
done
say '```'

say ""
say "## Files that should not be public (200 = anyone can download it)"
say ""
say "| path | status |"
say "|---|---|"
for p in /.git/HEAD /.github/workflows/pdfs.yml /.claude/settings.json /tools/site-test/run.js /catalogue-import/mia-catalogue-rows.csv /catalogue-import/mia-catalogue-rows.xlsx /api/pdf.js /README.md /wrangler.jsonc /vercel.json /qr.html /analytics.html /sw.js /app.js /style.css /functions/api/feedback.js /_routes.json /_headers //tools/site-test/run.js /%2Egithub/workflows/pdfs.yml /images/..%2F.github/workflows/pdfs.yml /images/%2E%2E/.github/workflows/pdfs.yml; do
  st="$(curl -sS -m 30 --path-as-is -A "$UA" -o /dev/null -w '%{http_code}' "$BASE$p")"
  # 404.html answers unknown paths with 404; a 200 means the file itself was served
  say "| \`$p\` | $st |"
done

say ""
say "## Staff notes endpoint (/api/feedback) without the staff page"
say '```'
echo "GET:            $(curl -sS -m 30 -A "$UA" "$BASE/api/feedback")" >> "$R"
echo "POST no Origin: $(curl -sS -m 30 -A "$UA" -X POST -H 'Content-Type: application/json' --data '{"action":"list"}' -o /dev/null -w '%{http_code}' "$BASE/api/feedback") (403 or 401 = locked, 200 = anyone can read the notes)" >> "$R"
say '```'
cat "$R"
