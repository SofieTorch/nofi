//! Link files, which keep a web address (see tests/link_files.rs): `.url` (Windows's, plain text,
//! which Macs open too) and `.webloc` (the Mac's). Both are read; the app makes `.url` ones.

use crate::external::checked_url;
use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::path::Path;

/// The address in a link file (its path relative to the workspace), if it's one that may be opened.
pub fn read_link(workspace: &Path, file: &str) -> Result<String, String> {
    let path = crate::external::checked_file(workspace, file)?;
    let contents = fs::read(path).map_err(|e| e.to_string())?;
    let address = match file.rsplit_once('.').map(|(_, extension)| extension.to_lowercase()).as_deref() {
        Some("url") => in_shortcut(&String::from_utf8_lossy(&contents)),
        Some("webloc") => in_webloc(&contents),
        _ => None,
    };
    let name = file.rsplit('/').next().unwrap_or(file);
    let address = address.filter(|a| !a.is_empty()).ok_or_else(|| format!("There's no web address in \"{name}\"."))?;
    checked_url(&address).map_err(|_| format!("\"{address}\" isn't a web address, so it wasn't opened."))
}

/// A `.url` file's address: `URL=…` under `[InternetShortcut]` (other sections may have one too).
fn in_shortcut(text: &str) -> Option<String> {
    let mut in_section = false;
    for line in text.trim_start_matches('\u{feff}').lines() {
        let line = line.trim();
        if line.starts_with('[') {
            in_section = line.eq_ignore_ascii_case("[InternetShortcut]");
        } else if in_section
            && let Some((key, value)) = line.split_once('=')
            && key.trim().eq_ignore_ascii_case("URL")
        {
            return Some(value.trim().to_string());
        }
    }
    None
}

/// A `.webloc` file's address: a property list (XML or binary) with a `URL`.
fn in_webloc(contents: &[u8]) -> Option<String> {
    let list = plist::Value::from_reader(io::Cursor::new(contents)).ok()?;
    Some(list.as_dictionary()?.get("URL")?.as_string()?.trim().to_string())
}

/// Makes a `.url` file in a folder of the workspace ("" for its top), and returns its path. If its
/// name is taken, it gets a number ("Typst 2").
pub fn create_link(workspace: &Path, folder: &str, name: &str, address: &str) -> Result<String, String> {
    let address = checked_url(address).map_err(|_| format!("\"{address}\" isn't a web address."))?;
    let name = name.trim();
    if name.is_empty() {
        return Err("A link needs a name.".into());
    }
    if name.contains(['/', '\\']) {
        return Err("A link's name can't contain / or \\.".into());
    }
    if name.starts_with('.') {
        return Err("A link's name can't start with a dot.".into());
    }
    let place = if folder.is_empty() { Some(workspace.to_path_buf()) } else { crate::notes::inside(workspace, folder) };
    let place = place.filter(|p| p.is_dir()).ok_or("That folder isn't there anymore.")?;
    for number in 1.. {
        let file_name = if number == 1 { format!("{name}.url") } else { format!("{name} {number}.url") };
        // `create_new` fails instead of overwriting.
        match OpenOptions::new().write(true).create_new(true).open(place.join(&file_name)) {
            Ok(mut file) => {
                file.write_all(format!("[InternetShortcut]\r\nURL={address}\r\n").as_bytes()).map_err(|e| e.to_string())?;
                return Ok(if folder.is_empty() { file_name } else { format!("{folder}/{file_name}") });
            }
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e.to_string()),
        }
    }
    unreachable!("there is always a free number")
}
