# Changelog

What changed in each version of Typei. Versions follow [Semantic Versioning](https://semver.org).

## [0.2.0] – 2026-11-30

### Added

- **Obsidian vaults open as they are.**
  - Wikilinks are read and followed: `[[Note]]`, `[[Note#Heading]]`, `[[Note#^block]]` and `[[Note|label]]`, found by name as Obsidian finds them.
  - Renaming or moving a note updates the wikilinks to it.
  - In a vault, new links are written as wikilinks, or as Markdown links when the vault has *Use [[Wikilinks]]* turned off.
  - Embeds show in place: `![[Note]]`, `![[Note#Heading]]` and `![Note](Note.md)` show the note's text, and `![[picture.png|300]]` shows the picture.
- **A new icon.** On macOS 26 it has Liquid Glass, with light, dark and tinted looks.

### Fixed

- ⌘⇧← and ⌘⇧→ select to the start or end of the line, instead of showing the format toolbar.
- Notes shown in embeds and other previews no longer show a blank line between paragraphs.

## [0.1.0] – 2026-11-29

The first release:

- Notes in Typst and Markdown, written in a live preview.
- A PDF reader with annotations, and Zotero's library and citations.
- Links between notes and their parts.
- Updates that install themselves.

[0.2.0]: https://github.com/SofieTorch/typei/releases/tag/v0.2.0
[0.1.0]: https://github.com/SofieTorch/typei/releases/tag/v0.1.0
