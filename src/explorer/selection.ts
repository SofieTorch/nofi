// What's selected in the explorer (see tests/explorer-selection.test.tsx): one row, as a click
// leaves it, or several (⌘-click, ⇧-click), to move or delete together.

import type { FileEntry } from "../api";

export type Selection = {
  /** Every row selected: files' and folders' paths. */
  paths: string[];
  /** The row clicked last, if it's still selected (null: the empty space, the top of the workspace). */
  lead: string | null;
  /** Where ⇧-click selects from. */
  anchor: string | null;
};

/** Just one row selected, or none. */
export const just = (path: string | null): Selection => ({ paths: path === null ? [] : [path], lead: path, anchor: path });

/** The rows as the tree shows them, top to bottom: what's in closed folders isn't. */
export function rowsShown(entries: FileEntry[], openFolders: ReadonlySet<string>): string[] {
  return entries.flatMap((entry) =>
    entry.kind === "folder" && openFolders.has(entry.path) ? [entry.path, ...rowsShown(entry.children, openFolders)] : [entry.path],
  );
}

/** ⌘-click: adds a row, or takes it out (then the one added last before it leads). */
export function toggled(selection: Selection, path: string): Selection {
  if (!selection.paths.includes(path)) return { paths: [...selection.paths, path], lead: path, anchor: path };
  const paths = selection.paths.filter((p) => p !== path);
  return { paths, lead: paths[paths.length - 1] ?? null, anchor: path };
}

/** ⇧-click: every row from the anchor to this one. */
export function rangeTo(selection: Selection, path: string, rows: string[]): Selection {
  const from = selection.anchor === null ? -1 : rows.indexOf(selection.anchor);
  const to = rows.indexOf(path);
  if (from < 0 || to < 0) return just(path);
  return { paths: rows.slice(Math.min(from, to), Math.max(from, to) + 1), lead: path, anchor: selection.anchor };
}

/** What to act on: not what's in a selected folder (it goes along with the folder). */
export const outermost = (paths: string[]) => paths.filter((path) => !paths.some((folder) => path.startsWith(`${folder}/`)));

/** The selection after files moved. */
export function followed(selection: Selection, after: (path: string) => string): Selection {
  const follow = (path: string | null) => (path === null ? null : after(path));
  return { paths: selection.paths.map(after), lead: follow(selection.lead), anchor: follow(selection.anchor) };
}

/** The selection once some rows are gone. */
export function without(selection: Selection, gone: (path: string) => boolean): Selection {
  const keep = (path: string | null) => (path !== null && gone(path) ? null : path);
  return { paths: selection.paths.filter((path) => !gone(path)), lead: keep(selection.lead), anchor: keep(selection.anchor) };
}
