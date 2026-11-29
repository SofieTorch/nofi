//! Obsidian's links (see tests/wikilinks.rs), read in Markdown notes so a vault works as it is:
//! `[[Ideas]]`, `[[Ideas#Methods|shown text]]`, and embeds, `![[diagram.png]]`. A name means the
//! file with that name anywhere in the workspace, not a path from the note's folder.

use std::fs;
use std::path::Path;

#[derive(Debug, Clone, PartialEq)]
pub struct Wikilink {
    /// The name (or path) of the file, before any # or |; empty for a part of the same note.
    pub target: String,
    /// What follows the #, if anything.
    pub part: Option<String>,
    /// `![[…]]`: the file is shown in the note.
    pub embed: bool,
}

/// The wikilinks in a Markdown note's text, leaving out those in code.
pub fn wikilinks_in(text: &str) -> Vec<Wikilink> {
    let mut found = vec![];
    let mut fenced = false;
    for line in text.lines() {
        if line.trim_start().starts_with("```") {
            fenced = !fenced;
            continue;
        }
        if fenced {
            continue;
        }
        let line = without_inline_code(line);
        let mut rest = line.as_str();
        while let Some(at) = rest.find("[[") {
            let embed = rest[..at].ends_with('!');
            let after = &rest[at + 2..];
            let Some(end) = after.find("]]") else { break };
            let inner = &after[..end];
            if !inner.contains('[') {
                // (In a table, the | before the shown text is written \|.)
                let address = inner.split('|').next().unwrap_or("").trim_end_matches('\\');
                let (target, part) = match address.split_once('#') {
                    Some((target, part)) => (target, Some(part.to_string())),
                    None => (address, None),
                };
                found.push(Wikilink { target: target.trim().to_string(), part, embed });
                rest = &after[end + 2..];
            } else {
                rest = after;
            }
        }
    }
    found
}

/// A line with what's in `code` left out (an unclosed ` is just a character).
fn without_inline_code(line: &str) -> String {
    let mut kept = String::new();
    let mut rest = line;
    while let Some(open) = rest.find('`') {
        kept.push_str(&rest[..open]);
        match rest[open + 1..].find('`') {
            Some(close) => rest = &rest[open + 1 + close + 1..],
            None => {
                kept.push_str(&rest[open..]);
                rest = "";
            }
        }
    }
    kept.push_str(rest);
    kept
}

fn folder_of(path: &str) -> &str {
    path.rfind('/').map_or("", |at| &path[..at])
}

/// The file a wikilink's name means (`files`: every file's path in the workspace), if there's one.
/// A file with that exact name first, then a note (`.md`, then `.typ`); among files with the name,
/// the one at that path from the top, then the one in the note's folder, then the one with the
/// shortest path (as Obsidian does).
pub fn resolve_wikilink(from: &str, target: &str, files: &[String]) -> Option<String> {
    let target = target.trim().trim_start_matches("./");
    if target.is_empty() {
        return None;
    }
    let here = folder_of(from);
    let target = if target.starts_with("../") { relative(here, target)? } else { target.to_string() };
    for name in [target.clone(), format!("{target}.md"), format!("{target}.typ")] {
        let wanted = name.to_lowercase();
        let ending = format!("/{wanted}");
        let mut named: Vec<&String> = files
            .iter()
            .filter(|path| {
                let lower = path.to_lowercase();
                lower == wanted || lower.ends_with(&ending)
            })
            .collect();
        if named.is_empty() {
            continue;
        }
        let in_here = |path: &str| {
            let joined = if here.is_empty() { wanted.clone() } else { format!("{}/{wanted}", here.to_lowercase()) };
            path.to_lowercase() == joined
        };
        named.sort_by_key(|path| (path.to_lowercase() != wanted, !in_here(path), path.matches('/').count(), path.len(), path.to_string()));
        return Some(named[0].clone());
    }
    None
}

/// A path from a folder, with its `..`s.
fn relative(folder: &str, target: &str) -> Option<String> {
    let mut parts: Vec<&str> = folder.split('/').filter(|p| !p.is_empty()).collect();
    for part in target.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                parts.pop()?;
            }
            _ => parts.push(part),
        }
    }
    Some(parts.join("/"))
}

/// Where a wikilink goes: the file with its name, or a note not created yet (in the linking note's
/// folder, or at the path it names). None for a part of the same note.
pub fn wikilink_path(from: &str, target: &str, files: &[String]) -> Option<String> {
    if let Some(found) = resolve_wikilink(from, target, files) {
        return Some(found);
    }
    let target = target.trim().trim_start_matches("./");
    if target.is_empty() {
        return None;
    }
    let name = if has_extension(target) { target.to_string() } else { format!("{target}.md") };
    if target.contains('/') {
        if target.starts_with("../") {
            return relative(folder_of(from), &name);
        }
        return Some(name);
    }
    let here = folder_of(from);
    Some(if here.is_empty() { name } else { format!("{here}/{name}") })
}

/// Whether a name ends in a file type Typei knows (a dot in a note's name isn't one).
fn has_extension(name: &str) -> bool {
    let Some((_, extension)) = name.rsplit_once('.') else { return false };
    matches!(
        extension.to_lowercase().as_str(),
        "md" | "typ" | "canvas" | "pdf" | "ipynb" | "png" | "jpg" | "jpeg" | "gif" | "webp" | "svg" | "bmp" | "avif"
    )
}

/// Whether [[ writes wikilinks here: in an Obsidian vault (a `.obsidian` folder), unless the vault's
/// own setting (`useMarkdownLinks` in `.obsidian/app.json`) says Markdown links.
pub fn uses_wikilinks(workspace: &Path) -> bool {
    let settings = workspace.join(".obsidian");
    if !settings.is_dir() {
        return false;
    }
    let Ok(text) = fs::read_to_string(settings.join("app.json")) else { return true };
    let Ok(json) = serde_json::from_str::<serde_json::Value>(&text) else { return true };
    json["useMarkdownLinks"].as_bool() != Some(true)
}
