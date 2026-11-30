// Link files, which keep a web address (see tests/link-files.test.tsx), and HTML files: both open
// in the browser.

export const isLinkFile = (path: string) => /\.(url|webloc)$/i.test(path);
export const isHtmlFile = (path: string) => /\.html?$/i.test(path);

/** Files the explorer opens in the browser. */
export const opensInBrowser = (path: string) => isLinkFile(path) || isHtmlFile(path);

/** The web address a text is, or null if it's something else. */
export function addressIn(text: string): string | null {
  const address = text.trim();
  return /^https?:\/\/[^\s/?#]+\S*$/i.test(address) && URL.canParse(address) ? address : null;
}

/** An address as typed: without `https://`, it gets it (`typst.app`). */
export const typedAddress = (text: string) =>
  addressIn(text) ?? (/^[^\s/:@?#]+\.[^\s/:@?#.]{2,}([/?#:]\S*)?$/.test(text.trim()) ? addressIn(`https://${text.trim()}`) : null);

/** A link's name, from its address: the last part of its path in words, or its website. */
export function linkName(address: string): string {
  const url = new URL(address);
  const site = url.hostname.replace(/^www\./, "");
  const last = url.pathname.split("/").filter(Boolean).pop() ?? "";
  let words = last;
  try {
    words = decodeURIComponent(last);
  } catch {
    // (As it's written.)
  }
  // (Without what a file's name can't have.)
  words = words
    .replace(/\.(html?|php|aspx?|pdf)$/i, "")
    .replace(/[-_\\/:*?"<>|\s]+/g, " ")
    .replace(/^[\s.]+/, "")
    .slice(0, 80)
    .trim();
  if (!words) return site;
  return /\p{L}/u.test(words) ? words : `${site} ${words}`;
}
