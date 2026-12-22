#!/usr/bin/env node
// Installs the pre-publish check into a repository.
//
//   node scripts/prepublish/install.mjs                 this repository
//   node scripts/prepublish/install.mjs --repo <path>   another one
//
// It copies check.mjs into the repository's shared .git/hooks folder and writes
// three small hooks that run it (pre-commit, commit-msg, pre-push). The copy
// lives in .git on purpose: every worktree of the repository shares it, and it
// keeps working whichever branch is checked out. The rules file is created
// next to it, empty, if there is none yet. Running this again updates the copy
// and leaves the rules alone.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const MARK = "prepublish-check launcher";
const HOOKS = ["pre-commit", "commit-msg", "pre-push"];

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const at = args.indexOf("--repo");
const repo = path.resolve(at >= 0 && args[at + 1] ? args[at + 1] : process.cwd());

function git(a) {
  return execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function stop(message) {
  console.error(`\n${message}\n`);
  process.exit(1);
}

let common;
try {
  common = path.resolve(repo, git(["rev-parse", "--git-common-dir"]));
} catch {
  stop(`${repo} is not a git repository.`);
}

let hooksPath = "";
try {
  hooksPath = git(["config", "--get", "core.hooksPath"]);
} catch {
  // Not set, which is what this installer expects.
}
if (hooksPath) {
  stop(`This repository sets core.hooksPath (${hooksPath}), so git would not run hooks installed in .git/hooks. Nothing was changed.`);
}

const hooksDir = path.join(common, "hooks");
fs.mkdirSync(hooksDir, { recursive: true });

// Refuse to replace a hook this installer did not write.
for (const name of HOOKS) {
  const file = path.join(hooksDir, name);
  if (fs.existsSync(file) && !fs.readFileSync(file, "utf8").includes(MARK)) {
    stop(`${file} already exists and was not written by this installer. Nothing was changed.`);
  }
}

fs.copyFileSync(path.join(here, "check.mjs"), path.join(hooksDir, "prepublish-check.mjs"));

for (const name of HOOKS) {
  const script = [
    "#!/bin/sh",
    `# ${MARK}. Written by scripts/prepublish/install.mjs; run it again to update.`,
    'command -v node >/dev/null 2>&1 || { echo "pre-publish check: node is not on PATH, so nothing can be verified. Blocked." >&2; exit 1; }',
    `exec node "$(git rev-parse --git-common-dir)/hooks/prepublish-check.mjs" ${name} "$@"`,
    "",
  ].join("\n");
  fs.writeFileSync(path.join(hooksDir, name), script, { mode: 0o755 });
}

const configDir = path.join(common, "prepublish");
const configFile = path.join(configDir, "config.json");
let created = false;
if (!fs.existsSync(configFile)) {
  fs.mkdirSync(configDir, { recursive: true });
  const starter = {
    label: path.basename(repo),
    terms: [],
    hashedTerms: [],
    allow: [],
    forbiddenChars: [],
    patterns: [],
    blockedBranches: [],
    checkIdentity: false,
    prePushCommands: [],
    skipPaths: ["package-lock.json", "*.lock", "*.min.js", "*.map"],
  };
  fs.writeFileSync(configFile, `${JSON.stringify(starter, null, 2)}\n`);
  created = true;
}

console.log(`Pre-publish check installed in ${repo}`);
console.log(`  hooks:  ${HOOKS.join(", ")} (in ${hooksDir})`);
console.log(`  rules:  ${configFile}${created ? " (new and empty: add your names and rules)" : " (kept as it was)"}`);
