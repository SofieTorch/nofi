// Obsidian's links (see tests/wikilinks.test.tsx; the same rules as src-tauri/src/wikilinks.rs):
// `[[Ideas]]`, `[[Ideas#Methods|shown text]]`, and embeds, `![[diagram.png]]`. A name means the file
// with that name anywhere in the workspace, not a path from the note's folder.

/** What's between a wikilink's brackets: the file's name (or path), its part, and the text shown. */
export type Wikilink = { target: string; part?: string; label?: string };

/** Reads what's between a wikilink's brackets. (In a table, the | is written \|.) */
export function parseWikilink(inner: string): Wikilink {
  const bar = inner.search(/\\?\|/);
  const address = bar < 0 ? inner : inner.slice(0, bar);
  const label = bar < 0 ? undefined : inner.slice(bar).replace(/^\\?\|/, "");
  const hash = address.indexOf("#");
  const target = (hash < 0 ? address : address.slice(0, hash)).trim();
  const part = hash < 0 ? undefined : address.slice(hash + 1);
  return { target, part: part || undefined, label };
}

/** A wikilink written in a note: where, whether it's an embed (`![[…]]`), and what's in it. */
export type WrittenWikilink = Wikilink & { from: number; to: number; embed: boolean; inner: string };

/** The wikilinks in a Markdown note's text (in code too: leaving those out is the caller's). */
export function wikilinksIn(text: string): WrittenWikilink[] {
  const found: WrittenWikilink[] = [];
  for (const match of text.matchAll(/(!?)\[\[([^[\]\n]+)\]\]/g)) {
    found.push({ ...parseWikilink(match[2]), from: match.index, to: match.index + match[0].length, embed: !!match[1], inner: match[2] });
  }
  return found;
}

const folderOf = (path: string) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");
const depth = (path: string) => path.split("/").length;

/** A path from a folder, with its `..`s; null if it goes above the workspace. */
function fromFolder(folder: string, target: string) {
  const parts = folder ? folder.split("/") : [];
  for (const part of target.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      if (!parts.length) return null;
      parts.pop();
    } else parts.push(part);
  }
  return parts.join("/");
}

/**
 * The file a wikilink's name means (`files`: every file in the workspace), if there's one. A file
 * with that exact name first, then a note (`.md`, then `.typ`); among files with the name, the one
 * at that path from the top, then the one in the note's folder, then the one with the shortest path.
 */
export function resolveWikilink(from: string, name: string, files: string[]): string | null {
  let target = name.trim().replace(/^\.\//, "");
  if (!target) return null;
  const here = folderOf(from);
  if (target.startsWith("../")) {
    const resolved = fromFolder(here, target);
    if (resolved === null) return null;
    target = resolved;
  }
  for (const candidate of [target, `${target}.md`, `${target}.typ`]) {
    const wanted = candidate.toLowerCase();
    const named = files.filter((path) => {
      const lower = path.toLowerCase();
      return lower === wanted || lower.endsWith(`/${wanted}`);
    });
    if (!named.length) continue;
    const inHere = (path: string) => path.toLowerCase() === (here ? `${here.toLowerCase()}/${wanted}` : wanted);
    const rank = (path: string) => [Number(path.toLowerCase() !== wanted), Number(!inHere(path)), depth(path), path.length];
    named.sort((a, b) => {
      const [x, y] = [rank(a), rank(b)];
      for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i];
      return a.localeCompare(b);
    });
    return named[0];
  }
  return null;
}

/** File types Typei knows (a dot in a note's name, like "v1.2", isn't one). */
const KNOWN = /\.(md|typ|canvas|pdf|ipynb|png|jpe?g|gif|webp|svg|bmp|avif)$/i;

/**
 * Where a wikilink goes: the file with its name, or a note not created yet (in the linking note's
 * folder, or at the path it names). Null for a part of the same note (`[[#Methods]]`).
 */
export function wikilinkPath(from: string, name: string, files: string[]): string | null {
  const found = resolveWikilink(from, name, files);
  if (found) return found;
  const target = name.trim().replace(/^\.\//, "");
  if (!target) return null;
  const file = KNOWN.test(target) ? target : `${target}.md`;
  if (target.startsWith("../")) return fromFolder(folderOf(from), file);
  if (target.includes("/")) return file;
  return [folderOf(from), file].filter(Boolean).join("/");
}

/**
 * How a wikilink names a file from a note: its name (without `.md`), or its path from the top of
 * the workspace when the name alone would mean another file.
 */
export function wikilinkName(from: string, path: string, files: string[]) {
  const shorten = (name: string) => name.replace(/\.md$/i, "");
  const name = shorten(path.split("/").pop()!);
  if (resolveWikilink(from, name, files) === path) return name;
  const full = shorten(path);
  return resolveWikilink(from, full, files) === path ? full : path;
}

/** A wikilink's code: `[[name#part|label]]`, maybe an embed. */
export function wikilinkCode(name: string, part?: string, label?: string, embed = false) {
  return `${embed ? "!" : ""}[[${name}${part ? `#${part}` : ""}${label !== undefined ? `|${label}` : ""}]]`;
}
