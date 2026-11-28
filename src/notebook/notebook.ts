// A Jupyter notebook (.ipynb) as the app reads it: its cells and what its code gave, as saved
// (nothing is run). See tests/notebooks.test.tsx.

/** What a code cell gave, as the notebook kept it. */
export type Output =
  | { kind: "text"; text: string; error?: boolean }
  | { kind: "image"; src: string }
  | { kind: "html"; html: string }
  | { kind: "markdown"; text: string };

export type Cell =
  | { kind: "markdown"; source: string }
  | { kind: "code"; source: string; run: number | null; outputs: Output[] }
  | { kind: "raw"; source: string };

export type Notebook = { language: string; cells: Cell[] };

/** A notebook's text, kept as a list of lines or one string. */
const joined = (text: unknown) => (Array.isArray(text) ? text.join("") : typeof text === "string" ? text : "");

/** Text without a terminal's colour codes (as errors' tracebacks have them). */
export const withoutColours = (text: string) => text.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, "");

type Raw = Record<string, unknown>;

/** The way an output is shown: a picture, HTML, Markdown or text, the best the notebook kept. */
function outputOf(raw: Raw): Output | null {
  switch (raw.output_type) {
    case "stream":
      return { kind: "text", text: asPrinted(withoutColours(joined(raw.text))), ...(raw.name === "stderr" && { error: true }) };
    case "error":
      return { kind: "text", text: withoutColours(joined((raw.traceback as unknown[] | undefined)?.join("\n")) || `${raw.ename}: ${raw.evalue}`), error: true };
    case "execute_result":
    case "display_data": {
      const data = (raw.data ?? {}) as Raw;
      for (const type of ["image/png", "image/jpeg", "image/gif"]) {
        if (data[type]) return { kind: "image", src: `data:${type};base64,${joined(data[type]).replace(/\s+/g, "")}` };
      }
      if (data["image/svg+xml"]) return { kind: "image", src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(joined(data["image/svg+xml"]))}` };
      if (data["text/html"]) return { kind: "html", html: joined(data["text/html"]) };
      if (data["text/markdown"]) return { kind: "markdown", text: joined(data["text/markdown"]) };
      for (const type of ["text/latex", "text/plain"]) {
        if (data[type]) return { kind: "text", text: withoutColours(joined(data[type])) };
      }
      return null;
    }
    default:
      return null;
  }
}

/**
 * What was printed in a row (to the same place: the output, or errors) as one, as Jupyter shows it:
 * a progress bar is printed in many pieces, each redrawing the last.
 */
function mergedStreams(outputs: Raw[]): Raw[] {
  const merged: Raw[] = [];
  for (const output of outputs) {
    const last = merged[merged.length - 1];
    if (output.output_type === "stream" && last?.output_type === "stream" && last.name === output.name) {
      merged[merged.length - 1] = { ...last, text: joined(last.text) + joined(output.text) };
    } else merged.push(output);
  }
  return merged;
}

/**
 * Printed text as a terminal (and Jupyter) shows it: a carriage return starts its line again, and
 * a backspace takes back the character before it, as progress bars redraw themselves.
 */
function asPrinted(text: string) {
  if (!/[\r\b]/.test(text)) return text;
  const lines: string[] = [];
  let line = "";
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === "\n") {
      lines.push(line);
      line = "";
    } else if (char === "\r") {
      if (text[i + 1] !== "\n") line = "";
    } else if (char === "\b") line = line.slice(0, -1);
    else line += char;
  }
  lines.push(line);
  return lines.join("\n");
}

/** Reads a notebook's file; throws if it isn't one. */
export function readNotebook(text: string): Notebook {
  const raw = JSON.parse(text) as Raw;
  if (!Array.isArray(raw.cells)) throw new Error("It has no cells.");
  const metadata = (raw.metadata ?? {}) as { kernelspec?: { language?: string }; language_info?: { name?: string } };
  const language = metadata.language_info?.name ?? metadata.kernelspec?.language ?? "python";
  const cells = (raw.cells as Raw[]).map((cell): Cell => {
    const source = joined(cell.source);
    if (cell.cell_type === "markdown") return { kind: "markdown", source: withAttachments(source, cell.attachments as Raw | undefined) };
    if (cell.cell_type === "code") {
      const outputs = mergedStreams((cell.outputs as Raw[] | undefined) ?? []).map(outputOf).filter((o): o is Output => o !== null);
      return { kind: "code", source, run: typeof cell.execution_count === "number" ? cell.execution_count : null, outputs };
    }
    return { kind: "raw", source };
  });
  return { language, cells };
}

/** Pictures attached to a text cell (`attachment:name`), written in as data addresses. */
function withAttachments(source: string, attachments: Raw | undefined) {
  if (!attachments) return source;
  return source.replace(/attachment:([^)\s"']+)/g, (whole, name: string) => {
    const files = attachments[name] as Raw | undefined;
    const type = files && Object.keys(files)[0];
    return type ? `data:${type};base64,${joined(files[type]).replace(/\s+/g, "")}` : whole;
  });
}

/** A heading's anchor, as Jupyter writes it: its words, joined by "-" ("Load the data" is "Load-the-data"). */
export const anchorOf = (heading: string) => heading.trim().replace(/\s+/g, "-");

/** The headings in a notebook's text cells: what they say, and the cell they're in (from 1). */
export function headingsOf(notebook: Notebook) {
  const headings: { text: string; cell: number; level: number }[] = [];
  notebook.cells.forEach((cell, i) => {
    if (cell.kind !== "markdown") return;
    for (const line of cell.source.split("\n")) {
      const heading = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
      if (heading) headings.push({ text: plainHeading(heading[2]), cell: i + 1, level: heading[1].length });
    }
  });
  return headings;
}

/** A heading's words, without its Markdown (`**bold**`, `` `code` ``, links). */
export const plainHeading = (text: string) =>
  text
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`]/g, "")
    .trim();

/** The cell (from 1) a link's part goes to: `cell=3`, or a heading's anchor. Null if it isn't there. */
export function cellOfPart(notebook: Notebook, part: string): number | null {
  const cell = /^cell=(\d+)$/.exec(part);
  if (cell) {
    const number = Number(cell[1]);
    return number >= 1 && number <= notebook.cells.length ? number : null;
  }
  const wanted = safeDecode(part).toLowerCase();
  const heading = headingsOf(notebook).find((h) => anchorOf(h.text).toLowerCase() === wanted || h.text.toLowerCase() === wanted);
  return heading?.cell ?? null;
}

const safeDecode = (text: string) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

/** A cell's first line, short, to name it in a list. */
export const cellSummary = (cell: Cell) => {
  const first = cell.source.split("\n").find((line) => line.trim())?.trim() ?? "";
  return first.length > 60 ? `${first.slice(0, 59)}…` : first;
};

/**
 * A text cell's parts: its Markdown, and its HTML blocks (Jupyter shows HTML written in a cell, like
 * TensorFlow's button bars). An HTML block starts with a line starting with a tag and goes to a
 * blank line, as in CommonMark; HTML in a code block is code. Comments are left out.
 */
export function markdownParts(source: string): { kind: "markdown" | "html"; text: string }[] {
  const parts: { kind: "markdown" | "html"; text: string }[] = [];
  const add = (kind: "markdown" | "html", line: string) => {
    const last = parts[parts.length - 1];
    if (last?.kind === kind) last.text += `\n${line}`;
    else parts.push({ kind, text: line });
  };
  let fence: string | null = null;
  let html = false;
  for (const line of source.split("\n")) {
    if (html) {
      if (!line.trim()) html = false;
      else {
        add("html", line);
        continue;
      }
    }
    const fenced = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (fence) {
      if (fenced && fenced[1][0] === fence[0] && fenced[1].length >= fence.length) fence = null;
    } else if (fenced) {
      fence = fenced[1];
    } else if (/^ {0,3}<(\/?[a-zA-Z][\w-]*(\s|>|\/>|$)|!--)/.test(line)) {
      html = true;
      add("html", line);
      continue;
    }
    add("markdown", line);
  }
  return parts
    .map((part) => ({ ...part, text: part.kind === "html" ? part.text.replace(/<!--[\s\S]*?-->/g, "").trim() : part.text.trim() }))
    .filter((part) => part.text);
}

/** A piece of a cell, as it's shown: a heading (on its own, to collapse), Markdown, HTML, or the cell's code. */
export type Part = { kind: "heading"; level: number; text: string } | { kind: "markdown" | "html"; text: string } | { kind: "code" | "raw" };

/** A cell's pieces: a text cell's headings apart from its Markdown and HTML (headings in code blocks are code). */
export function cellParts(cell: Cell): Part[] {
  if (cell.kind !== "markdown") return [{ kind: cell.kind }];
  const parts: Part[] = [];
  for (const part of markdownParts(cell.source)) {
    if (part.kind === "html") {
      parts.push(part);
      continue;
    }
    let text: string[] = [];
    const flush = () => {
      const shown = joinedLines(text).join("\n").trim();
      if (shown) parts.push({ kind: "markdown", text: shown });
      text = [];
    };
    let fence: string | null = null;
    for (const line of part.text.split("\n")) {
      const fenced = /^ {0,3}(`{3,}|~{3,})/.exec(line);
      if (fence) {
        if (fenced && fenced[1][0] === fence[0] && fenced[1].length >= fence.length) fence = null;
      } else if (fenced) {
        fence = fenced[1];
      } else {
        const heading = /^ {0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
        if (heading) {
          flush();
          parts.push({ kind: "heading", level: heading[1].length, text: heading[2] });
          continue;
        }
      }
      text.push(line);
    }
    flush();
  }
  return parts;
}

/**
 * A paragraph's lines joined, as Jupyter shows them: in Markdown a line break is a space (so a
 * link written over two lines is still a link). Lists, quotes, tables, code, and lines ending in a
 * break (two spaces, or a backslash) keep their lines.
 */
function joinedLines(lines: string[]): string[] {
  const joined: string[] = [];
  /** Whether the last line can be continued by the next. */
  let open = false;
  let fence: string | null = null;
  for (const line of lines) {
    const fenced = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (fence || fenced) {
      if (!fence) fence = fenced![1];
      else if (fenced && fenced[1][0] === fence[0] && fenced[1].length >= fence.length) fence = null;
      joined.push(line);
      open = false;
      continue;
    }
    const block = /^\s*([-*+]\s|\d+[.)]\s|>|#|\|)|^ {0,3}([-*_=]\s*){3,}$|^ {0,3}(=+|-+)\s*$/.test(line);
    if (open && line.trim() && !block) {
      joined[joined.length - 1] = `${joined[joined.length - 1].trimEnd()} ${line.trim()}`;
    } else {
      joined.push(line);
    }
    const last = joined[joined.length - 1];
    open = !!last.trim() && !/( {2}|\\)$/.test(last) && !/^\s*(>|#|\|)/.test(last);
  }
  return joined;
}

/** A part's key: its cell (from 1) and where it is in it. */
export const partKey = (cell: number, part: number) => `${cell}:${part}`;

/**
 * What's hidden with some headings collapsed (by their parts' keys): what's under each, up to the
 * next heading as big (or bigger), in its cell and the cells after. For each collapsed heading
 * shown, how many whole cells it hides; and, for each hidden cell, the heading hiding it.
 */
export function collapsedView(parts: Part[][], collapsed: Set<string>) {
  const hidden = new Set<string>();
  const cellsHidden = new Map<string, number>();
  const hiddenBy = new Map<number, string>();
  /** For each hidden part, the heading hiding it. */
  const partHiddenBy = new Map<string, string>();
  let hiding: { level: number; key: string } | null = null;
  parts.forEach((cellParts, c) => {
    const cell = c + 1;
    let all = cellParts.length > 0;
    cellParts.forEach((part, p) => {
      const key = partKey(cell, p);
      if (part.kind === "heading" && hiding && part.level <= hiding.level) hiding = null;
      if (hiding) {
        hidden.add(key);
        partHiddenBy.set(key, hiding.key);
      }
      else {
        all = false;
        if (part.kind === "heading" && collapsed.has(key)) hiding = { level: part.level, key };
      }
    });
    if (all && hiding) {
      const by: string = (hiding as { key: string }).key;
      hiddenBy.set(cell, by);
      cellsHidden.set(by, (cellsHidden.get(by) ?? 0) + 1);
    }
  });
  return { hidden, cellsHidden, hiddenBy, partHiddenBy };
}

/** A part's text as it's shown, to find words in (a code cell's code, then what it printed). */
export function shownText(part: Part, cell: Cell): string {
  switch (part.kind) {
    case "heading":
      return plainHeading(part.text);
    case "markdown":
      return part.text
        .replace(/!\[([^\]]*)\]\([^)]*\)/g, "")
        .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/(\*\*|__|`)/g, "")
        .replace(/^ {0,3}(>\s?|[-*+]\s+|\d+[.)]\s+)/gm, "");
    case "html":
      return "";
    case "raw":
      return cell.source;
    case "code":
      return cell.kind === "code"
        ? [cell.source, ...cell.outputs.flatMap((o) => (o.kind === "text" || o.kind === "markdown" ? [o.text] : []))].join("\n")
        : "";
  }
}
