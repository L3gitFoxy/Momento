const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const source = path.join(root, "docs", "CHANGELOG.md");
const outData = path.join(root, "src", "changelog-data.js");
const outNotes = path.join(root, "release-notes-current.md");

const lines = fs.readFileSync(source, "utf8").split(/\r?\n/);
const sections = [];
let current = null;

for (const raw of lines) {
    const heading = raw.match(/^# Momento v(\S+)/);
    if (heading) {
        current = { version: heading[1], raw: [raw], items: [] };
        sections.push(current);
        continue;
    }
    if (!current) continue;
    current.raw.push(raw);
    const bullet = raw.match(/^\s*[*-]\s+(.*)$/);
    if (bullet) {
        current.items.push(bullet[1].replace(/\*\*/g, "").trim());
    }
}

if (!sections.length) {
    console.error("No '# Momento vX.Y.Z' sections found in docs/CHANGELOG.md");
    process.exit(1);
}

const constName = (v) => "CHANGELOG_" + v.replace(/\./g, "_");
const body = sections.map((s) => {
    const items = s.items.map((i) => "    " + JSON.stringify(i)).join(",\n");
    return `const ${constName(s.version)} = [\n${items}\n];`;
}).join("\n\n");
const lists = sections.map((s) => `    [${JSON.stringify(s.version)}, ${constName(s.version)}]`).join(",\n");

fs.writeFileSync(outData,
`/* Generated from docs/CHANGELOG.md by scripts/sync-changelog.js. Edit that file instead. */
${body}

window.MOMENTO_CHANGELOG_LISTS = [
${lists}
];
`, "utf8");

const newest = sections[0];
const notes = [`# Momento v${newest.version}`, ""];
let inNotes = false;
for (const raw of newest.raw.slice(1)) {
    if (/^# Momento v/.test(raw)) break;
    notes.push(raw);
}
fs.writeFileSync(outNotes, notes.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n", "utf8");

console.log(`Wrote ${sections.length} changelog versions to src/changelog-data.js and release notes for v${newest.version}.`);
