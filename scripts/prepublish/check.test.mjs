// Tests for the pre-publish check: the matching rules on their own, then the
// real hooks driven by real git commands in a throwaway repository.
//
//   node --test scripts/prepublish/check.test.mjs

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { addedLines, compileRules, globToRegExp, lineHits, nameHits, normalize, termVariants } from "./check.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const DASH = "\u2014";

const CONFIG = {
  label: "test",
  terms: ["Acme Rockets", "Globex", { regex: "\\bR\\s?&\\s?D Labs\\b", flags: "i", label: "R&D Labs" }],
  hashedTerms: [{ words: 3, sha256: createHash("sha256").update("12345 secret lane").digest("hex"), label: "a hashed phrase" }],
  allow: ["-globex-system", "globex-touch-icon"],
  forbiddenChars: [
    { char: DASH, name: "an em dash", include: ["src/**"], exclude: ["src/lib/house-style.ts"], skipLine: "^\\s*(//|/\\*|\\*)" },
  ],
  patterns: [
    {
      name: "street address",
      regex: "\\b\\d{3,5} [A-Z][a-z]+ (Street|Avenue|Road|Drive|Lane|Court)\\b",
      include: ["*.html", "data/**"],
      allowText: ["100 Main Street"],
    },
  ],
  blockedBranches: ["draft/*"],
  checkIdentity: true,
  prePushCommands: [],
  skipPaths: ["package-lock.json"],
};

test("normalize and variants", () => {
  assert.equal(normalize("Acme-Air  Inc."), " acme air inc ");
  assert.deepEqual(termVariants("AcmeAir").sort(), ["acme air", "acmeair"]);
  assert.deepEqual(termVariants("Acme Rockets").sort(), ["acme rockets", "acmerockets"]);
});

test("names match in every spelling and only as whole words", () => {
  const rules = compileRules(CONFIG);
  for (const text of ["Acme Rockets", "acme-rockets", "ACME  ROCKETS", "AcmeRockets", "acmeRocketsClient", "acme_rockets.png", "the Globex deal"]) {
    assert.ok(nameHits(text, rules).length, `should match: ${text}`);
  }
  for (const text of ["acmerocketsclient", "globexit", "rockets by acme", "nothing here"]) {
    assert.equal(nameHits(text, rules).length, 0, `should not match: ${text}`);
  }
});

test("allow rules let a technical spelling through without letting the name through", () => {
  const rules = compileRules(CONFIG);
  assert.equal(nameHits("font-family: -globex-system, sans-serif", rules).length, 0);
  assert.equal(nameHits('<link rel="globex-touch-icon">', rules).length, 0);
  assert.ok(nameHits("font-family: -globex-system; /* for Globex */", rules).length);
});

test("regex names and hashed phrases", () => {
  const rules = compileRules(CONFIG);
  assert.deepEqual(nameHits("work with R&D Labs", rules), ["R&D Labs"]);
  assert.deepEqual(nameHits("work with R & D labs", rules), ["R&D Labs"]);
  assert.equal(nameHits("look at R and D", rules).length, 0);
  assert.deepEqual(nameHits("drop off at 12345 Secret Lane, thanks", rules), ["a hashed phrase"]);
  assert.equal(nameHits("drop off at 12346 Secret Lane", rules).length, 0);
});

test("globs", () => {
  assert.ok(globToRegExp("src/**").test("src/a/b.tsx"));
  assert.ok(globToRegExp("src/**/x.ts").test("src/x.ts"));
  assert.ok(globToRegExp("src/**/x.ts").test("src/a/b/x.ts"));
  assert.ok(!globToRegExp("src/**/x.ts").test("src/ax.ts"));
  assert.ok(!globToRegExp("*.html").test("a/b.html"));
  assert.ok(globToRegExp("draft/*").test("draft/voice"));
});

test("a bare glob matches in any folder, a leading slash pins it to the top", () => {
  const anywhere = compileRules({ forbiddenChars: [{ char: DASH, include: ["readme.md"] }] });
  const topOnly = compileRules({ forbiddenChars: [{ char: DASH, include: ["/readme.md"] }] });
  assert.equal(lineHits("docs/README.md", DASH, anywhere).length, 1);
  assert.equal(lineHits("readme.md", DASH, topOnly).length, 1);
  assert.equal(lineHits("docs/README.md", DASH, topOnly).length, 0);
});

test("banned characters respect include, exclude and comment lines", () => {
  const rules = compileRules(CONFIG);
  assert.equal(lineHits("src/app/page.tsx", `<p>One ${DASH} two</p>`, rules).length, 1);
  assert.equal(lineHits("src/app/page.tsx", `// Home ${DASH} the page`, rules).length, 0);
  assert.equal(lineHits("src/lib/house-style.ts", `.replace(/${DASH}/g, ", ")`, rules).length, 0);
  assert.equal(lineHits("docs/notes.md", `One ${DASH} two`, rules).length, 0);
});

test("patterns apply to chosen files and skip approved text", () => {
  const rules = compileRules(CONFIG);
  assert.equal(lineHits("events.html", "Meet at 28000 Maple Lane at noon", rules).length, 1);
  assert.equal(lineHits("data/events.json", '"where": "28000 Maple Lane"', rules).length, 1);
  assert.equal(lineHits("events.html", "Meet at 100 Main Street at noon", rules).length, 0);
  assert.equal(lineHits("scripts/x.mjs", "Meet at 28000 Maple Lane", rules).length, 0);
  assert.equal(lineHits("events.html", "The 2026 Holiday Lights tour", rules).length, 0);
});

test("added lines carry the right file and line number", () => {
  const diff = [
    "diff --git a/a.txt b/a.txt",
    "index 111..222 100644",
    "--- a/a.txt",
    "+++ b/a.txt",
    "@@ -2 +2,2 @@",
    "-old",
    "+new one",
    "+++ looks like a header but is content",
    "@@ -9,0 +11 @@",
    "+tail",
    "diff --git a/gone.txt b/gone.txt",
    "deleted file mode 100644",
    "--- a/gone.txt",
    "+++ /dev/null",
    "@@ -1 +0,0 @@",
    "-bye",
    "diff --git a/dir/new file.txt b/dir/new file.txt",
    "new file mode 100644",
    "--- /dev/null",
    "+++ b/dir/new file.txt\t",
    "@@ -0,0 +1 @@",
    "+hello",
    "\\ No newline at end of file",
  ].join("\n");
  assert.deepEqual(addedLines(diff), [
    { file: "a.txt", line: 2, text: "new one" },
    { file: "a.txt", line: 3, text: "++ looks like a header but is content" },
    { file: "a.txt", line: 11, text: "tail" },
    { file: "dir/new file.txt", line: 1, text: "hello" },
  ]);
});

// ---------- the real hooks, in a throwaway repository ----------

function sh(cwd, cmd, args, opts = {}) {
  return spawnSync(cmd, args, { cwd, encoding: "utf8", ...opts });
}

function makeRepo(config) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "prepublish-"));
  const repo = path.join(root, "repo");
  const remote = path.join(root, "remote.git");
  fs.mkdirSync(repo);
  const g = (...a) => execFileSync("git", a, { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  g("init", "-q", "-b", "main");
  g("config", "user.name", "Test Person");
  g("config", "user.email", "test@example.com");
  g("config", "commit.gpgsign", "false");
  execFileSync("git", ["init", "-q", "--bare", remote]);
  g("remote", "add", "origin", remote);
  execFileSync("node", [path.join(here, "install.mjs"), "--repo", repo], { stdio: "ignore" });
  fs.writeFileSync(path.join(repo, ".git", "prepublish", "config.json"), JSON.stringify(config));
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    fs.writeFileSync(path.join(repo, file), text);
  };
  const commit = (message, ...extra) => {
    sh(repo, "git", ["add", "-A"]);
    return sh(repo, "git", ["commit", "-q", "-m", message, ...extra]);
  };
  return { root, repo, g, write, commit };
}

test("hooks: commits", () => {
  const { root, repo, g, write, commit } = makeRepo(CONFIG);
  try {
    write("src/a.txt", "hello\n");
    assert.equal(commit("first").status, 0, "a clean commit goes through");

    write("src/b.txt", "our client AcmeRockets said\n");
    let r = commit("second");
    assert.notEqual(r.status, 0, "a private name in a file is blocked");
    assert.match(r.stderr, /BLOCKED/);
    assert.match(r.stderr, /src\/b\.txt:1/);
    fs.rmSync(path.join(repo, "src/b.txt"));

    write("src/c.txt", "fine\n");
    r = commit("notes from the acme-rockets call");
    assert.notEqual(r.status, 0, "a private name in the message is blocked");
    assert.match(r.stderr, /commit message/);
    assert.equal(commit("notes from the call").status, 0);

    write("src/d.txt", `one ${DASH} two\n`);
    assert.notEqual(commit("dash").status, 0, "an em dash in src is blocked");
    write("src/d.txt", "one, two\n");
    write("docs/d.txt", `one ${DASH} two\n`);
    assert.equal(commit("dash elsewhere").status, 0, "an em dash outside src is not");

    write("globex-notes.txt", "x\n");
    r = commit("file name");
    assert.notEqual(r.status, 0, "a private name in a file name is blocked");
    assert.match(r.stderr, /file name carries/);
    fs.rmSync(path.join(repo, "globex-notes.txt"));

    write("package-lock.json", '{"globex": 1}\n');
    assert.equal(commit("lockfile").status, 0, "skipped paths are not read");

    write("src/e.txt", "ok\n");
    r = commit("as someone else", "--author", "Globex Person <g@example.com>");
    assert.notEqual(r.status, 0, "a private name in the author line is blocked");
    assert.match(r.stderr, /commit author/);
    assert.equal(commit("as me").status, 0);

    g("worktree", "add", "-q", "-b", "side", path.join(root, "wt"));
    fs.writeFileSync(path.join(root, "wt", "f.txt"), "globex\n");
    sh(path.join(root, "wt"), "git", ["add", "-A"]);
    r = sh(path.join(root, "wt"), "git", ["commit", "-q", "-m", "from a worktree"]);
    assert.notEqual(r.status, 0, "a second worktree is checked too");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("hooks: pushes", () => {
  const { root, repo, g, write, commit } = makeRepo(CONFIG);
  try {
    write("src/a.txt", "hello\n");
    commit("first");
    let r = sh(repo, "git", ["push", "-q", "-u", "origin", "main"]);
    assert.equal(r.status, 0, `a clean push goes through: ${r.stderr}`);
    assert.match(r.stderr, /1 commit clean/);

    // A name that got past the commit hook, then was removed in a later commit.
    write("src/b.txt", "our client Globex said\n");
    assert.equal(commit("slipped", "--no-verify").status, 0);
    fs.rmSync(path.join(repo, "src/b.txt"));
    assert.equal(commit("removed it").status, 0);
    r = sh(repo, "git", ["push", "-q", "origin", "main"]);
    assert.notEqual(r.status, 0, "a name inside an earlier commit still blocks the push");
    assert.match(r.stderr, /src\/b\.txt:1/);
    g("reset", "-q", "--hard", "origin/main");

    g("checkout", "-q", "-b", "draft/voice");
    write("src/c.txt", "fine\n");
    commit("draft work");
    r = sh(repo, "git", ["push", "-q", "origin", "draft/voice"]);
    assert.notEqual(r.status, 0, "a blocked branch cannot be pushed");
    assert.match(r.stderr, /never to be pushed/);
    r = sh(repo, "git", ["push", "-q", "origin", "draft/voice:refs/heads/sneaky"]);
    assert.notEqual(r.status, 0, "nor under another name");

    g("checkout", "-q", "main");
    g("checkout", "-q", "-b", "feature");
    write("src/d.txt", "fine\n");
    commit("feature work");
    r = sh(repo, "git", ["push", "-q", "origin", "feature"]);
    assert.equal(r.status, 0, `a new clean branch goes through: ${r.stderr}`);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("hooks: a failing command blocks the push, a missing tool is skipped", () => {
  const { root, repo, write, commit } = makeRepo({
    ...CONFIG,
    prePushCommands: [
      { name: "not installed", command: "exit 1", requires: "no-such-folder" },
      { name: "always fails", command: "exit 3" },
    ],
  });
  try {
    write("src/a.txt", "hello\n");
    commit("first");
    const r = sh(repo, "git", ["push", "-q", "-u", "origin", "main"]);
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /skipped "not installed"/);
    assert.match(r.stderr, /"always fails" failed/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("hooks: a broken rules file blocks instead of passing", () => {
  const { root, repo, write, commit } = makeRepo(CONFIG);
  try {
    fs.writeFileSync(path.join(repo, ".git", "prepublish", "config.json"), "{ not json");
    write("src/a.txt", "hello\n");
    const r = commit("first");
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /not valid JSON/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
