// tools/photos/check.js
// حارس: الصفحة بتعتبر أي صورة مش في data/files.json مش موجودة (فمش بتعرضها).
// هنا بنتأكد إن كل صورة في الريبو ممكن الصفحة تعرضها (خانات الصور + الصور اللي جنب بعض + الغلاف + الأمشاط) موجودة في القايمة.
// لو فيه ناقص: بيطلع خطأ (exit 1) والـ Action بيفشل باسم الصورة.
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..", "..");
const F = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "files.json"), "utf8")).files;
const A = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "artworks.json"), "utf8"));
const tracked = new Set(require("child_process").execSync("git ls-files images", { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 26 }).split("\n"));
const miss = [];
const check = k => { if (tracked.has(k) && !F[k]) miss.push(k); };
for (const a of A) {
  if (a.pieces) { for (const p of a.pieces) for (const l of ["", "b", "c", "d", "e"]) check(p.img + l + ".webp"); continue; }
  for (const key of Object.keys(a).filter(k => /^image\d+$/.test(k))) {
    const i = +key.slice(5), base = String(a[key]).replace(/\.[^.]+$/, "");
    const c = [base + ".webp"];
    if (i === 1) c.push(base + "a.webp");
    else if (i <= 26) { const ch = String.fromCharCode(96 + i); c.push(base + ch + ".webp", base + ch + ch + ".webp", base + ch + ch + ch + ".webp"); }
    c.forEach(check);
  }
  ["webp", "jpg", "png"].forEach(x => check("images/" + a.id + "_cover." + x));
}
if (miss.length) { console.error("Photos in the repo that the page would NOT show (missing from data/files.json): " + miss.join(" ")); process.exit(1); }
console.log("files.json check: every showable photo is listed (" + Object.keys(F).length + " photos)");
