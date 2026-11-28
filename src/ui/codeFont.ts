// The font code is written in, in notes (Typst's code, code blocks, inline code, maths as written):
// JetBrains Mono, which comes with the app, or one chosen in the settings. Kept in a CSS variable,
// so everything written in it changes at once.

import "@fontsource-variable/jetbrains-mono";

const FALLBACK = "ui-monospace, SFMono-Regular, Menlo, monospace";

/** The code font, for styles (what the settings chose, or the fallback before they're read). */
export const CODE_FONT = `var(--code-font, ${FALLBACK})`;

/** The system's own code font (SF Mono on a Mac), as a choice in the settings. */
export const SYSTEM_CODE_FONT = "ui-monospace";

/** Writes code in this font; `null` is the app's own, JetBrains Mono. */
export function showCodeFont(font: string | null | undefined) {
  const family = !font
    ? '"JetBrains Mono Variable", "JetBrains Mono"'
    : font === SYSTEM_CODE_FONT
      ? SYSTEM_CODE_FONT
      : `"${font.replace(/["\\]/g, "")}"`;
  document.documentElement.style.setProperty("--code-font", `${family}, ${FALLBACK}`);
}
