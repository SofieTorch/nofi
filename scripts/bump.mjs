// Gives the app a new version, everywhere it's written, then commits it and tags it:
//
//   npm run bump patch      0.1.2 → 0.1.3
//   npm run bump minor      0.1.2 → 0.2.0
//   npm run bump major      0.1.2 → 1.0.0
//   npm run bump 0.4.0      exactly that one
//
// Pushing the tag starts the release (.github/workflows/release.yml), which checks the tag matches
// the version in tauri.conf.json: the push command is printed at the end, to run when ready.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

/** Each file with the version, and how to change it there (only that line, the rest left as it is). */
const FILES = [
  { path: "package.json", change: (text, version) => replaceFirst(text, /("version": )"[^"]*"/, `$1"${version}"`) },
  {
    // At the top, and again for the app itself, under "packages" › "".
    path: "package-lock.json",
    change: (text, version) =>
      replaceFirst(replaceFirst(text, /^( {2}"version": )"[^"]*"/m, `$1"${version}"`), /(\n {4}"": \{\n(?: {6}.*\n)*? {6}"version": )"[^"]*"/, `$1"${version}"`),
  },
  { path: "src-tauri/tauri.conf.json", change: (text, version) => replaceFirst(text, /("version": )"[^"]*"/, `$1"${version}"`) },
  { path: "src-tauri/Cargo.toml", change: (text, version) => replaceFirst(text, /(\[package\]\n(?:.*\n)*?version = )"[^"]*"/, `$1"${version}"`) },
  { path: "src-tauri/Cargo.lock", change: (text, version) => replaceFirst(text, /(\nname = "typei"\nversion = )"[^"]*"/, `$1"${version}"`) },
];

/** What each file says the version is, to check the change landed where it should. */
const read = {
  "package.json": (text) => [JSON.parse(text).version],
  "package-lock.json": (text) => [JSON.parse(text).version, JSON.parse(text).packages[""].version],
  "src-tauri/tauri.conf.json": (text) => [JSON.parse(text).version],
  "src-tauri/Cargo.toml": (text) => [/\[package\]\n(?:.*\n)*?version = "([^"]*)"/.exec(text)?.[1]],
  "src-tauri/Cargo.lock": (text) => [/\nname = "typei"\nversion = "([^"]*)"/.exec(text)?.[1]],
};

const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;

function stop(message) {
  console.error(`\n${message}\n`);
  process.exit(1);
}

function replaceFirst(text, pattern, replacement) {
  if (!pattern.test(text)) throw new Error(`no version found (${pattern})`);
  return text.replace(pattern, replacement);
}

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();

/** Negative when version a comes before b. (A pre-release, 1.0.0-beta, comes before 1.0.0.) */
function compare(a, b) {
  const [, ...x] = SEMVER.exec(a);
  const [, ...y] = SEMVER.exec(b);
  for (let i = 0; i < 3; i++) if (Number(x[i]) !== Number(y[i])) return Number(x[i]) - Number(y[i]);
  if (x[3] === y[3]) return 0;
  if (x[3] === undefined) return 1;
  if (y[3] === undefined) return -1;
  return x[3] < y[3] ? -1 : 1;
}

const asked = process.argv[2];
if (!asked) stop("Which version? npm run bump patch | minor | major | 1.2.3");

// The version now: what the release checks the tag against.
const current = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8")).version;
if (!SEMVER.test(current)) stop(`The version in src-tauri/tauri.conf.json isn't one this understands: ${current}`);

let version;
if (["patch", "minor", "major"].includes(asked)) {
  const [, major, minor, patch] = SEMVER.exec(current).map(Number);
  version = { major: `${major + 1}.0.0`, minor: `${major}.${minor + 1}.0`, patch: `${major}.${minor}.${patch + 1}` }[asked];
} else {
  version = asked.replace(/^v/, "");
  if (!SEMVER.test(version)) stop(`“${asked}” isn't a version: write it as 1.2.3 (or patch, minor, major).`);
}
if (compare(version, current) <= 0) stop(`The version is ${current} already: the new one has to come after it (not ${version}).`);

const tag = `v${version}`;
if (git("status", "--porcelain")) stop("There are changes not committed yet: commit or put them aside first, so the version's commit has only the version.");
if (git("tag", "--list", tag)) {
  // (A release that went wrong keeps its tag: the next free one, counting up from it.)
  let next = version.replace(/-.*/, "");
  do next = next.replace(/\d+$/, (patch) => Number(patch) + 1);
  while (git("tag", "--list", `v${next}`));
  stop(`There's a tag ${tag} already: npm run bump ${next}?`);
}

// Every file changed and checked before any is written, so a file that can't be changed leaves them all as they were.
const changed = FILES.map(({ path, change }) => {
  const before = readFileSync(path, "utf8");
  let after;
  try {
    after = change(before, version);
  } catch (error) {
    stop(`Couldn't change the version in ${path}: ${error.message}`);
  }
  if (read[path](after).some((found) => found !== version)) stop(`Couldn't change the version in ${path}.`);
  return { path, after };
});
for (const { path, after } of changed) writeFileSync(path, after);

git("add", ...changed.map(({ path }) => path));
git("commit", "--quiet", "-m", `version ${version}`);
git("tag", tag);

const branch = git("branch", "--show-current");
console.log(`\nTypei is at ${version} now (from ${current}): committed and tagged ${tag}.`);
console.log(`To release it, push both:\n\n  git push origin ${branch} ${tag}\n`);
console.log(`(To undo it before pushing: git tag -d ${tag} && git reset --hard HEAD~1)\n`);
