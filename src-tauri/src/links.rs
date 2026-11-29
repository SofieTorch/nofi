//! The links between the workspace's notes, for the graph view. A link is a plain link to a note's
//! file, written from the linking note's folder: `#link("Ideas.md")[…]` in Typst, `[…](Ideas.md)`
//! in Markdown (spaces written as %20). A note's `source` property (the file it's about, like a
//! PDF its notes are on) is a link too. A board (`.canvas`) links to the notes on it, and to those
//! its text cards link to.
//!
//! PDFs are in the graph like notes: a note links to a PDF in the workspace (a link to it, or its
//! `source` property naming it), and a PDF links to notes from words on its pages, its links kept
//! with its annotations (`{"type": "link", "to": "…"}`, the note's path from the PDF's folder);
//! a PDF links to other PDFs in the workspace the same way.

use crate::files::{list_files, EntryKind, FileEntry};
use serde::Serialize;
use std::collections::BTreeSet;
use std::fs;
use std::path::Path;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct NoteLink {
    /// The note the link is in, and the note it points to (which may not exist yet).
    pub from: String,
    pub to: String,
}

pub fn note_links(workspace: &Path) -> Vec<NoteLink> {
    let files = list_files(workspace).unwrap_or_default();
    let mut notes = vec![];
    collect_notes(&files, &mut notes);
    let mut pdfs = vec![];
    collect_pdfs(&files, &mut pdfs);
    let mut paths = vec![];
    collect_paths(&files, &mut paths);
    let mut found = BTreeSet::new();
    // (A notebook's links are in its text cells, written as Markdown's.)
    for notebook in pdfs.iter().filter(|path| is_notebook(path)) {
        let Ok(text) = fs::read_to_string(workspace.join(notebook)) else { continue };
        for address in links_in(&notebook_text(&text), true) {
            let target = resolve(notebook, &address, true).or_else(|| resolve_file(notebook, &address, true).filter(|file| pdfs.contains(file)));
            if let Some(target) = target.filter(|target| target != notebook) {
                found.insert((notebook.clone(), target));
            }
        }
    }
    for pdf in pdfs.iter().filter(|path| is_pdf(path)) {
        for target in pdf_links(workspace, pdf, &pdfs) {
            if &target != pdf {
                found.insert((pdf.clone(), target));
            }
        }
    }
    for note in notes {
        let Ok(text) = fs::read_to_string(workspace.join(&note)) else { continue };
        if note.ends_with(".canvas") {
            for target in board_links(&note, &text) {
                found.insert((note.clone(), target));
            }
            continue;
        }
        let markdown = note.ends_with(".md");
        for address in links_in(&text, markdown) {
            // (To a note, or to a PDF or notebook that's in the workspace.)
            let target = resolve(&note, &address, markdown)
                .or_else(|| resolve_file(&note, &address, markdown).filter(|file| pdfs.contains(file)));
            if let Some(target) = target {
                if target != note {
                    found.insert((note.clone(), target));
                }
            }
        }
        // (Obsidian's [[links]], in Markdown: to a note or a board, or a PDF or notebook.)
        if markdown {
            for target in wikilinks_to(&note, &text, &paths) {
                if target != note && (is_note(&target) || target.ends_with(".canvas") || pdfs.contains(&target)) {
                    found.insert((note.clone(), target));
                }
            }
        }
    }
    found.into_iter().map(|(from, to)| NoteLink { from, to }).collect()
}

/// A board's links: the notes shown as cards (paths from the workspace), and the links written in
/// its text cards (Typst, from the board's folder).
fn board_links(board: &str, text: &str) -> Vec<String> {
    let Ok(json) = serde_json::from_str::<serde_json::Value>(text) else { return vec![] };
    let mut found = vec![];
    for node in json["nodes"].as_array().into_iter().flatten() {
        match node["type"].as_str() {
            Some("file") => {
                if let Some(file) = node["file"].as_str().filter(|file| is_note(file)) {
                    found.push(file.to_string());
                }
            }
            Some("text") => {
                let text = node["text"].as_str().unwrap_or("");
                found.extend(addresses(&without_code(text), false).iter().filter_map(|a| resolve(board, a, false)));
            }
            _ => {}
        }
    }
    found
}

/// The Zotero papers (their ids) whose annotations are kept in the workspace's hidden folder,
/// `.typei/zotero/<id>.annotations.json`.
pub fn zotero_papers_with_annotations(workspace: &Path) -> Vec<String> {
    let Ok(entries) = fs::read_dir(workspace.join(crate::workspace::APP_DATA_DIR).join("zotero")) else { return vec![] };
    entries
        .flatten()
        .filter_map(|entry| entry.file_name().to_str()?.strip_suffix(crate::files::ANNOTATIONS_SUFFIX).map(str::to_string))
        .collect()
}

/// A PDF's links: the notes words on its pages link to, and the PDFs in the workspace (`pdfs`), from
/// its annotations file beside it.
fn pdf_links(workspace: &Path, pdf: &str, pdfs: &[String]) -> Vec<String> {
    let Some(file) = crate::files::annotations_of(pdf) else { return vec![] };
    let Ok(text) = fs::read_to_string(workspace.join(file)) else { return vec![] };
    let Ok(json) = serde_json::from_str::<serde_json::Value>(&text) else { return vec![] };
    json["annotations"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|a| a["type"].as_str() == Some("link"))
        .filter_map(|a| a["to"].as_str())
        .filter_map(|to| resolve(pdf, to, false).or_else(|| resolve_file(pdf, to, false).filter(|file| pdfs.contains(file))))
        .collect()
}

/// The workspace's PDFs and Jupyter notebooks: files notes link to that are in the graph too.
fn collect_pdfs(entries: &[FileEntry], pdfs: &mut Vec<String>) {
    for entry in entries {
        match entry.kind {
            EntryKind::Folder => collect_pdfs(&entry.children, pdfs),
            EntryKind::File if is_pdf(&entry.path) || is_notebook(&entry.path) => pdfs.push(entry.path.clone()),
            EntryKind::File => {}
        }
    }
}

fn is_pdf(path: &str) -> bool {
    path.to_lowercase().ends_with(".pdf")
}

fn is_notebook(path: &str) -> bool {
    path.to_lowercase().ends_with(".ipynb")
}

/// A Jupyter notebook's text cells (Markdown), where its links are; empty if it can't be read.
fn notebook_text(text: &str) -> String {
    let Ok(json) = serde_json::from_str::<serde_json::Value>(text) else { return String::new() };
    let source = |cell: &serde_json::Value| match &cell["source"] {
        serde_json::Value::Array(lines) => lines.iter().filter_map(|l| l.as_str()).collect::<String>(),
        serde_json::Value::String(text) => text.clone(),
        _ => String::new(),
    };
    json["cells"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|cell| cell["cell_type"] == "markdown")
        .map(source)
        .collect::<Vec<_>>()
        .join("\n\n")
}

/// Every file's path.
fn collect_paths(entries: &[FileEntry], paths: &mut Vec<String>) {
    for entry in entries {
        match entry.kind {
            EntryKind::Folder => collect_paths(&entry.children, paths),
            EntryKind::File => paths.push(entry.path.clone()),
        }
    }
}

/// Where a Markdown note's wikilinks go (see wikilinks.rs), as workspace paths.
fn wikilinks_to(note: &str, text: &str, paths: &[String]) -> Vec<String> {
    crate::wikilinks::wikilinks_in(text)
        .into_iter()
        .filter_map(|link| crate::wikilinks::wikilink_path(note, &link.target, paths))
        .collect()
}

fn collect_notes(entries: &[FileEntry], notes: &mut Vec<String>) {
    for entry in entries {
        match entry.kind {
            EntryKind::Folder => collect_notes(&entry.children, notes),
            EntryKind::File if is_note(&entry.path) || entry.path.ends_with(".canvas") => notes.push(entry.path.clone()),
            EntryKind::File => {}
        }
    }
}

fn is_note(path: &str) -> bool {
    path.ends_with(".typ") || path.ends_with(".md")
}

/// The text without its fenced code blocks (links shown as code aren't links).
fn without_code(text: &str) -> String {
    let mut inside = false;
    let mut kept = String::new();
    for line in text.lines() {
        if line.trim_start().starts_with("```") {
            inside = !inside;
            continue;
        }
        if !inside {
            kept.push_str(line);
            kept.push('\n');
        }
    }
    kept
}

/// The addresses of the links written in a note.
/// The addresses a note links to: its links, and its `source` property.
fn links_in(text: &str, markdown: bool) -> Vec<String> {
    let mut found = addresses(&without_code(text), markdown);
    found.extend(source_of(text, markdown));
    found
}

/// What a note's `source` property names, if it has one (written as a path, like a link's address).
fn source_of(text: &str, markdown: bool) -> Option<String> {
    use crate::notes::NoteFormat;
    use crate::properties::{find_block, parse_block, Value};
    let format = if markdown { NoteFormat::Markdown } else { NoteFormat::Typst };
    let block = find_block(text, format)?;
    let properties = parse_block(&text[block], format).ok()?;
    match properties.into_iter().find(|p| p.key == "source")?.value {
        Value::Text(source) if !source.trim().is_empty() => Some(source.trim().to_string()),
        _ => None,
    }
}

fn addresses(text: &str, markdown: bool) -> Vec<String> {
    let mut found = vec![];
    if markdown {
        // [text](address): the address has no spaces.
        let mut rest = text;
        while let Some(at) = rest.find("](") {
            let after = &rest[at + 2..];
            if let Some(end) = after.find(|c: char| c == ')' || c.is_whitespace()) {
                if after[end..].starts_with(')') {
                    found.push(after[..end].to_string());
                }
            }
            rest = after;
        }
    } else {
        // #link("address"): a quoted address, maybe with escaped quotes.
        let mut rest = text;
        while let Some(at) = rest.find("#link(") {
            let after = rest[at + 6..].trim_start();
            if let Some(quoted) = after.strip_prefix('"') {
                let mut address = String::new();
                let mut chars = quoted.chars();
                while let Some(c) = chars.next() {
                    match c {
                        '\\' => address.extend(chars.next()),
                        '"' => {
                            found.push(address.clone());
                            break;
                        }
                        _ => address.push(c),
                    }
                }
            }
            rest = &rest[at + 6..];
        }
    }
    found
}

/// The notes that link to a file (any file, like a PDF), maybe to a part of it.
pub fn notes_linking_to(workspace: &Path, file: &str) -> Vec<String> {
    let files = list_files(workspace).unwrap_or_default();
    let mut notes = vec![];
    collect_notes(&files, &mut notes);
    let mut paths = vec![];
    collect_paths(&files, &mut paths);
    notes
        .into_iter()
        .filter(|note| is_note(note) && note != file)
        .filter(|note| {
            let Ok(text) = fs::read_to_string(workspace.join(note)) else { return false };
            let markdown = note.ends_with(".md");
            links_in(&text, markdown)
                .iter()
                .any(|address| resolve_file(note, address, markdown).as_deref() == Some(file))
                || (markdown && wikilinks_to(note, &text, &paths).iter().any(|target| target == file))
        })
        .collect()
}

/// The note an address points to, as a workspace path; None for a website, a file that isn't a
/// note, a place in the same note, or somewhere outside the workspace.
fn resolve(from: &str, address: &str, markdown: bool) -> Option<String> {
    resolve_file(from, address, markdown).filter(|path| is_note(path))
}

/// The file an address points to, as a workspace path (without its part, after the #).
/// A Zotero paper's address (`zotero:<id>`, maybe with a part) is the paper itself, `zotero:<id>`.
fn resolve_file(from: &str, address: &str, markdown: bool) -> Option<String> {
    if let Some(id) = address.strip_prefix("zotero:") {
        let id = id.split('#').next().unwrap_or("");
        return (!id.is_empty()).then(|| format!("zotero:{id}"));
    }
    let has_scheme = address.split_once(':').is_some_and(|(scheme, _)| {
        !scheme.is_empty() && scheme.chars().all(|c| c.is_ascii_alphanumeric() || "+.-".contains(c))
    });
    if has_scheme || address.starts_with('#') || address.starts_with('/') {
        return None;
    }
    let target = address.split('#').next().unwrap_or("");
    let target = if markdown { percent_decode(target)? } else { target.to_string() };
    let mut parts: Vec<&str> = from.split('/').collect();
    parts.pop();
    for part in target.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                parts.pop()?;
            }
            _ => parts.push(part),
        }
    }
    let path = parts.join("/");
    (!path.is_empty()).then_some(path)
}

fn percent_decode(text: &str) -> Option<String> {
    let bytes = text.as_bytes();
    let mut decoded = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            let hex = text.get(i + 1..i + 3)?;
            decoded.push(u8::from_str_radix(hex, 16).ok()?);
            i += 3;
        } else {
            decoded.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(decoded).ok()
}
