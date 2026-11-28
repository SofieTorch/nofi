//! Citing Zotero's papers in notes (see tests/citations.rs): Typst cites with `@key`, and reads
//! the papers' details from the workspace's `references.bib` (`#bibliography("/references.bib")`).
//!
//! Citing a paper adds it to the file, with a key: the one set in Zotero, or one made from its
//! first author and year. The file is how keys are kept: once a paper is in it, its key stays the
//! same, so what's written with it keeps working, while its details are brought up to date from
//! Zotero. The entries written here say which paper they are (`zotero = {id}`); others, written by
//! hand, are kept as they are.

use crate::zotero::{read_references, Reference};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::Path;
use std::sync::Mutex;
use unicode_normalization::UnicodeNormalization;

/// The file, in the workspace's folder.
pub const REFERENCES: &str = "references.bib";

/// (One change to the file at a time: two papers cited at once both get in.)
static WRITING: Mutex<()> = Mutex::new(());

/// Cites a Zotero paper (its id): its key, after adding it to `references.bib` if it isn't there.
pub fn cite(workspace: &Path, zotero: &Path, id: &str) -> Result<String, String> {
    let _writing = WRITING.lock().unwrap_or_else(|e| e.into_inner());
    let file = workspace.join(REFERENCES);
    let text = read(&file)?;
    let pieces = parse(&text);
    if let Some(key) = pieces.iter().find_map(|p| match p {
        Piece::Entry { key, zotero: Some(paper), .. } if paper == id => Some(key.clone()),
        _ => None,
    }) {
        return Ok(key);
    }
    let reference = read_references(zotero, &[id.to_string()])?
        .into_iter()
        .next()
        .ok_or("This paper isn't in the Zotero library.")?;
    let taken: HashSet<String> = pieces.iter().filter_map(Piece::key).map(str::to_lowercase).collect();
    let key = unique(&key_for(&reference), &taken);
    let mut text = text;
    if !text.is_empty() && !text.ends_with("\n\n") {
        text.push_str(if text.ends_with('\n') { "\n" } else { "\n\n" });
    }
    text.push_str(&entry(&reference, &key));
    fs::write(&file, text).map_err(|e| format!("Couldn't write {REFERENCES}: {e}"))?;
    Ok(key)
}

/// Brings the details of the papers in `references.bib` up to date from Zotero (their keys kept).
/// Papers no longer in Zotero, and entries written by hand, are left as they are.
pub fn update_references(workspace: &Path, zotero: &Path) -> Result<(), String> {
    let _writing = WRITING.lock().unwrap_or_else(|e| e.into_inner());
    let file = workspace.join(REFERENCES);
    let text = read(&file)?;
    let pieces = parse(&text);
    let ids: Vec<String> = pieces
        .iter()
        .filter_map(|p| match p {
            Piece::Entry { zotero: Some(id), .. } => Some(id.clone()),
            _ => None,
        })
        .collect();
    if ids.is_empty() {
        return Ok(());
    }
    let found: HashMap<String, Reference> = read_references(zotero, &ids)?.into_iter().map(|r| (r.id.clone(), r)).collect();
    let updated: String = pieces
        .iter()
        .map(|piece| match piece {
            Piece::Entry { key, zotero: Some(id), text } => match found.get(id) {
                Some(reference) => entry(reference, key).trim_end_matches('\n').to_string(),
                None => text.to_string(),
            },
            Piece::Entry { text, .. } | Piece::Other(text) => text.to_string(),
        })
        .collect();
    // (Unchanged: not written, so nothing watching it is told it changed.)
    if updated != text {
        fs::write(&file, updated).map_err(|e| format!("Couldn't write {REFERENCES}: {e}"))?;
    }
    Ok(())
}

/// The Zotero paper (its id) of each entry written from Zotero, by key.
pub(crate) fn zotero_papers(text: &str) -> HashMap<String, String> {
    parse(text)
        .into_iter()
        .filter_map(|p| match p {
            Piece::Entry { key, zotero: Some(id), .. } => Some((key, id)),
            _ => None,
        })
        .collect()
}

fn read(file: &Path) -> Result<String, String> {
    match fs::read_to_string(file) {
        Ok(text) => Ok(text),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(String::new()),
        Err(e) => Err(format!("Couldn't read {REFERENCES}: {e}")),
    }
}

/// The file, in pieces: its entries (`@kind{key, …}`), and what's between them, as written.
enum Piece<'a> {
    Entry { key: String, zotero: Option<String>, text: &'a str },
    Other(&'a str),
}

impl Piece<'_> {
    fn key(&self) -> Option<&str> {
        match self {
            Piece::Entry { key, .. } => Some(key),
            Piece::Other(_) => None,
        }
    }
}

fn parse(text: &str) -> Vec<Piece<'_>> {
    let mut pieces = Vec::new();
    let mut done = 0;
    let mut at = 0;
    while let Some(found) = text[at..].find('@') {
        let start = at + found;
        at = start + 1;
        // An entry: `@kind{` (or `@kind(`), its key, and everything to its closing bracket.
        let kind_end = start + 1 + text[start + 1..].find(|c: char| !c.is_ascii_alphanumeric()).unwrap_or(text.len() - start - 1);
        let open = text[kind_end..].trim_start();
        let Some(bracket) = open.chars().next().filter(|c| *c == '{' || *c == '(') else { continue };
        let body = text.len() - open.len() + 1;
        let close = if bracket == '{' { '}' } else { ')' };
        let mut depth = 1;
        let mut end = None;
        for (i, c) in text[body..].char_indices() {
            if c == bracket || (c == '{' && bracket == '(') {
                depth += 1;
            } else if c == close || (c == '}' && bracket == '(') {
                depth -= 1;
                if depth == 0 {
                    end = Some(body + i + 1);
                    break;
                }
            }
        }
        let Some(end) = end else { break };
        let kind = &text[start + 1..kind_end];
        if kind.eq_ignore_ascii_case("comment") || kind.eq_ignore_ascii_case("string") || kind.eq_ignore_ascii_case("preamble") {
            at = end;
            continue;
        }
        let inside = &text[body..end - 1];
        let key = inside.split(',').next().unwrap_or("").trim().to_string();
        if start > done {
            pieces.push(Piece::Other(&text[done..start]));
        }
        pieces.push(Piece::Entry { key, zotero: field(inside, "zotero"), text: &text[start..end] });
        done = end;
        at = end;
    }
    if done < text.len() {
        pieces.push(Piece::Other(&text[done..]));
    }
    pieces
}

/// A field's value in an entry, as written between its braces (`name = {value}`).
fn field(entry: &str, name: &str) -> Option<String> {
    entry.split(',').skip(1).find_map(|part| {
        let (field, value) = part.split_once('=')?;
        if !field.trim().eq_ignore_ascii_case(name) {
            return None;
        }
        let value = value.trim();
        Some(value.strip_prefix('{')?.strip_suffix('}')?.trim().to_string())
    })
}

/// The key for a paper: the one set in Zotero, or its first author's last name and the year (or,
/// without authors, the first word of the title that means something).
fn key_for(reference: &Reference) -> String {
    let set = reference.fields.get("citationKey").cloned().or_else(|| {
        reference.fields.get("extra")?.lines().find_map(|line| {
            let (label, value) = line.split_once(':')?;
            label.trim().eq_ignore_ascii_case("citation key").then(|| value.trim().to_string())
        })
    });
    if let Some(key) = set.filter(|k| !k.is_empty() && k.chars().all(|c| c.is_alphanumeric() || "_-:.".contains(c))) {
        return key;
    }
    let author = reference
        .creators
        .iter()
        .find(|c| c.role == "author")
        .or_else(|| reference.creators.first())
        .map(|c| if c.last.is_empty() { c.first.clone() } else { c.last.clone() });
    let name = match author {
        Some(name) => plain(&name),
        None => {
            const SMALL: &[&str] = &["the", "a", "an", "on", "of", "in", "for", "and", "to", "with", "la", "le", "les", "el", "los", "las", "der", "die", "das"];
            let title = reference.fields.get("title").map(String::as_str).unwrap_or("");
            title.split_whitespace().map(plain).find(|word| !word.is_empty() && !SMALL.contains(&word.as_str())).unwrap_or_default()
        }
    };
    let year = reference.fields.get("date").and_then(|d| year_of(d)).unwrap_or_default();
    let key = format!("{name}{year}");
    if key.is_empty() || key.starts_with(|c: char| c.is_ascii_digit()) {
        format!("ref{key}")
    } else {
        key
    }
}

/// A word as it goes in a key: lowercase letters and digits, without accents.
fn plain(word: &str) -> String {
    word.nfkd().filter(|c| c.is_ascii_alphanumeric()).collect::<String>().to_lowercase()
}

/// The key, or with a letter after it if it's taken (`vaswani2017a`, `…b`…).
fn unique(key: &str, taken: &HashSet<String>) -> String {
    if !taken.contains(&key.to_lowercase()) {
        return key.to_string();
    }
    let letters = ('a'..='z').map(|c| c.to_string());
    let more = (2..).map(|n| format!("_{n}"));
    letters.chain(more).map(|suffix| format!("{key}{suffix}")).find(|k| !taken.contains(&k.to_lowercase())).unwrap()
}

/// The year in a Zotero date ("2017-06-12 June 12, 2017").
fn year_of(date: &str) -> Option<String> {
    let year: String = date.chars().take(4).collect();
    (year.len() == 4 && year.chars().all(|c| c.is_ascii_digit()) && year != "0000").then_some(year)
}

/// A Zotero date as BibLaTeX writes it: `2017-06-12`, `2017-06` or `2017`.
fn date_of(date: &str) -> Option<String> {
    let first = date.split_whitespace().next()?;
    let parts: Vec<&str> = first.split('-').take(3).collect();
    let numeric = |p: &&str| !p.is_empty() && p.chars().all(|c| c.is_ascii_digit()) && p.chars().any(|c| c != '0');
    if parts.first().is_none_or(|year| year.len() != 4 || !numeric(year)) {
        return year_of(date);
    }
    Some(parts.iter().copied().take_while(|p| numeric(&p)).collect::<Vec<_>>().join("-"))
}

/// A paper's entry, BibLaTeX as Typst reads it.
fn entry(reference: &Reference, key: &str) -> String {
    let kind = match reference.kind.as_str() {
        "journalArticle" | "magazineArticle" | "newspaperArticle" => "article",
        "book" => "book",
        "bookSection" | "encyclopediaArticle" | "dictionaryEntry" => "incollection",
        "conferencePaper" => "inproceedings",
        "thesis" => "thesis",
        "report" => "report",
        "webpage" | "blogPost" | "forumPost" => "online",
        _ => "misc",
    };
    let f = |name: &str| reference.fields.get(name).map(String::as_str);
    let names = |role: &str| {
        let names: Vec<String> = reference.creators.iter().filter(|c| c.role == role).map(|c| name(&c.first, &c.last)).collect();
        (!names.is_empty()).then(|| names.join(" and "))
    };
    let mut fields: Vec<(&str, String)> = Vec::new();
    let mut add = |name: &'static str, value: Option<String>| {
        if let Some(value) = value.filter(|v| !v.trim().is_empty()) {
            fields.push((name, value));
        }
    };
    let text = |name: &str| f(name).map(escape);
    add("title", text("title"));
    add("author", names("author"));
    add("editor", names("editor"));
    add("date", f("date").and_then(date_of));
    add("journaltitle", text("publicationTitle"));
    add("booktitle", text("proceedingsTitle").or_else(|| text("bookTitle")).or_else(|| text("encyclopediaTitle")).or_else(|| text("dictionaryTitle")));
    add("eventtitle", text("conferenceName"));
    add("series", text("series"));
    add("volume", text("volume"));
    add("number", text("issue").or_else(|| text("reportNumber")));
    add("pages", f("pages").map(|p| escape(&p.replace(['–', '—'], "-").replace("--", "-").replace('-', "--"))));
    add("edition", text("edition"));
    add("publisher", text("publisher").or_else(|| text("repository")));
    add("location", text("place"));
    add("institution", text("university").or_else(|| text("institution")));
    add("type", text("thesisType").or_else(|| text("reportType")));
    add("isbn", text("ISBN"));
    add("issn", text("ISSN"));
    add("doi", text("DOI"));
    add("url", f("url").map(|u| u.replace(['{', '}'], "")));
    let mut written = format!("@{kind}{{{key},\n");
    for (name, value) in fields {
        written.push_str(&format!("  {name} = {{{value}}},\n"));
    }
    written.push_str(&format!("  zotero = {{{}}},\n}}\n", reference.id));
    written
}

/// A name as BibLaTeX lists it: `Last, First`, or in braces when it's in one piece (`{OpenAI}`).
fn name(first: &str, last: &str) -> String {
    let protect = |part: &str| {
        let part = escape(part);
        if part.contains(',') || part.contains(" and ") { format!("{{{part}}}") } else { part }
    };
    match (first.is_empty(), last.is_empty()) {
        (true, _) => format!("{{{}}}", escape(last)),
        (false, true) => format!("{{{}}}", escape(first)),
        _ => format!("{}, {}", protect(last), protect(first)),
    }
}

/// Text as it goes in the file: the characters that mean something there, kept as characters.
fn escape(text: &str) -> String {
    let mut escaped = String::with_capacity(text.len());
    for c in text.chars() {
        match c {
            '\\' => escaped.push('/'),
            '{' | '}' | '&' | '%' | '$' | '#' | '_' => {
                escaped.push('\\');
                escaped.push(c);
            }
            '\n' | '\r' => escaped.push(' '),
            _ => escaped.push(c),
        }
    }
    escaped
}
