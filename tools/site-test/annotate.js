// GitHub Actions: put the test summary on the run page (step summary) and as notices (readable without login).
// Usage: node annotate.js <out-folder>
const fs = require("fs");
const path = require("path");
const OUT = process.argv[2] || "out";
const read = f => { try { return fs.readFileSync(path.join(OUT, f), "utf8"); } catch (e) { return ""; } };
const text = "SUMMARY\n" + read("summary.txt") + "\nROUTES\n" + read("routes.txt");
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, "```\n" + text + "\n```\n");
const esc = s => s.replace(/%/g, "%25").replace(/\r/g, "").replace(/\n/g, "%0A");
const chunks = text.match(/[\s\S]{1,3500}(\n|$)/g) || [];
chunks.slice(0, 10).forEach((c, i) => console.log(`::notice title=site-test ${i + 1}/${Math.min(chunks.length, 10)}::${esc(c)}`));
