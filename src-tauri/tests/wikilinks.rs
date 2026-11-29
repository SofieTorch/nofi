//! Spec: Obsidian's links, so a vault opens as a workspace as it is. In a Markdown note, `[[Ideas]]`
//! links to the file named Ideas anywhere in the workspace (`Ideas.md`, or a file with that exact
//! name, like `[[attention.pdf]]`), maybe with a part (`[[Ideas#Methods]]`, `[[Ideas#^a1b2]]`) and
//! the text shown (`[[Ideas|my ideas]]`); `![[…]]` shows the file in the note instead (an embed),
//! and links to it too. When several files have the name, the one at that path from the top of
//! the workspace wins, then the one in the note's folder, then the one with the shortest path (as in
//! Obsidian); `[[Papers/Ideas]]` says which. Names match whatever their case.
//! A name no file has is a note not created yet, in the linking note's folder.
//!
//! [[ writes wikilinks in an Obsidian vault (a workspace with a `.obsidian` folder), unless the
//! vault's own setting says Markdown links; elsewhere, Markdown links.

use std::fs;
use tempfile::TempDir;
use typei_lib::links::*;
use typei_lib::wikilinks::*;
use typei_lib::workspace::open_folder;

fn workspace_with(notes: &[(&str, &str)]) -> TempDir {
    let folder = TempDir::new().unwrap();
    open_folder(folder.path()).unwrap();
    for (path, text) in notes {
        let path = folder.path().join(path);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, text).unwrap();
    }
    folder
}

fn links(workspace: &TempDir) -> Vec<(String, String)> {
    let mut found: Vec<_> = note_links(workspace.path()).into_iter().map(|l| (l.from, l.to)).collect();
    found.sort();
    found
}

fn pair(from: &str, to: &str) -> (String, String) {
    (from.to_string(), to.to_string())
}

mod in_the_graph {
    use super::*;

    #[test]
    fn a_wikilink_links_to_the_note_with_that_name_wherever_it_is() {
        let workspace = workspace_with(&[("Daily/Monday.md", "Thought about [[Ideas]]."), ("Projects/Ideas.md", "")]);

        assert_eq!(links(&workspace), vec![pair("Daily/Monday.md", "Projects/Ideas.md")]);
    }

    #[test]
    fn the_text_shown_and_a_part_dont_change_where_it_goes() {
        let workspace = workspace_with(&[
            ("Monday.md", "[[Ideas|my ideas]], [[Paper#Methods]], [[Lecture#^a1b2|that bit]]"),
            ("Ideas.md", ""),
            ("Paper.md", "# Methods"),
            ("Lecture.md", "A paragraph ^a1b2"),
        ]);

        assert_eq!(links(&workspace), vec![pair("Monday.md", "Ideas.md"), pair("Monday.md", "Lecture.md"), pair("Monday.md", "Paper.md")]);
    }

    #[test]
    fn a_file_named_with_its_extension_is_linked_too() {
        let workspace = workspace_with(&[
            ("Monday.md", "[[attention.pdf#page=3]] and [[Board.canvas]] and [[Paper.typ]]"),
            ("Papers/attention.pdf", ""),
            ("Board.canvas", "{}"),
            ("Paper.typ", ""),
        ]);

        assert_eq!(
            links(&workspace),
            vec![pair("Monday.md", "Board.canvas"), pair("Monday.md", "Paper.typ"), pair("Monday.md", "Papers/attention.pdf")]
        );
    }

    #[test]
    fn an_embed_links_to_what_it_shows() {
        let workspace = workspace_with(&[("Monday.md", "![[Ideas]]\n\n![[diagram.png]]"), ("Ideas.md", ""), ("diagram.png", "")]);

        assert_eq!(links(&workspace), vec![pair("Monday.md", "Ideas.md")]);
    }

    #[test]
    fn names_match_whatever_their_case() {
        let workspace = workspace_with(&[("Monday.md", "[[ideas]]"), ("Ideas.md", "")]);

        assert_eq!(links(&workspace), vec![pair("Monday.md", "Ideas.md")]);
    }

    #[test]
    fn a_name_no_note_has_yet_is_a_new_note_in_the_linking_notes_folder() {
        let workspace = workspace_with(&[("Daily/Monday.md", "[[Big idea]] and [[Projects/Plan]]")]);

        assert_eq!(links(&workspace), vec![pair("Daily/Monday.md", "Daily/Big idea.md"), pair("Daily/Monday.md", "Projects/Plan.md")]);
    }

    #[test]
    fn a_link_to_a_part_of_the_same_note_isnt_a_link_to_another() {
        let workspace = workspace_with(&[("Monday.md", "[[#Plans]] and [[Monday#Plans]]\n\n# Plans")]);

        assert!(links(&workspace).is_empty());
    }

    #[test]
    fn wikilinks_in_code_dont_count() {
        let workspace = workspace_with(&[("Monday.md", "```\n[[Ideas]]\n```\n\n`[[Plan]]`"), ("Ideas.md", ""), ("Plan.md", "")]);

        assert!(links(&workspace).is_empty());
    }

    #[test]
    fn a_typst_note_doesnt_read_wikilinks() {
        let workspace = workspace_with(&[("Paper.typ", "[[Ideas]]"), ("Ideas.md", "")]);

        assert!(links(&workspace).is_empty());
    }

    #[test]
    fn finds_the_notes_that_link_to_a_pdf_with_a_wikilink() {
        let workspace = workspace_with(&[
            ("Monday.md", "[[attention.pdf#page=3|p. 3]]"),
            ("Tuesday.md", "![[attention.pdf]]"),
            ("Other.md", "[[other.pdf]]"),
            ("Papers/attention.pdf", ""),
            ("other.pdf", ""),
        ]);

        let mut found = notes_linking_to(workspace.path(), "Papers/attention.pdf");
        found.sort();

        assert_eq!(found, vec!["Monday.md".to_string(), "Tuesday.md".to_string()]);
    }
}

mod which_file_a_name_means {
    use super::*;

    fn files(paths: &[&str]) -> Vec<String> {
        paths.iter().map(|p| p.to_string()).collect()
    }

    #[test]
    fn the_one_at_that_path_from_the_top_first() {
        let all = files(&["Daily/Ideas.md", "Ideas.md"]);

        assert_eq!(resolve_wikilink("Daily/Monday.md", "Ideas", &all).as_deref(), Some("Ideas.md"));
    }

    #[test]
    fn then_the_one_in_the_notes_folder() {
        let all = files(&["Projects/Ideas.md", "Daily/Ideas.md"]);

        assert_eq!(resolve_wikilink("Daily/Monday.md", "Ideas", &all).as_deref(), Some("Daily/Ideas.md"));
    }

    #[test]
    fn then_the_one_with_the_shortest_path() {
        let all = files(&["Projects/Old/Ideas.md", "Projects/Ideas.md"]);

        assert_eq!(resolve_wikilink("Daily/Monday.md", "Ideas", &all).as_deref(), Some("Projects/Ideas.md"));
    }

    #[test]
    fn a_path_says_which() {
        let all = files(&["Ideas.md", "Projects/Old/Ideas.md"]);

        assert_eq!(resolve_wikilink("Monday.md", "Projects/Old/Ideas", &all).as_deref(), Some("Projects/Old/Ideas.md"));
        assert_eq!(resolve_wikilink("Monday.md", "Old/Ideas", &all).as_deref(), Some("Projects/Old/Ideas.md"));
    }

    #[test]
    fn a_file_named_exactly_before_a_note_named_like_it() {
        let all = files(&["Ideas", "Ideas.md"]);

        assert_eq!(resolve_wikilink("Monday.md", "Ideas", &all).as_deref(), Some("Ideas"));
        assert_eq!(resolve_wikilink("Monday.md", "Ideas.md", &all).as_deref(), Some("Ideas.md"));
    }

    #[test]
    fn a_typst_note_is_found_by_its_name_too() {
        let all = files(&["Papers/Attention.typ"]);

        assert_eq!(resolve_wikilink("Monday.md", "Attention", &all).as_deref(), Some("Papers/Attention.typ"));
    }

    #[test]
    fn none_for_a_name_no_file_has() {
        assert_eq!(resolve_wikilink("Monday.md", "Ideas", &files(&["Plan.md"])), None);
    }
}

mod link_style {
    use super::*;

    #[test]
    fn a_workspace_that_isnt_a_vault_uses_markdown_links() {
        let workspace = workspace_with(&[]);

        assert!(!uses_wikilinks(workspace.path()));
    }

    #[test]
    fn an_obsidian_vault_uses_wikilinks() {
        let workspace = workspace_with(&[(".obsidian/app.json", "{}")]);

        assert!(uses_wikilinks(workspace.path()));
    }

    #[test]
    fn a_vault_without_settings_yet_uses_wikilinks() {
        let workspace = workspace_with(&[]);
        fs::create_dir(workspace.path().join(".obsidian")).unwrap();

        assert!(uses_wikilinks(workspace.path()));
    }

    #[test]
    fn unless_the_vault_says_markdown_links() {
        let workspace = workspace_with(&[(".obsidian/app.json", r#"{"useMarkdownLinks": true, "promptDelete": false}"#)]);

        assert!(!uses_wikilinks(workspace.path()));
    }
}
