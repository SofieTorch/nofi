//! Spec: citing Zotero's papers in a note, as Typst does: `@key`, with the papers' details in the
//! workspace's `references.bib` (Typst reads it with `#bibliography("/references.bib")`).
//!
//! Citing a paper gives its key, adding the paper to `references.bib` if it isn't there yet. A key
//! is the one set in Zotero (a "Citation Key: …" line in its Extra field, as Better BibTeX pins
//! keys), or else made from the first author and the year, like `vaswani2017`. Once a paper is in
//! the file its key never changes, so what's written with it keeps working; its details are
//! brought up to date from Zotero. Entries written by hand are kept as they are.

#[path = "support/zotero.rs"]
mod fixture;
use fixture::Zotero;

use marginalia_lib::citations::*;
use marginalia_lib::problems::check_note_at;
use std::fs;
use tempfile::TempDir;

fn references(workspace: &TempDir) -> String {
    fs::read_to_string(workspace.path().join(REFERENCES)).unwrap_or_default()
}

/// A library with the Transformer paper, with its journal and DOI.
fn library() -> (Zotero, i64) {
    let z = Zotero::new();
    let paper = z.paper("ATTN2017", "Attention Is All You Need", &["Ashish Vaswani", "Noam Shazeer"], "2017-06-12 June 12, 2017");
    z.field(paper, "publicationTitle", "Advances in Neural Information Processing Systems");
    z.field(paper, "volume", "30");
    z.field(paper, "pages", "5998-6008");
    z.field(paper, "DOI", "10.48550/arXiv.1706.03762");
    (z, paper)
}

#[test]
fn citing_a_paper_gives_a_key_made_from_its_first_author_and_year_and_writes_its_details() {
    let (z, _) = library();
    let workspace = TempDir::new().unwrap();

    assert_eq!(cite(workspace.path(), z.path(), "ATTN2017").unwrap(), "vaswani2017");

    let bib = references(&workspace);
    assert!(bib.contains("@article{vaswani2017,"), "{bib}");
    assert!(bib.contains("title = {Attention Is All You Need}"), "{bib}");
    assert!(bib.contains("author = {Vaswani, Ashish and Shazeer, Noam}"), "{bib}");
    assert!(bib.contains("journaltitle = {Advances in Neural Information Processing Systems}"), "{bib}");
    assert!(bib.contains("date = {2017-06-12}"), "{bib}");
    assert!(bib.contains("pages = {5998--6008}"), "{bib}");
    assert!(bib.contains("doi = {10.48550/arXiv.1706.03762}"), "{bib}");
    // (Which Zotero paper it is, to keep its key and bring it up to date.)
    assert!(bib.contains("zotero = {ATTN2017}"), "{bib}");
}

#[test]
fn citing_it_again_gives_the_same_key_and_it_stays_in_the_file_once() {
    let (z, _) = library();
    let workspace = TempDir::new().unwrap();

    cite(workspace.path(), z.path(), "ATTN2017").unwrap();
    assert_eq!(cite(workspace.path(), z.path(), "ATTN2017").unwrap(), "vaswani2017");

    assert_eq!(references(&workspace).matches("@article{").count(), 1);
}

#[test]
fn another_paper_by_the_same_author_that_year_gets_a_letter_after_it() {
    let (z, _) = library();
    z.paper("TRANS2017", "Tensor2Tensor for Neural Machine Translation", &["Ashish Vaswani"], "2017");
    let workspace = TempDir::new().unwrap();

    cite(workspace.path(), z.path(), "ATTN2017").unwrap();

    assert_eq!(cite(workspace.path(), z.path(), "TRANS2017").unwrap(), "vaswani2017a");
}

#[test]
fn a_key_set_in_zotero_is_used() {
    let (z, paper) = library();
    z.field(paper, "extra", "arXiv: 1706.03762\nCitation Key: transformer");
    let workspace = TempDir::new().unwrap();

    assert_eq!(cite(workspace.path(), z.path(), "ATTN2017").unwrap(), "transformer");
    assert!(!references(&workspace).contains("Citation Key"));
}

#[test]
fn a_paper_without_authors_or_a_date_still_gets_a_key() {
    let z = Zotero::new();
    z.paper("NOAUTH", "The Annotated Transformer", &[], "");
    let workspace = TempDir::new().unwrap();

    assert_eq!(cite(workspace.path(), z.path(), "NOAUTH").unwrap(), "annotated");
}

#[test]
fn accents_and_spaces_in_a_name_are_left_out_of_the_key() {
    let z = Zotero::new();
    let paper = z.paper("ACCENT", "Les réseaux", &["José Márquez"], "2020");
    z.rename_first_author(paper, "García Márquez");
    let workspace = TempDir::new().unwrap();

    assert_eq!(cite(workspace.path(), z.path(), "ACCENT").unwrap(), "garciamarquez2020");
}

#[test]
fn once_cited_a_papers_key_stays_the_same_but_its_details_are_brought_up_to_date() {
    let (z, paper) = library();
    let workspace = TempDir::new().unwrap();
    cite(workspace.path(), z.path(), "ATTN2017").unwrap();

    z.rename_first_author(paper, "Waswani");
    z.field(paper, "volume", "31");
    update_references(workspace.path(), z.path()).unwrap();

    let bib = references(&workspace);
    assert!(bib.contains("@article{vaswani2017,"), "{bib}");
    assert!(bib.contains("author = {Waswani, Ashish"), "{bib}");
    assert!(bib.contains("volume = {31}"), "{bib}");
    assert_eq!(cite(workspace.path(), z.path(), "ATTN2017").unwrap(), "vaswani2017");
}

#[test]
fn entries_written_by_hand_are_kept_as_they_are_and_their_keys_are_taken() {
    let (z, _) = library();
    let workspace = TempDir::new().unwrap();
    let mine = "@book{vaswani2017,\n  title = {My {Own} Entry},\n  author = {Someone},\n}\n";
    fs::write(workspace.path().join(REFERENCES), mine).unwrap();

    assert_eq!(cite(workspace.path(), z.path(), "ATTN2017").unwrap(), "vaswani2017a");
    update_references(workspace.path(), z.path()).unwrap();

    assert!(references(&workspace).starts_with(mine), "{}", references(&workspace));
}

#[test]
fn other_kinds_of_papers_are_written_as_their_kind() {
    let (z, paper) = library();
    z.kind(paper, "conferencePaper");
    z.field(paper, "proceedingsTitle", "NeurIPS 2017");
    z.editor(paper, "Isabelle", "Guyon");
    let workspace = TempDir::new().unwrap();

    cite(workspace.path(), z.path(), "ATTN2017").unwrap();

    let bib = references(&workspace);
    assert!(bib.contains("@inproceedings{vaswani2017,"), "{bib}");
    assert!(bib.contains("booktitle = {NeurIPS 2017}"), "{bib}");
    assert!(bib.contains("editor = {Guyon, Isabelle}"), "{bib}");
    assert!(!bib.contains("Guyon, Isabelle and"), "editors aren't authors: {bib}");
}

#[test]
fn a_paper_not_in_zotero_is_refused() {
    let (z, _) = library();
    let workspace = TempDir::new().unwrap();

    assert!(cite(workspace.path(), z.path(), "NOPE").is_err());
    assert_eq!(references(&workspace), "");
}

#[test]
fn typst_reads_the_file_a_note_citing_the_papers_is_drawn_without_problems() {
    let (z, paper) = library();
    // (Characters that mean something in the file's syntax, in the details.)
    z.field(paper, "publicationTitle", "Neural Nets & Things: 100% {Real} #1_a");
    let workspace = TempDir::new().unwrap();
    let key = cite(workspace.path(), z.path(), "ATTN2017").unwrap();
    fs::create_dir(workspace.path().join("Chapters")).unwrap();

    let note = format!("As shown in @{key}.\n\n#bibliography(\"/references.bib\")\n");

    assert_eq!(check_note_at(&note, workspace.path(), "Chapters/Intro.typ"), vec![]);
    // (A key that isn't in it is a problem: Typst did read it.)
    let wrong = note.replace(&key, "nobody2020");
    assert!(!check_note_at(&wrong, workspace.path(), "Chapters/Intro.typ").is_empty());
}
