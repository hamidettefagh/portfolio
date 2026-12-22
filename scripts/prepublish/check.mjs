#!/usr/bin/env node
// Pre-publish check. Git runs this on every commit and every push (install.mjs
// wires it in), and it blocks text that must never reach a public repository:
//
//   - names on a private list, in changed lines, file names, commit messages
//     and, if asked, the commit's author line
//   - characters the house style bans in copy
//   - patterns such as street addresses, outside an approved list
//   - branches marked as never to be pushed
//
// It holds no names and no rules of its own. They live in a file inside the
// repository's .git folder (<git dir>/prepublish/config.json), which git cannot
// commit, so the list of what is private is never published either.
//
// Usage:
//   node check.mjs pre-commit
//   node check.mjs commit-msg <message file>
//   node check.mjs pre-push <remote> <url>      (refs on stdin, as git sends them)
//   node check.mjs scan-range <rev range>       (audit commits by hand)
//   node check.mjs scan-tree                    (audit every tracked file)
// Add --redact to hide the matched text in the report.

import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const VERSION = 1;

// ---------- matching ----------

// Lowercase, and turn every run of anything that is not a letter or digit into
// one space, so "AcmeAir", "acme-air" and "Acme  Air" read the same.
export function normalize(s) {
  return ` ${s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;
}

const splitCamel = (s) => s.replace(/([a-z0-9])([A-Z])/g, "$1 $2");

const sha256 = (s) => createHash("sha256").update(s).digest("hex");

// Every spelling of a name that should count: as written, with its spaces
// removed, and split where a capital follows a small letter.
export function termVariants(term) {
  const out = new Set();
  const base = normalize(term).trim();
  if (base) out.add(base);
  const joined = base.replace(/ /g, "");
  if (joined.length >= 3) out.add(joined);
  const split = normalize(splitCamel(term)).trim();
  if (split) out.add(split);
  return [...out];
}

export function globToRegExp(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*" && glob[i + 1] === "*") {
      i++;
      if (glob[i + 1] === "/") {
        i++;
        re += "(?:.*/)?";
      } else {
        re += ".*";
      }
    } else if (c === "*") {
      re += "[^/]*";
    } else if (c === "?") {
      re += "[^/]";
    } else {
      re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
    }
  }
  return new RegExp(`^${re}$`, "i");
}

// A glob with no slash matches that file name in any folder ("*.html"). One
// with a slash matches the path from the top, and a leading slash pins a bare
// name to the top folder ("/readme.md").
function compileGlobs(globs) {
  if (!globs || !globs.length) return null;
  return globs.map((g) => {
    const pinned = g.startsWith("/");
    const body = pinned ? g.slice(1) : g;
    return { re: globToRegExp(body), bare: !pinned && !body.includes("/") };
  });
}

function matchesGlobs(file, compiled) {
  const base = file.slice(file.lastIndexOf("/") + 1);
  return compiled.some((g) => g.re.test(file) || (g.bare && g.re.test(base)));
}

// include missing means every file; exclude always wins.
function selects(file, rule) {
  if (rule.include && !matchesGlobs(file, rule.include)) return false;
  if (rule.exclude && matchesGlobs(file, rule.exclude)) return false;
  return true;
}

export function compileRules(config) {
  const terms = [];
  const regexTerms = [];
  for (const t of config.terms ?? []) {
    if (typeof t === "string") {
      terms.push({ label: t, variants: termVariants(t).map((v) => ` ${v} `) });
    } else if (t && typeof t.regex === "string") {
      regexTerms.push({ label: t.label ?? t.regex, re: new RegExp(t.regex, t.flags ?? "") });
    }
  }
  // A phrase can be listed by its hash alone, for text that should not be
  // written down again even in a private file.
  const hashed = new Map();
  for (const h of config.hashedTerms ?? []) {
    if (!h || !h.sha256 || !h.words) continue;
    if (!hashed.has(h.words)) hashed.set(h.words, new Map());
    hashed.get(h.words).set(h.sha256.toLowerCase(), h.label ?? "a phrase on the private list");
  }
  return {
    terms,
    regexTerms,
    hashed,
    allow: (config.allow ?? []).map((s) => new RegExp(s, "gi")),
    skip: compileGlobs(config.skipPaths),
    forbiddenChars: (config.forbiddenChars ?? []).map((f) => ({
      char: f.char,
      name: f.name ?? `the character ${JSON.stringify(f.char)}`,
      include: compileGlobs(f.include),
      exclude: compileGlobs(f.exclude),
      skipLine: f.skipLine ? new RegExp(f.skipLine) : null,
    })),
    patterns: (config.patterns ?? []).map((p) => ({
      name: p.name ?? p.regex,
      re: new RegExp(p.regex, (p.flags ?? "").includes("g") ? p.flags : `${p.flags ?? ""}g`),
      include: compileGlobs(p.include),
      exclude: compileGlobs(p.exclude),
      allow: (p.allow ?? []).map((s) => new RegExp(s, "i")),
      allowText: new Set((p.allowText ?? []).map((s) => s.toLowerCase().replace(/\s+/g, " ").trim())),
    })),
    blockedBranches: compileGlobs(config.blockedBranches),
  };
}

// Names found in one piece of text. Text an allow rule matches is removed
// first, so a technical spelling ("-acme-system") can be let through without
// letting the name itself through.
export function nameHits(text, rules) {
  let t = text;
  for (const re of rules.allow) t = t.replace(re, " ");
  const hits = [];
  const plain = normalize(t);
  const camel = normalize(splitCamel(t));
  for (const term of rules.terms) {
    if (term.variants.some((v) => plain.includes(v) || camel.includes(v))) hits.push(term.label);
  }
  for (const r of rules.regexTerms) {
    r.re.lastIndex = 0;
    if (r.re.test(t)) hits.push(r.label);
  }
  if (rules.hashed.size) {
    const seen = new Set();
    for (const source of [plain, camel]) {
      const words = source.trim().split(" ");
      for (const [n, table] of rules.hashed) {
        for (let i = 0; i + n <= words.length; i++) {
          const label = table.get(sha256(words.slice(i, i + n).join(" ")));
          if (label && !seen.has(label)) {
            seen.add(label);
            hits.push(label);
          }
        }
      }
    }
  }
  return hits;
}

// Everything wrong with one added line of one file.
export function lineHits(file, text, rules) {
  const out = [];
  const names = nameHits(text, rules);
  if (names.length) out.push({ rule: `name on the private list (${names.join(", ")})` });
  for (const f of rules.forbiddenChars) {
    if (!text.includes(f.char) || !selects(file, f)) continue;
    if (f.skipLine && f.skipLine.test(text)) continue;
    out.push({ rule: `${f.name} is not allowed here` });
  }
  for (const p of rules.patterns) {
    if (!selects(file, p)) continue;
    p.re.lastIndex = 0;
    for (const m of text.matchAll(p.re)) {
      const found = m[0];
      if (p.allowText.has(found.toLowerCase().replace(/\s+/g, " ").trim())) continue;
      if (p.allow.some((re) => re.test(found))) continue;
      out.push({ rule: `${p.name} (${found.trim()})` });
    }
  }
  return out;
}

// ---------- reading diffs ----------

// The lines a unified diff adds, with the file and line number of each. Written
// for diffs made with -U0, and correct for diffs with context too.
export function addedLines(diffText) {
  const out = [];
  let file = null;
  let line = 0;
  let minus = 0;
  let plus = 0;
  for (const raw of diffText.split("\n")) {
    const l = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    if (minus > 0 || plus > 0) {
      if (l.startsWith("\\")) continue;
      if (l.startsWith("-") && minus > 0) {
        minus--;
        continue;
      }
      if (l.startsWith("+") && plus > 0) {
        if (file) out.push({ file, line, text: l.slice(1) });
        line++;
        plus--;
        continue;
      }
      if (l.startsWith(" ") && minus > 0 && plus > 0) {
        line++;
        minus--;
        plus--;
        continue;
      }
      minus = 0;
      plus = 0;
    }
    if (l.startsWith("+++ ")) {
      let p = l.slice(4).replace(/\t$/, "");
      if (p.startsWith('"') && p.endsWith('"')) p = p.slice(1, -1);
      file = p === "/dev/null" ? null : p.replace(/^b\//, "");
      continue;
    }
    const h = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(l);
    if (h) {
      minus = h[1] === undefined ? 1 : Number(h[1]);
      line = Number(h[2]);
      plus = h[3] === undefined ? 1 : Number(h[3]);
    }
  }
  return out;
}

// ---------- git ----------

function git(args, opts = {}) {
  return execFileSync("git", ["-c", "core.quotepath=off", ...args], {
    encoding: "utf8",
    maxBuffer: 1024 * 1024 * 512,
    stdio: ["ignore", "pipe", "pipe"],
    ...opts,
  });
}

function commonDir() {
  return path.resolve(git(["rev-parse", "--git-common-dir"]).trim());
}

const DIFF_FLAGS = ["-U0", "--no-color", "--no-ext-diff"];

function loadConfig() {
  const file = path.join(commonDir(), "prepublish", "config.json");
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    fail(`pre-publish check: the rules file is missing, so nothing can be verified.\nExpected at ${file}\nRe-run scripts/prepublish/install.mjs to create it.`);
  }
  try {
    return { config: JSON.parse(text), file };
  } catch (e) {
    fail(`pre-publish check: the rules file is not valid JSON, so nothing can be verified.\n${file}\n${e.message}`);
  }
}

function fail(message) {
  console.error(`\n${message}\n`);
  process.exit(1);
}

// ---------- checks ----------

class Findings {
  constructor() {
    this.list = [];
    this.seen = new Set();
  }
  add(where, rule, text) {
    const key = `${where}|${rule}|${text ?? ""}`;
    if (this.seen.has(key)) return;
    this.seen.add(key);
    this.list.push({ where, rule, text });
  }
}

function scanDiff(diffText, rules, findings, prefix = "") {
  for (const { file, line, text } of addedLines(diffText)) {
    if (rules.skip && matchesGlobs(file, rules.skip)) continue;
    for (const hit of lineHits(file, text, rules)) findings.add(`${prefix}${file}:${line}`, hit.rule, text);
  }
}

function scanPaths(paths, rules, findings, prefix = "") {
  for (const p of paths) {
    if (!p) continue;
    const names = nameHits(p, rules);
    if (names.length) findings.add(`${prefix}${p}`, `file name carries a name on the private list (${names.join(", ")})`);
  }
}

function scanMessage(message, rules, findings, where) {
  const body = message.split(/^# -+ >8 -+\s*$/m)[0];
  const lines = body.split("\n").filter((l) => !l.startsWith("#"));
  lines.forEach((text, i) => {
    const names = nameHits(text, rules);
    if (names.length) findings.add(`${where}, line ${i + 1}`, `name on the private list (${names.join(", ")})`, text);
  });
}

function scanIdentity(ident, rules, findings, where) {
  const names = nameHits(ident, rules);
  if (names.length) findings.add(where, `signed with a name on the private list (${names.join(", ")})`, ident);
}

function preCommit(config, rules, findings) {
  scanDiff(git(["diff", "--cached", ...DIFF_FLAGS]), rules, findings);
  scanPaths(git(["diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z"]).split("\0"), rules, findings);
  if (config.checkIdentity) {
    for (const who of ["GIT_AUTHOR_IDENT", "GIT_COMMITTER_IDENT"]) {
      let ident = "";
      try {
        ident = git(["var", who]).trim().replace(/\s+\d+\s+[+-]\d{4}$/, "");
      } catch {
        continue;
      }
      scanIdentity(ident, rules, findings, who === "GIT_AUTHOR_IDENT" ? "commit author" : "committer");
    }
  }
}

function scanCommit(sha, config, rules, findings) {
  const short = sha.slice(0, 7);
  const [parents, author, committer, message] = git(["show", "-s", "--format=%P%x00%an <%ae>%x00%cn <%ce>%x00%B", sha]).split("\0");
  scanMessage(message ?? "", rules, findings, `commit ${short} message`);
  if (config.checkIdentity) {
    scanIdentity(author, rules, findings, `commit ${short} author`);
    scanIdentity(committer, rules, findings, `commit ${short} committer`);
  }
  // A merge is covered by the commits it brings in, each scanned on its own,
  // and by the diff of the whole push.
  if (parents.trim().split(/\s+/).filter(Boolean).length > 1) return;
  scanDiff(git(["show", "--format=", ...DIFF_FLAGS, sha]), rules, findings, `commit ${short} `);
  scanPaths(git(["show", "--format=", "--name-only", "--diff-filter=ACMR", "-z", sha]).split("\0"), rules, findings, `commit ${short} `);
}

function revList(args) {
  return git(["rev-list", ...args]).split("\n").filter(Boolean);
}

async function readStdin() {
  if (process.stdin.isTTY) return "";
  let s = "";
  for await (const chunk of process.stdin) s += chunk;
  return s;
}

const ZERO = /^0+$/;

async function prePush(config, rules, findings) {
  const refs = (await readStdin()).split("\n").map((l) => l.trim()).filter(Boolean);
  let scanned = 0;
  for (const refLine of refs) {
    const [localRef, localSha, remoteRef, remoteSha] = refLine.split(/\s+/);
    if (!localSha || ZERO.test(localSha)) continue;
    if (rules.blockedBranches) {
      for (const ref of new Set([localRef, remoteRef])) {
        const short = (ref ?? "").replace(/^refs\/(heads|tags)\//, "");
        if (short && matchesGlobs(short, rules.blockedBranches)) {
          findings.add(`branch ${short}`, "this branch is marked never to be pushed");
        }
      }
    }
    let commits;
    const known = remoteSha && !ZERO.test(remoteSha) && objectExists(remoteSha);
    try {
      commits = known ? revList([`${remoteSha}..${localSha}`]) : revList([localSha, "--not", "--remotes"]);
    } catch {
      commits = revList([localSha, "--not", "--remotes"]);
    }
    for (const sha of commits) {
      scanCommit(sha, config, rules, findings);
      scanned++;
    }
    if (known) scanDiff(git(["diff", ...DIFF_FLAGS, remoteSha, localSha]), rules, findings);
  }
  return scanned;
}

function objectExists(sha) {
  try {
    git(["cat-file", "-e", `${sha}^{commit}`]);
    return true;
  } catch {
    return false;
  }
}

function runCommands(config) {
  for (const c of config.prePushCommands ?? []) {
    if (c.requires && !fs.existsSync(path.resolve(c.requires))) {
      console.error(`pre-publish check: skipped "${c.name}" (${c.requires} is not here)`);
      continue;
    }
    console.error(`pre-publish check: ${c.name}`);
    const r = spawnSync(c.command, { shell: true, stdio: "inherit" });
    if (r.status !== 0) {
      fail(`pre-publish check: BLOCKED\n\n  "${c.name}" failed (${c.command})\n\nNothing was pushed. Fix what it reported and push again.`);
    }
  }
}

function scanTree(rules, findings) {
  const files = git(["ls-files", "-z"]).split("\0").filter(Boolean);
  scanPaths(files, rules, findings);
  for (const file of files) {
    if (rules.skip && matchesGlobs(file, rules.skip)) continue;
    let buf;
    try {
      buf = fs.readFileSync(file);
    } catch {
      continue;
    }
    if (buf.subarray(0, 8000).includes(0)) continue;
    buf.toString("utf8").split("\n").forEach((text, i) => {
      for (const hit of lineHits(file, text.replace(/\r$/, ""), rules)) findings.add(`${file}:${i + 1}`, hit.rule, text);
    });
  }
}

// ---------- reporting ----------

function trim(text) {
  const t = text.trim();
  return t.length > 160 ? `${t.slice(0, 157)}...` : t;
}

function report(mode, config, findings, configFile, redact) {
  const label = config.label ? ` (${config.label})` : "";
  const lines = [`pre-publish check${label}: BLOCKED`, ""];
  for (const f of findings.list) {
    lines.push(`  ${f.where}`);
    lines.push(`      ${redact ? f.rule.replace(/\s*\(.*\)$/, "") : f.rule}`);
    if (f.text && !redact) lines.push(`      > ${trim(f.text)}`);
  }
  lines.push("");
  if (mode === "pre-push") {
    lines.push("Nothing was pushed.");
    if (findings.list.some((f) => f.where.startsWith("commit "))) {
      lines.push("A line inside an earlier commit stays in the history even if a later commit");
      lines.push("removes it, so rewrite that commit before pushing again.");
    }
  } else if (mode === "pre-commit" || mode === "commit-msg") {
    lines.push("Nothing was committed. Remove the text above and commit again.");
  }
  lines.push(`False alarm? Add an allow rule to ${configFile}`);
  lines.push("Do not skip this check with --no-verify.");
  console.error(`\n${lines.join("\n")}\n`);
}

// Says so when the copy git runs is older than the one in this working tree.
function noteIfStale() {
  try {
    const installed = fileURLToPath(import.meta.url);
    const tracked = path.resolve("scripts/prepublish/check.mjs");
    if (!fs.existsSync(tracked) || path.resolve(installed) === tracked) return;
    const text = (file) => fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
    if (text(installed) !== text(tracked)) {
      console.error("pre-publish check: the installed copy differs from scripts/prepublish/check.mjs. Run: npm run hooks:install");
    }
  } catch {
    // Never let this note get in the way of the check itself.
  }
}

async function main() {
  const argv = process.argv.slice(2);
  const redact = argv.includes("--redact");
  const [mode, ...rest] = argv.filter((a) => a !== "--redact");
  const { config, file: configFile } = loadConfig();
  const rules = compileRules(config);
  const findings = new Findings();
  const label = config.label ? ` (${config.label})` : "";
  let summary = "";

  if (mode === "pre-commit") {
    preCommit(config, rules, findings);
    summary = "clean";
  } else if (mode === "commit-msg") {
    scanMessage(fs.readFileSync(rest[0], "utf8"), rules, findings, "commit message");
  } else if (mode === "pre-push") {
    const scanned = await prePush(config, rules, findings);
    summary = `${scanned} ${scanned === 1 ? "commit" : "commits"} clean`;
  } else if (mode === "scan-range") {
    const commits = revList([rest[0]]);
    for (const sha of commits) scanCommit(sha, config, rules, findings);
    summary = `${commits.length} commits clean`;
  } else if (mode === "scan-tree") {
    scanTree(rules, findings);
    summary = "every tracked file clean";
  } else {
    fail("pre-publish check: unknown mode. Use pre-commit, commit-msg, pre-push, scan-range or scan-tree.");
  }

  if (findings.list.length) {
    report(mode, config, findings, configFile, redact);
    process.exit(1);
  }
  if (mode === "pre-push") runCommands(config);
  if (summary) console.error(`pre-publish check${label}: ${summary}`);
  if (mode === "pre-commit") noteIfStale();
}

const isMain = (() => {
  if (!process.argv[1]) return false;
  const a = path.resolve(process.argv[1]);
  const b = fileURLToPath(import.meta.url);
  return process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;
})();

if (isMain) {
  main().catch((e) => fail(`pre-publish check: could not run, so nothing was verified.\n${e.stack ?? e}`));
}
