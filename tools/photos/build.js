// tools/photos/build.js
// نسخ أخف من الصور للموبايل + صور صغيرة لشريط الأمشاط + قايمة بالصور الموجودة (data/files.json).
// الصور الأصلية في images/ مش بتتلمس خالص. الصفحة بتستخدم:
//   phone/<نفس المسار>.webp  على الموبايل (لحد 1200x2000، نفس الشكل على شاشة الموبايل؛ التكبير بيفتح الأصل)
//   thumb/combs/...webp       في شريط الأمشاط والصور الصغيرة تحت العارض (لحد 240x240)
//   data/files.json           اسم كل صورة موجودة + مقاسها + بصمتها: الصفحة ما تطلبش صور مش موجودة،
//                             وتحجز مكان الصورة قبل ما توصل (الكلام ما يتزقش لتحت)، والبصمة في اللينك (?v=) بتجدد الكاش لوحدها.
//
// التشغيل: node tools/photos/build.js            (بيعمل اللي ناقص أو اللي صورته الأصلية اتغيرت بس)
//          node tools/photos/build.js --force    (كله من الأول)
// بيشتغل لوحده على GitHub (.github/workflows/photos.yml) كل ما صورة تترفع في images/.

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const sharp = require("sharp");

const ROOT = path.resolve(__dirname, "..", "..");
const FORCE = process.argv.includes("--force");
const LIST = path.join(ROOT, "data", "files.json");
const PHONE = { width: 1200, height: 2000, quality: 80, alphaQuality: 85 };
const THUMB = { size: 240, quality: 75 }; // بيتعرض 74 و 56 بكسل: 240 تكفي لحد 3x
const KEEP_RATIO = 0.85; // نسخة الموبايل لازم تبقى أصغر من 85% من الأصل، غير كده الصفحة تستخدم الأصل

// صور القطع: images/<id>[حروف][_cover].webp|png|jpg، والـ id ممكن يكون فيه حروف كبيرة (Preface.webp).
// اللوجوهات والأيقونات والخلفيات مش بتدخل (فيها شرطة أو logo/icon/pattern). صور عارض q القديم (q6, q6b ...) مش بتتعرض خلاص.
// مهم: الصفحة بتعتبر أي صورة مش في القايمة مش موجودة، فلازم كل صور القطع تدخل هنا.
function wanted(rel) {
  if (/^images\/combs\/[A-Z]{2,4}\/[^/]+\.(webp|png|jpe?g)$/.test(rel)) return "comb";
  const m = rel.match(/^images\/([0-9A-Za-z]+(?:_cover)?)\.(webp|png|jpe?g)$/);
  if (!m || /^q\d/.test(m[1]) || /logo|icon|pattern/i.test(m[1])) return null;
  return "piece";
}
function walk(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}
const rel = p => path.relative(ROOT, p).split(path.sep).join("/");
const outName = (folder, r) => path.join(ROOT, folder, r.replace(/^images\//, "").replace(/\.[^.]+$/, ".webp"));

(async () => {
  const old = fs.existsSync(LIST) ? JSON.parse(fs.readFileSync(LIST, "utf8")).files || {} : {};
  // الصور اللي في الريبو بس (git): صورة محطوطة على الجهاز ومش مرفوعة ما تدخلش القايمة ولا تتنشر
  let tracked = null;
  try { tracked = new Set(require("child_process").execSync("git ls-files images", { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 26 }).split("\n").filter(Boolean)); } catch (e) {}
  const sources = walk(path.join(ROOT, "images"), []).map(rel).filter(wanted).filter(r => !tracked || tracked.has(r)).sort();
  const files = {};
  let made = 0, kept = 0;
  for (const r of sources) {
    const kind = wanted(r);
    const buf = fs.readFileSync(path.join(ROOT, r));
    const hash = crypto.createHash("sha1").update(buf).digest("hex").slice(0, 8);
    const phoneFile = outName("phone", r), thumbFile = outName("thumb", r);
    const prev = old[r];
    if (!FORCE && prev && prev[2] === hash && (!prev[3] || fs.existsSync(phoneFile)) && (!prev[4] || fs.existsSync(thumbFile))) {
      files[r] = prev; kept++; continue;
    }
    const meta = await sharp(buf).metadata();
    let p = 0, t = 0;
    const phone = await sharp(buf).resize({ width: PHONE.width, height: PHONE.height, fit: "inside", withoutEnlargement: true })
      .webp({ quality: PHONE.quality, alphaQuality: PHONE.alphaQuality, effort: 5 }).toBuffer();
    if (phone.length < buf.length * KEEP_RATIO) {
      fs.mkdirSync(path.dirname(phoneFile), { recursive: true });
      fs.writeFileSync(phoneFile, phone); p = 1;
    } else if (fs.existsSync(phoneFile)) fs.unlinkSync(phoneFile);
    if (kind === "comb") {
      const th = await sharp(buf).resize({ width: THUMB.size, height: THUMB.size, fit: "inside", withoutEnlargement: true })
        .webp({ quality: THUMB.quality, effort: 5 }).toBuffer();
      fs.mkdirSync(path.dirname(thumbFile), { recursive: true });
      fs.writeFileSync(thumbFile, th); t = 1;
    }
    files[r] = [meta.width, meta.height, hash, p, t];
    made++;
    if (made % 25 === 0) console.log("made", made);
  }
  // نسخ صورها الأصلية اتشالت: تتمسح
  let removed = 0;
  for (const folder of ["phone", "thumb"]) {
    const dir = path.join(ROOT, folder);
    if (!fs.existsSync(dir)) continue;
    const want = new Set(sources.map(r => outName(folder, r)));
    for (const f of walk(dir, [])) if (!want.has(f)) { fs.unlinkSync(f); removed++; }
  }
  const body = JSON.stringify({ note: "made by tools/photos/build.js: [width, height, hash, phone copy, thumb]", files }, null, 0)
    .replace(/,"images\//g, ',\n"images/');
  if (!fs.existsSync(LIST) || fs.readFileSync(LIST, "utf8") !== body + "\n") fs.writeFileSync(LIST, body + "\n");
  console.log(`photos: ${sources.length} listed, ${made} made, ${kept} unchanged, ${removed} old copies removed`);
})().catch(e => { console.error(e); process.exit(1); });
