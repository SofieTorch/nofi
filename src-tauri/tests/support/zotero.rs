//! A Zotero data folder for the tests: a library in a database like Zotero's (see
//! tests/zotero_library.rs and tests/citations.rs).
#![allow(dead_code)]

use marginalia_lib::zotero::*;
use rusqlite::{params, Connection};
use std::fs;
use std::path::Path;
use tempfile::TempDir;

/// A Zotero data folder with an empty library: the tables Zotero has, as far as they're read.
pub struct Zotero {
    pub folder: TempDir,
    pub db: Connection,
}

impl Zotero {
    pub fn new() -> Self {
        let folder = TempDir::new().unwrap();
        let db = Connection::open(folder.path().join("zotero.sqlite")).unwrap();
        db.execute_batch(
            "PRAGMA journal_mode = WAL;
             CREATE TABLE libraries (libraryID INTEGER PRIMARY KEY, type TEXT NOT NULL, editable INT NOT NULL DEFAULT 1, filesEditable INT NOT NULL DEFAULT 1);
             CREATE TABLE groups (groupID INTEGER PRIMARY KEY, libraryID INT NOT NULL UNIQUE, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', version INT NOT NULL DEFAULT 0);
             CREATE TABLE itemTypes (itemTypeID INTEGER PRIMARY KEY, typeName TEXT);
             CREATE TABLE items (itemID INTEGER PRIMARY KEY, itemTypeID INT NOT NULL, dateAdded TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, libraryID INT NOT NULL, key TEXT NOT NULL);
             CREATE TABLE fieldsCombined (fieldID INT NOT NULL PRIMARY KEY, fieldName TEXT NOT NULL, label TEXT, fieldFormatID INT, custom INT NOT NULL DEFAULT 0);
             CREATE TABLE itemDataValues (valueID INTEGER PRIMARY KEY, value UNIQUE);
             CREATE TABLE itemData (itemID INT, fieldID INT, valueID, PRIMARY KEY (itemID, fieldID));
             CREATE TABLE creators (creatorID INTEGER PRIMARY KEY, firstName TEXT, lastName TEXT, fieldMode INT);
             CREATE TABLE itemCreators (itemID INT NOT NULL, creatorID INT NOT NULL, creatorTypeID INT NOT NULL DEFAULT 1, orderIndex INT NOT NULL DEFAULT 0);
             CREATE TABLE collections (collectionID INTEGER PRIMARY KEY, collectionName TEXT NOT NULL, parentCollectionID INT DEFAULT NULL, libraryID INT NOT NULL, key TEXT NOT NULL);
             CREATE TABLE collectionItems (collectionID INT NOT NULL, itemID INT NOT NULL, orderIndex INT NOT NULL DEFAULT 0);
             CREATE TABLE itemAttachments (itemID INTEGER PRIMARY KEY, parentItemID INT, linkMode INT, contentType TEXT, path TEXT);
             CREATE TABLE deletedItems (itemID INTEGER PRIMARY KEY);
             CREATE TABLE deletedCollections (collectionID INTEGER PRIMARY KEY);
             CREATE TABLE creatorTypes (creatorTypeID INTEGER PRIMARY KEY, creatorType TEXT);
             INSERT INTO creatorTypes VALUES (1, 'author'), (2, 'editor');
             INSERT INTO libraries VALUES (1, 'user', 1, 1);
             INSERT INTO itemTypes VALUES (1, 'journalArticle'), (2, 'book'), (3, 'attachment'), (4, 'note'), (5, 'annotation');
             INSERT INTO fieldsCombined (fieldID, fieldName) VALUES (1, 'title'), (2, 'date'), (3, 'url');",
        )
        .unwrap();
        Zotero { folder, db }
    }

    pub fn path(&self) -> &Path {
        self.folder.path()
    }

    pub fn insert_item(&self, library: i64, kind: i64, key: &str) -> i64 {
        self.db.execute("INSERT INTO items (itemTypeID, libraryID, key) VALUES (?1, ?2, ?3)", params![kind, library, key]).unwrap();
        self.db.last_insert_rowid()
    }

    pub fn set_field(&self, item: i64, field: i64, value: &str) {
        self.db.execute("INSERT OR IGNORE INTO itemDataValues (value) VALUES (?1)", params![value]).unwrap();
        self.db
            .execute(
                "INSERT INTO itemData VALUES (?1, ?2, (SELECT valueID FROM itemDataValues WHERE value = ?3))",
                params![item, field, value],
            )
            .unwrap();
    }

    /// A paper in the user's library: a journal article with a title, its authors (last names, or
    /// "First Last") and a date as Zotero keeps them ("2017-06-12 June 12, 2017").
    pub fn paper(&self, key: &str, title: &str, authors: &[&str], date: &str) -> i64 {
        self.paper_in(1, key, title, authors, date)
    }

    pub fn paper_in(&self, library: i64, key: &str, title: &str, authors: &[&str], date: &str) -> i64 {
        let item = self.insert_item(library, 1, key);
        self.set_field(item, 1, title);
        if !date.is_empty() {
            self.set_field(item, 2, date);
        }
        for (n, author) in authors.iter().enumerate() {
            let (first, last) = author.rsplit_once(' ').unwrap_or(("", author));
            self.db
                .execute("INSERT INTO creators (firstName, lastName, fieldMode) VALUES (?1, ?2, 0)", params![first, last])
                .unwrap();
            let creator = self.db.last_insert_rowid();
            self.db
                .execute("INSERT INTO itemCreators (itemID, creatorID, orderIndex) VALUES (?1, ?2, ?3)", params![item, creator, n as i64])
                .unwrap();
        }
        item
    }

    /// A PDF stored in Zotero (`storage/<key>/<name>`), attached to an item (or on its own).
    pub fn stored_pdf(&self, parent: Option<i64>, key: &str, name: &str) -> i64 {
        let library: i64 = match parent {
            Some(parent) => self.db.query_row("SELECT libraryID FROM items WHERE itemID = ?1", [parent], |r| r.get(0)).unwrap(),
            None => 1,
        };
        let item = self.insert_item(library, 3, key);
        self.db
            .execute(
                "INSERT INTO itemAttachments VALUES (?1, ?2, 0, 'application/pdf', ?3)",
                params![item, parent, format!("storage:{name}")],
            )
            .unwrap();
        fs::create_dir_all(self.path().join("storage").join(key)).unwrap();
        fs::write(self.path().join("storage").join(key).join(name), format!("%PDF-1.7 {key}")).unwrap();
        item
    }

    pub fn collection(&self, key: &str, name: &str, parent: Option<i64>, items: &[i64]) -> i64 {
        self.db
            .execute(
                "INSERT INTO collections (collectionName, parentCollectionID, libraryID, key) VALUES (?1, ?2, 1, ?3)",
                params![name, parent, key],
            )
            .unwrap();
        let collection = self.db.last_insert_rowid();
        for item in items {
            self.db.execute("INSERT INTO collectionItems VALUES (?1, ?2, 0)", params![collection, item]).unwrap();
        }
        collection
    }

    pub fn group(&self, library: i64, group: i64, name: &str) {
        self.db.execute("INSERT INTO libraries VALUES (?1, 'group', 1, 1)", params![library]).unwrap();
        self.db.execute("INSERT INTO groups (groupID, libraryID, name) VALUES (?1, ?2, ?3)", params![group, library, name]).unwrap();
    }

    /// Sets a field by its name in Zotero (like `publicationTitle` or `DOI`).
    pub fn field(&self, item: i64, name: &str, value: &str) {
        self.db.execute("INSERT OR IGNORE INTO fieldsCombined (fieldID, fieldName) SELECT COALESCE(MAX(fieldID), 0) + 1, ?1 FROM fieldsCombined WHERE NOT EXISTS (SELECT 1 FROM fieldsCombined WHERE fieldName = ?1)", params![name]).unwrap();
        let field: i64 = self.db.query_row("SELECT fieldID FROM fieldsCombined WHERE fieldName = ?1", [name], |r| r.get(0)).unwrap();
        self.db.execute("DELETE FROM itemData WHERE itemID = ?1 AND fieldID = ?2", params![item, field]).unwrap();
        self.set_field(item, field, value);
    }

    /// Changes an item's type (by Zotero's name for it, like `conferencePaper`).
    pub fn kind(&self, item: i64, kind: &str) {
        self.db.execute("INSERT INTO itemTypes (typeName) SELECT ?1 WHERE NOT EXISTS (SELECT 1 FROM itemTypes WHERE typeName = ?1)", [kind]).unwrap();
        self.db.execute("UPDATE items SET itemTypeID = (SELECT itemTypeID FROM itemTypes WHERE typeName = ?2) WHERE itemID = ?1", params![item, kind]).unwrap();
    }

    /// Adds an editor (after its authors).
    pub fn editor(&self, item: i64, first: &str, last: &str) {
        self.db.execute("INSERT INTO creators (firstName, lastName, fieldMode) VALUES (?1, ?2, 0)", params![first, last]).unwrap();
        let creator = self.db.last_insert_rowid();
        self.db.execute("INSERT INTO itemCreators (itemID, creatorID, creatorTypeID, orderIndex) VALUES (?1, ?2, 2, 99)", params![item, creator]).unwrap();
    }

    /// Renames an item's first author (their last name).
    pub fn rename_first_author(&self, item: i64, last: &str) {
        self.db.execute("UPDATE creators SET lastName = ?2 WHERE creatorID = (SELECT creatorID FROM itemCreators WHERE itemID = ?1 ORDER BY orderIndex LIMIT 1)", params![item, last]).unwrap();
    }

    pub fn read(&self) -> ZoteroLibrary {
        read_library(self.path()).unwrap()
    }
}
