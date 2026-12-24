// tools/photos/og.js
// صورة المعاينة (واتساب/فيسبوك) لكل قطعة: أول صورة للقطعة كاملة من غير قص، على خلفية الموقع، JPG بمقاس 1200x630.
//   og/<id>.jpg              لكل قطعة، ولكل مجموعة أمشاط (أول مشط فيها)
//   og/<CODE>/<رقم المشط>.jpg لكل مشط لوحده (/4927 أو /DEP?p=4927)
//   data/og.json             اللينكات الموجودة + بصمة كل صورة: الويبسايت بيقراها ويحط ?v=<البصمة>، فلو الصورة اتغيرت اللينك بيتغير
//
// أول صورة = نفس ترتيب الصفحة: 6 وبعدها 6b, 6c ... 6z, 6aa ... (القطعة 4 مالهاش صورة رئيسية، فبتاخد 4b).
// التشغيل: node tools/photos/og.js           (اللي ناقص أو اتغير بس)     --force  (كله من الأول)
// بيشتغل لوحده على GitHub بعد build.js (.github/workflows/photos.yml).

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const sharp = require("sharp");

const ROOT = path.resolve(__dirname, "..", "..");
const FORCE = process.argv.includes("--force");
const LIST = path.join(ROOT, "data", "og.json");
const W = 1200, H = 630, PAD = 24, BG = "#FBFAF7", QUALITY = 85;
const STYLE = "1"; // زوّده لو شكل الصورة نفسه اتغير، علشان كله يتعمل من جديد

const photos = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "files.json"), "utf8")).files;
const artworks = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "artworks.json"), "utf8"));

const LETTERS = ["", ..."bcdefghijklmnopqrstuvwxyz", ..."abcdefghijklmnopqrstuvwxyz".split("").map(c => "a" + c)];
const first = base => LETTERS.map(l => base + l + ".webp").find(f => photos[f]);

const want = {}; // "6" أو "DEP" أو "DEP/4927" -> الصورة الأصلية
for (const a of artworks) {
  const id = String(a.id || "").trim();
  if (!/^[0-9A-Za-z_-]+$/.test(id)) continue;
  if (a.pieces) {
    for (const p of a.pieces) {
      const src = first(p.img);
      if (!src) continue;
      if (!want[id]) want[id] = src;
      want[id + "/" + path.posix.basename(p.img)] = src;
    }
  } else {
    const src = first("images/" + id);
    if (src) want[id] = src;
  }
}

const file = key => path.join(ROOT, "og", key + ".jpg");
function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}

(async () => {
  const old = fs.existsSync(LIST) ? JSON.parse(fs.readFileSync(LIST, "utf8")).pieces || {} : {};
  const pieces = {};
  let made = 0;
  for (const [key, src] of Object.entries(want)) {
    const hash = crypto.createHash("sha1").update(STYLE + src + photos[src][2]).digest("hex").slice(0, 8);
    pieces[key] = hash;
    if (!FORCE && old[key] === hash && fs.existsSync(file(key))) continue;
    // الهوامش الشفافة حوالين القطعة بس هي اللي بتتشال (مفيش قص من القطعة نفسها)
    let img = fs.readFileSync(path.join(ROOT, src));
    if ((await sharp(img).metadata()).hasAlpha) {
      try { img = await sharp(img).trim({ background: { r: 0, g: 0, b: 0, alpha: 0 }, threshold: 5 }).png({ compressionLevel: 1 }).toBuffer(); } catch (e) { /* مفيش هوامش */ }
    }
    const piece = await sharp(img).resize({ width: W - 2 * PAD, height: H - 2 * PAD, fit: "inside" }).png().toBuffer();
    fs.mkdirSync(path.dirname(file(key)), { recursive: true });
    await sharp({ create: { width: W, height: H, channels: 3, background: BG } })
      .composite([{ input: piece, gravity: "centre" }])
      .jpeg({ quality: QUALITY, chromaSubsampling: "4:4:4" }).toFile(file(key));
    made++;
  }
  const keep = new Set(Object.keys(pieces).map(file));
  let removed = 0;
  for (const f of walk(path.join(ROOT, "og"))) if (!keep.has(f)) { fs.unlinkSync(f); removed++; }
  const body = JSON.stringify({ note: "made by tools/photos/og.js: og/<key>.jpg -> its version", pieces }, null, 0).replace(/,"/g, ',\n"') + "\n";
  if (!fs.existsSync(LIST) || fs.readFileSync(LIST, "utf8") !== body) fs.writeFileSync(LIST, body);
  const none = artworks.map(a => a.id).filter(id => !pieces[id]);
  console.log(`previews: ${Object.keys(pieces).length} listed, ${made} made, ${removed} old removed` + (none.length ? `; no photo: ${none.join(" ")}` : ""));
})().catch(e => { console.error(e); process.exit(1); });
