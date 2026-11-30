//! Spec: link files, which keep a web address: `.url` (Windows's, plain text) and `.webloc` (the
//! Mac's, made by dragging a link from the browser to Finder). Clicking one opens its address in
//! the browser; the app makes `.url` ones, which open from Finder and Windows too.
//!
//! A link file can come from anywhere, so only websites and email addresses are opened from one,
//! as from a note's links (see opening_links.rs).

use std::fs;
use tempfile::TempDir;
use typei_lib::link_files::*;

fn workspace_with(file: &str, contents: impl AsRef<[u8]>) -> TempDir {
    let workspace = TempDir::new().unwrap();
    fs::write(workspace.path().join(file), contents).unwrap();
    workspace
}

fn address(file: &str, contents: impl AsRef<[u8]>) -> Result<String, String> {
    read_link(workspace_with(file, contents).path(), file)
}

mod reading {
    use super::*;

    const WEBLOC: &str = r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>URL</key><string>https://typst.app/docs?a=1&amp;b=2</string></dict></plist>"#;

    #[test]
    fn a_url_files_address() {
        assert_eq!(address("Typst.url", "[InternetShortcut]\r\nURL=https://typst.app/docs?a=1&b=2\r\n").as_deref(), Ok("https://typst.app/docs?a=1&b=2"));
    }

    #[test]
    fn among_what_else_windows_writes_in_it() {
        let file = "\u{feff}[{000214A0-0000-0000-C000-000000000046}]\r\nURL=https://wrong.example\r\n[internetshortcut]\r\nIDList=\r\nBaseURL=https://base.example\r\nurl = https://typst.app/\r\nIconIndex=1\r\n";

        assert_eq!(address("Typst.URL", file).as_deref(), Ok("https://typst.app/"));
    }

    #[test]
    fn a_webloc_files_address() {
        assert_eq!(address("Typst.webloc", WEBLOC).as_deref(), Ok("https://typst.app/docs?a=1&b=2"));
    }

    #[test]
    fn a_webloc_in_the_macs_binary_form() {
        let mut dictionary = plist::Dictionary::new();
        dictionary.insert("URL".into(), "https://typst.app/".into());
        let mut binary = vec![];
        plist::Value::Dictionary(dictionary).to_writer_binary(&mut binary).unwrap();

        assert_eq!(address("Typst.webloc", binary).as_deref(), Ok("https://typst.app/"));
    }

    #[test]
    fn a_file_without_an_address_says_so() {
        for (file, contents) in [("Typst.url", "[InternetShortcut]\n"), ("Typst.url", ""), ("Typst.webloc", "not a plist")] {
            assert_eq!(address(file, contents).unwrap_err(), format!("There's no web address in \"{file}\"."));
        }
    }

    #[test]
    fn other_kinds_of_addresses_arent_opened() {
        for url in ["file:///Applications/Calculator.app", "javascript:alert(1)", "smb://server/share"] {
            assert!(address("Trap.url", format!("[InternetShortcut]\nURL={url}\n")).is_err(), "{url}");
        }
    }

    #[test]
    fn other_files_arent_link_files() {
        assert!(address("notes.txt", "[InternetShortcut]\nURL=https://typst.app/\n").is_err());
    }

    #[test]
    fn nothing_outside_the_workspace() {
        let workspace = TempDir::new().unwrap();
        let inner = workspace.path().join("inner");
        fs::create_dir(&inner).unwrap();
        fs::write(workspace.path().join("out.url"), "[InternetShortcut]\nURL=https://typst.app/\n").unwrap();

        assert!(read_link(&inner, "../out.url").is_err());
    }
}

mod making {
    use super::*;

    #[test]
    fn a_link_is_a_url_file_with_its_address() {
        let workspace = TempDir::new().unwrap();

        assert_eq!(create_link(workspace.path(), "", "Typst", "https://typst.app/docs").as_deref(), Ok("Typst.url"));

        assert_eq!(fs::read_to_string(workspace.path().join("Typst.url")).unwrap(), "[InternetShortcut]\r\nURL=https://typst.app/docs\r\n");
        assert_eq!(read_link(workspace.path(), "Typst.url").as_deref(), Ok("https://typst.app/docs"));
    }

    #[test]
    fn in_a_folder() {
        let workspace = TempDir::new().unwrap();
        fs::create_dir(workspace.path().join("Papers")).unwrap();

        assert_eq!(create_link(workspace.path(), "Papers", "Typst", "https://typst.app").as_deref(), Ok("Papers/Typst.url"));
        assert!(workspace.path().join("Papers/Typst.url").is_file());
    }

    #[test]
    fn a_name_thats_taken_gets_a_number_and_nothing_is_overwritten() {
        let workspace = workspace_with("Typst.url", "mine");

        assert_eq!(create_link(workspace.path(), "", "Typst", "https://typst.app").as_deref(), Ok("Typst 2.url"));
        assert_eq!(fs::read_to_string(workspace.path().join("Typst.url")).unwrap(), "mine");
    }

    #[test]
    fn a_name_that_cant_be_one_is_refused() {
        let workspace = TempDir::new().unwrap();
        for name in ["", "  ", "a/b", "a\\b", ".hidden"] {
            assert!(create_link(workspace.path(), "", name, "https://typst.app").is_err(), "{name:?}");
        }
        assert_eq!(fs::read_dir(workspace.path()).unwrap().count(), 0);
    }

    #[test]
    fn an_address_that_cant_be_opened_is_refused() {
        let workspace = TempDir::new().unwrap();
        for url in ["", "typst", "file:///etc/passwd", "https://typst.app/\r\nIconFile=x"] {
            assert!(create_link(workspace.path(), "", "Typst", url).is_err(), "{url:?}");
        }
        assert_eq!(fs::read_dir(workspace.path()).unwrap().count(), 0);
    }

    #[test]
    fn nothing_outside_the_workspace() {
        let workspace = TempDir::new().unwrap();

        assert!(create_link(workspace.path(), "..", "Typst", "https://typst.app").is_err());
        assert!(create_link(workspace.path(), "Gone", "Typst", "https://typst.app").is_err());
    }
}
