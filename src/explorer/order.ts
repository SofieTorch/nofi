// The order of the explorer's files, chosen in the Files settings (see tests/explorer-order.test.tsx).

import type { FileEntry, FileOrder } from "../api";

/** The orders to choose from, as the Files settings name them. */
export const ORDERS: { order: FileOrder; label: string }[] = [
  { order: "name", label: "Name, A to Z" },
  { order: "name-reversed", label: "Name, Z to A" },
  { order: "updated-newest", label: "Updated, newest first" },
  { order: "updated-oldest", label: "Updated, oldest first" },
  { order: "created-newest", label: "Created, newest first" },
  { order: "created-oldest", label: "Created, oldest first" },
];

/** The files (listed by name, folders first) in an order: folders stay on top, by name. */
export function inOrder(entries: FileEntry[], order: FileOrder): FileEntry[] {
  if (order === "name") return entries;
  const folders = entries
    .filter((entry) => entry.kind === "folder")
    .map((entry) => ({ ...entry, children: inOrder(entry.children, order) }));
  const files = entries.filter((entry) => entry.kind === "file");
  if (order === "name-reversed") return [...folders.reverse(), ...files.reverse()];
  const date = order.startsWith("created") ? "created" : "modified";
  const newest = order.endsWith("newest");
  // (Sorting keeps files with the same date by name; those without one go last.)
  files.sort((a, b) => {
    const [x, y] = [a[date], b[date]];
    if (x == null || y == null) return Number(x == null) - Number(y == null);
    return newest ? y - x : x - y;
  });
  return [...folders, ...files];
}
