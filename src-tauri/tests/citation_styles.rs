//! Spec: how a note's citations look, as Typst writes them in its PDF. The editor shows `@key` as
//! the citation's text (like "[1]") while the cursor isn't on it, so it reads like the PDF.
//!
//! The style is the note's own: the `style:` of its `#bibliography(…)`, IEEE if it has none (as in
//! Typst). The page settings change it there, so the note stays plain Typst.

use marginalia_lib::citation_styles::*;
use marginalia_lib::citations::REFERENCES;
use std::fs;
use tempfile::TempDir;

const BIB: &str = "@article{murray2026,
  title = {On Minds},
  author = {Murray, Ana},
  date = {2026},
  journaltitle = {Journal of Minds},
  zotero = {MURR2026},
}

@book{smith2020,
  title = {A Book},
  author = {Smith, John},
  date = {2020},
  publisher = {Press},
}
";

fn workspace() -> TempDir {
    let workspace = TempDir::new().unwrap();
    fs::write(workspace.path().join(REFERENCES), BIB).unwrap();
    workspace
}

const BIBLIOGRAPHY: &str = "\n\n#bibliography(\"/references.bib\")\n";

/// The citations shown, with the text they're in place of.
fn shown(workspace: &TempDir, note: &str) -> Vec<(String, String)> {
    let utf16: Vec<u16> = note.encode_utf16().collect();
    shown_citations(workspace.path(), note)
        .into_iter()
        .map(|c| (String::from_utf16(&utf16[c.from..c.to]).unwrap(), c.text))
        .collect()
}

fn pairs(list: &[(&str, &str)]) -> Vec<(String, String)> {
    list.iter().map(|(a, b)| (a.to_string(), b.to_string())).collect()
}

#[test]
fn citations_are_shown_numbered_in_the_order_the_note_first_cites_the_papers() {
    let workspace = workspace();
    let note = format!("First @smith2020, then @murray2026, and @smith2020 again.{BIBLIOGRAPHY}");

    assert_eq!(
        shown(&workspace, &note),
        pairs(&[("@smith2020", "[1]"), ("@murray2026", "[2]"), ("@smith2020", "[1]")])
    );
}

#[test]
fn in_another_style_they_are_shown_as_that_style_writes_them() {
    let workspace = workspace();
    let note = "As said @murray2026.\n\n#bibliography(\"/references.bib\", style: \"apa\")\n";

    assert_eq!(shown(&workspace, note), pairs(&[("@murray2026", "(Murray, 2026)")]));
}

#[test]
fn citations_side_by_side_are_shown_together_as_typst_groups_them() {
    let workspace = workspace();
    let note = format!("As said @murray2026 @smith2020.{BIBLIOGRAPHY}");

    assert_eq!(shown(&workspace, &note), pairs(&[("@murray2026 @smith2020", "[1], [2]")]));
}

#[test]
fn a_page_written_after_a_citation_is_shown_with_it() {
    let workspace = workspace();
    let note = format!("As said @murray2026[p. 7].{BIBLIOGRAPHY}");

    assert_eq!(shown(&workspace, &note), pairs(&[("@murray2026[p. 7]", "[1, p. 7]")]));
}

#[test]
fn references_to_the_notes_own_labels_and_unknown_keys_are_left_as_they_are() {
    let workspace = workspace();
    let note = format!("See @fig-one and @nobody2020, as @murray2026 says.\n\n#figure([A]) <fig-one>{BIBLIOGRAPHY}");

    assert_eq!(shown(&workspace, &note), pairs(&[("@murray2026", "[1]")]));
}

#[test]
fn positions_count_characters_as_the_editor_does() {
    let workspace = workspace();
    let note = format!("Über 😀 @murray2026{BIBLIOGRAPHY}");

    let citations = shown_citations(workspace.path(), &note);

    assert_eq!((citations[0].from, citations[0].to), (8, 8 + "@murray2026".len()));
}

#[test]
fn without_the_references_file_nothing_is_shown_differently() {
    let workspace = TempDir::new().unwrap();

    assert_eq!(shown(&workspace, &format!("As said @murray2026.{BIBLIOGRAPHY}")), vec![]);
}

#[test]
fn every_style_offered_shows_the_citations() {
    let workspace = workspace();
    for (name, _) in CITATION_STYLES {
        let note = format!("As said @murray2026.\n\n#bibliography(\"/references.bib\", style: \"{name}\")\n");
        let citations = shown_citations(workspace.path(), &note);
        assert!(citations.len() == 1 && !citations[0].text.is_empty(), "{name}: {citations:?}");
    }
}

#[test]
fn a_notes_style_is_read_from_its_bibliography() {
    assert_eq!(read_citation_style("No papers here."), CitationStyle { cites: false, style: None, locked: false });
    assert_eq!(
        read_citation_style(&format!("As said @murray2026.{BIBLIOGRAPHY}")),
        CitationStyle { cites: true, style: None, locked: false }
    );
    assert_eq!(
        read_citation_style("#bibliography(\"/references.bib\", style: \"apa\")"),
        CitationStyle { cites: true, style: Some("apa".into()), locked: false }
    );
}

#[test]
fn changing_the_style_writes_it_into_the_bibliography() {
    let note = "Text.\n\n#bibliography(\"/references.bib\")\n";

    let apa = change_citation_style(note, Some("apa".into())).unwrap();
    assert_eq!(apa, "Text.\n\n#bibliography(\"/references.bib\", style: \"apa\")\n");

    let mla = change_citation_style(&apa, Some("mla".into())).unwrap();
    assert_eq!(mla, "Text.\n\n#bibliography(\"/references.bib\", style: \"mla\")\n");

    // (Back to Typst's default.)
    assert_eq!(change_citation_style(&mla, None).unwrap(), note);
}

#[test]
fn a_style_written_another_way_is_left_to_the_code() {
    let note = "#let mine = \"apa\"\n#bibliography(\"/references.bib\", style: mine)\n";

    assert_eq!(read_citation_style(note), CitationStyle { cites: true, style: None, locked: true });
    assert!(change_citation_style(note, Some("mla".into())).is_err());
}

#[test]
fn each_citation_has_its_papers_details_and_which_zotero_paper_it_is() {
    let workspace = workspace();
    let note = format!("As said @murray2026 @smith2020.{BIBLIOGRAPHY}");

    let citation = &shown_citations(workspace.path(), &note)[0];

    assert_eq!(
        citation.papers,
        vec![
            CitedPaper {
                key: "murray2026".into(),
                title: Some("On Minds".into()),
                authors: vec!["Ana Murray".into()],
                year: Some(2026),
                published_in: Some("Journal of Minds".into()),
                zotero: Some("MURR2026".into()),
            },
            // (Written by hand: not from Zotero.)
            CitedPaper {
                key: "smith2020".into(),
                title: Some("A Book".into()),
                authors: vec!["John Smith".into()],
                year: Some(2020),
                published_in: Some("Press".into()),
                zotero: None,
            },
        ]
    );
}
