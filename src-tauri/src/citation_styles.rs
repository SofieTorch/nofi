//! How a note's citations look (see tests/citation_styles.rs): each `@key` of a paper in the
//! workspace's `references.bib` as Typst writes it in the PDF, like "[1]" or "(Murray, 2026)", for
//! the editor to show in its place. Formatted by hayagriva, as Typst does, so they're the same.
//!
//! The style is the note's own, the `style:` of its `#bibliography(…)` (IEEE if it has none, as in
//! Typst), changed there by the page settings; written another way, it's left to the code.

use crate::citations::{zotero_papers, REFERENCES};
use crate::page_settings::{plain_text, read_page_settings};
use hayagriva::archive::{locales, ArchivedStyle};
use hayagriva::citationberg::taxonomy::Locator;
use hayagriva::citationberg::{IndependentStyle, Locale, LocaleCode, Style};
use hayagriva::{
    BibliographyDriver, BibliographyRequest, BufWriteFormat, CitationItem, CitationRequest, Entry, Library, LocatorPayload,
    SpecificLocator,
};
use serde::Serialize;
use std::fs;
use std::ops::Range;
use std::path::Path;
use std::sync::LazyLock;
use typst::syntax::ast::{self, AstNode};
use typst::syntax::{LinkedNode, SyntaxKind};

/// The styles the page settings offer (Typst's names), besides IEEE, Typst's default.
pub const CITATION_STYLES: &[(&str, &str)] = &[
    ("apa", "APA"),
    ("chicago-author-date", "Chicago (author-date)"),
    ("mla", "MLA"),
    ("harvard-cite-them-right", "Harvard"),
    ("vancouver", "Vancouver"),
    ("nature", "Nature"),
    ("association-for-computing-machinery", "ACM"),
];

const DEFAULT_STYLE: &str = "ieee";

static LOCALES: LazyLock<Vec<Locale>> = LazyLock::new(locales);

/// One citation (or several side by side, which Typst writes together) and its text. Positions
/// count UTF-16 code units, as the editor does.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ShownCitation {
    pub from: usize,
    pub to: usize,
    pub text: String,
    /// The papers cited, for the editor to show when it's hovered.
    pub papers: Vec<CitedPaper>,
}

/// A paper's details, from references.bib.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CitedPaper {
    pub key: String,
    pub title: Option<String>,
    /// Given names first, like "Ana Murray".
    pub authors: Vec<String>,
    pub year: Option<i32>,
    /// Its journal, book or conference; or else its publisher.
    pub published_in: Option<String>,
    /// The Zotero paper (its id), if it was written from Zotero.
    pub zotero: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct CitationStyle {
    /// Whether the note has a bibliography (where its citations' style is).
    pub cites: bool,
    /// The style's name; `None` is Typst's default (IEEE), or a style written another way.
    pub style: Option<String>,
    /// Written another way (or set in several places): left to the code.
    pub locked: bool,
}

/// The note's citations of papers in the workspace's `references.bib`, as its PDF shows them.
pub fn shown_citations(workspace: &Path, note: &str) -> Vec<ShownCitation> {
    let Ok(file) = fs::read_to_string(workspace.join(REFERENCES)) else { return vec![] };
    let Ok(library) = hayagriva::io::from_biblatex_str(&file) else { return vec![] };
    let root = typst::syntax::parse(note);
    let mut groups = vec![];
    cited(&LinkedNode::new(&root), &library, &mut groups);
    if groups.is_empty() {
        return vec![];
    }

    let named = |name: &str| match ArchivedStyle::by_name(name).map(|s| s.get()) {
        Some(Style::Independent(style)) => Some(style),
        _ => None,
    };
    let Some(style): Option<IndependentStyle> = found(note).shown.as_deref().and_then(named).or_else(|| named(DEFAULT_STYLE)) else {
        return vec![];
    };
    let locale = read_page_settings(note).values.language.map(LocaleCode);

    let mut driver = BibliographyDriver::new();
    for group in &groups {
        let items = group
            .iter()
            .filter_map(|c| {
                let entry = library.get(&c.key)?;
                let locator = c.supplement.as_deref().map(|s| SpecificLocator(Locator::Custom, LocatorPayload::Str(s)));
                Some(CitationItem::new(entry, locator, None, false, None))
            })
            .collect();
        driver.citation(CitationRequest::new(items, &style, locale.clone(), &LOCALES, None));
    }
    let rendered = driver.finish(BibliographyRequest::new(&style, locale, &LOCALES));

    let zotero = zotero_papers(&file);
    let mut utf16 = Utf16::new(note);
    groups
        .iter()
        .zip(rendered.citations)
        .filter_map(|(group, citation)| {
            let mut text = String::new();
            citation.citation.write_buf(&mut text, BufWriteFormat::Plain).ok()?;
            Some(ShownCitation {
                from: utf16.at(group[0].range.start),
                to: utf16.at(group[group.len() - 1].range.end),
                text,
                papers: group.iter().filter_map(|c| Some(details(library.get(&c.key)?, zotero.get(&c.key).cloned()))).collect(),
            })
        })
        .collect()
}

fn details(entry: &Entry, zotero: Option<String>) -> CitedPaper {
    let parent = entry.parents().iter().find_map(|p| p.title()).map(|t| t.to_string());
    CitedPaper {
        key: entry.key().to_string(),
        title: entry.title().map(|t| t.to_string()),
        authors: entry.authors().unwrap_or_default().iter().map(|p| p.given_first(false)).collect(),
        year: entry.date_any().map(|d| d.year),
        published_in: parent.or_else(|| entry.publisher().and_then(|p| p.name()).map(|n| n.to_string())),
        zotero,
    }
}

/// A citation of a paper in the library: `@key`, with what's written after it (`[p. 7]`).
struct Cited {
    range: Range<usize>,
    key: String,
    supplement: Option<String>,
}

/// The note's citations in order, those side by side (only spaces between) in one group.
fn cited(node: &LinkedNode, library: &Library, groups: &mut Vec<Vec<Cited>>) {
    let mut group: Vec<Cited> = vec![];
    for child in node.children() {
        if let Some(cite) = child.cast::<ast::Ref>().filter(|r| library.get(r.target()).is_some()) {
            let supplement = cite.supplement().map(|block| {
                plain_text(block).unwrap_or_else(|| block.body().to_untyped().full_text().to_string())
            });
            group.push(Cited { range: child.range(), key: cite.target().to_string(), supplement });
            continue;
        }
        if child.kind() == SyntaxKind::Space && !group.is_empty() {
            continue;
        }
        if !group.is_empty() {
            groups.push(std::mem::take(&mut group));
        }
        cited(&child, library, groups);
    }
    if !group.is_empty() {
        groups.push(group);
    }
}

/// The note's bibliography's style, as the page settings show it.
pub fn read_citation_style(note: &str) -> CitationStyle {
    found(note).style
}

struct Found {
    style: CitationStyle,
    /// The style Typst uses (`None`: its default).
    shown: Option<String>,
}

fn found(note: &str) -> Found {
    let root = typst::syntax::parse(note);
    let (calls, rules) = bibliographies(&LinkedNode::new(&root));
    let string = |named: ast::Named| match named.expr() {
        ast::Expr::Str(text) => Some(text.get().to_string()),
        _ => None,
    };
    let in_call = calls.first().and_then(|call| style_of(call.cast::<ast::FuncCall>()?.args()));
    let in_rules: Vec<ast::Named> = rules.iter().filter_map(|rule| style_of(rule.cast::<ast::SetRule>()?.args())).collect();
    let style = in_call.and_then(string);
    Found {
        shown: in_rules.last().and_then(|named| string(*named)).or(style.clone()),
        style: CitationStyle {
            cites: !calls.is_empty(),
            locked: calls.len() > 1 || !in_rules.is_empty() || (in_call.is_some() && style.is_none()),
            style: if in_rules.is_empty() { style } else { None },
        },
    }
}

/// The note's `bibliography(…)` calls, and its `#set bibliography(…)` rules.
fn bibliographies<'a>(root: &LinkedNode<'a>) -> (Vec<LinkedNode<'a>>, Vec<LinkedNode<'a>>) {
    fn walk<'a>(node: &LinkedNode<'a>, calls: &mut Vec<LinkedNode<'a>>, rules: &mut Vec<LinkedNode<'a>>) {
        let named = |expr: ast::Expr| matches!(expr, ast::Expr::Ident(name) if name.as_str() == "bibliography");
        if node.cast::<ast::FuncCall>().is_some_and(|call| named(call.callee())) {
            calls.push(node.clone());
        }
        if node.cast::<ast::SetRule>().is_some_and(|rule| named(rule.target())) {
            rules.push(node.clone());
        }
        for child in node.children() {
            walk(&child, calls, rules);
        }
    }
    let (mut calls, mut rules) = (vec![], vec![]);
    walk(root, &mut calls, &mut rules);
    (calls, rules)
}

fn style_of(args: ast::Args) -> Option<ast::Named> {
    args.items().find_map(|arg| match arg {
        ast::Arg::Named(named) if named.name().as_str() == "style" => Some(named),
        _ => None,
    })
}

/// The note with its bibliography's style changed; `None` goes back to Typst's default.
pub fn change_citation_style(note: &str, style: Option<String>) -> Result<String, String> {
    let read = read_citation_style(note);
    if !read.cites {
        return Err("The note has no bibliography.".into());
    }
    if read.locked {
        return Err("The citation style is set in the note's code; change it there.".into());
    }
    let root = typst::syntax::parse(note);
    let (calls, _) = bibliographies(&LinkedNode::new(&root));
    let args = calls[0].children().find(|c| c.kind() == SyntaxKind::Args).ok_or("The bibliography has no arguments.")?;
    let edit = |range: Range<usize>, text: &str| format!("{}{text}{}", &note[..range.start], &note[range.end..]);
    let value = style.map(|s| format!("\"{}\"", s.replace('\\', "\\\\").replace('"', "\\\"")));

    let children: Vec<LinkedNode> = args.children().collect();
    let is_arg = |c: &LinkedNode| {
        !matches!(c.kind(), SyntaxKind::Space | SyntaxKind::Comma | SyntaxKind::LeftParen | SyntaxKind::RightParen)
    };
    let at = children
        .iter()
        .position(|c| c.cast::<ast::Named>().is_some_and(|named| named.name().as_str() == "style"));
    Ok(match (at, value) {
        (Some(i), Some(value)) => {
            let expr = children[i].children().filter(|c| c.cast::<ast::Expr>().is_some()).last().ok_or("No style.")?;
            edit(expr.range(), &value)
        }
        (Some(i), None) => {
            let named = &children[i];
            let range = match (children[..i].iter().rev().find(|c| is_arg(c)), children[i + 1..].iter().find(|c| is_arg(c))) {
                // (Its comma, and the space before it, go with it.)
                (Some(before), _) => before.range().end..named.range().end,
                (None, Some(after)) => named.range().start..after.range().start,
                (None, None) => named.range(),
            };
            edit(range, "")
        }
        (None, None) => note.to_string(),
        (None, Some(value)) => match children.iter().rev().find(|c| is_arg(c)) {
            Some(last) => edit(last.range().end..last.range().end, &format!(", style: {value}")),
            None => {
                let open = children.first().ok_or("The bibliography has no arguments.")?.range().end;
                edit(open..open, &format!("style: {value}"))
            }
        },
    })
}

/// UTF-16 positions of byte positions in a text, read in order.
struct Utf16<'a> {
    text: &'a str,
    byte: usize,
    unit: usize,
}

impl<'a> Utf16<'a> {
    fn new(text: &'a str) -> Self {
        Self { text, byte: 0, unit: 0 }
    }

    fn at(&mut self, byte: usize) -> usize {
        if byte < self.byte {
            (self.byte, self.unit) = (0, 0);
        }
        self.unit += self.text[self.byte..byte].encode_utf16().count();
        self.byte = byte;
        self.unit
    }
}
