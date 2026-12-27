const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");

function functionBody(source, name) {
    const start = source.indexOf("function " + name + "(");
    assert.notEqual(start, -1, "missing function " + name);
    let depth = 0, begun = false;
    for (let i = start; i < source.length; i++) {
        if (source[i] === "{") { depth++; begun = true; }
        if (source[i] === "}") { depth--; if (begun && depth === 0) return source.slice(start, i + 1); }
    }
    throw new Error("unterminated " + name);
}

test("every synced field is in the defaults and in the apply function", () => {
    const script = read("src/script.js");
    const m = script.match(/const NEWER_WINS_KEYS = \[([\s\S]*?)\];/);
    assert.ok(m, "NEWER_WINS_KEYS not found");
    const fields = [...m[1].matchAll(/"([A-Za-z0-9_]+)"/g)].map((x) => x[1]);
    const defaults = functionBody(script, "getDefaultAppData");
    const apply = functionBody(script, "applyAppDataObject");
    const missing = fields.filter((f) => !defaults.includes(f) || !apply.includes(f));
    assert.deepEqual(missing, [], "fields missing from defaults or apply: " + missing.join(", "));
});

test("versions match in every file", () => {
    const pkg = JSON.parse(read("package.json")).version;
    const conf = JSON.parse(read("src-tauri/tauri.conf.json")).version;
    const cargo = read("src-tauri/Cargo.toml").match(/^version = "([^"]+)"/m)[1];
    const script = read("src/script.js");
    const cl = script.match(/const CHANGELOG_VERSION = "([^"]+)"/)[1];
    const fallback = script.match(/var FALLBACK = "([^"]+)"/)[1];
    assert.equal(conf, pkg);
    assert.equal(cargo, pkg);
    assert.equal(cl, pkg);
    assert.equal(fallback, pkg);
});

test("the in-app changelog has the current version", () => {
    const pkg = JSON.parse(read("package.json")).version;
    const data = read("src/changelog-data.js");
    assert.match(data, new RegExp('\\["' + pkg.replace(/\./g, "\\.") + '",'));
});

test("the release notes come from the latest changelog section", () => {
    const pkg = JSON.parse(read("package.json")).version;
    const notes = read("release-notes-current.md");
    assert.match(notes, new RegExp("^# Momento v" + pkg.replace(/\./g, "\\."), "m"));
});

test("the Supabase script is pinned and has an integrity hash", () => {
    const html = read("index.html");
    const tag = html.match(/<script[^>]*supabase-js[^>]*><\/script>/);
    assert.ok(tag, "Supabase script tag not found");
    assert.match(tag[0], /supabase-js@\d+\.\d+\.\d+\//, "Supabase script must use an exact version");
    assert.match(tag[0], /integrity="sha384-[A-Za-z0-9+/=]+"/, "Supabase script needs an integrity hash");
});

test("a local-to-online merge waits for confirmation", () => {
    const script = read("src/script.js");
    const apply = functionBody(script, "applyProfileData");
    assert.ok(!apply.includes("mergeAppData(pendingLocal"), "the merge must not be applied before the user confirms it");
    assert.ok(script.includes("function confirmMergeReview("), "merge review confirmation is missing");
});
