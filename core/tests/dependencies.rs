//! Границы crate: без Tauri, React и типов SDK в публичном API.

use std::fs;
use std::path::{Path, PathBuf};

fn crate_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
}

fn manifest() -> String {
    let path = crate_dir().join("Cargo.toml");
    fs::read_to_string(&path).unwrap_or_else(|error| panic!("нет {}: {error}", path.display()))
}

fn dependency_entry<'a>(manifest: &'a str, name: &str) -> &'a str {
    let needle = format!("{name} =");
    manifest
        .lines()
        .find(|line| line.trim_start().starts_with(&needle))
        .unwrap_or_else(|| panic!("в Cargo.toml нет зависимости {name}"))
}

fn rust_files(directory: &Path, found: &mut Vec<PathBuf>) {
    let entries = fs::read_dir(directory)
        .unwrap_or_else(|error| panic!("нет каталога {}: {error}", directory.display()));
    for entry in entries {
        let path = entry.expect("запись каталога").path();
        if path.is_dir() {
            rust_files(&path, found);
        } else if path.extension().is_some_and(|extension| extension == "rs") {
            found.push(path);
        }
    }
}

#[test]
fn matrix_sdk_versions_are_pinned() {
    let manifest = manifest();
    for name in ["matrix-sdk", "matrix-sdk-ui"] {
        let entry = dependency_entry(&manifest, name);
        assert!(
            entry.contains("\"=0.20.0\""),
            "зависимость {name} должна быть зафиксирована: {entry}"
        );
    }
}

#[test]
fn matrix_sdk_features_are_minimal() {
    let manifest = manifest();
    for name in ["matrix-sdk", "matrix-sdk-ui"] {
        let entry = dependency_entry(&manifest, name);
        assert!(
            entry.contains("default-features = false"),
            "у {name} должны быть отключены default features: {entry}"
        );
        assert!(
            entry.contains("rustls-aws-lc-rs"),
            "у {name} должен быть feature rustls-aws-lc-rs: {entry}"
        );
    }

    let lower = manifest.to_lowercase();
    for forbidden in ["e2e-encryption", "sqlite"] {
        assert!(
            !lower.contains(forbidden),
            "Cargo.toml не должен включать feature {forbidden}"
        );
    }
}

#[test]
fn crate_has_no_tauri_or_react_dependency() {
    let lower = manifest().to_lowercase();
    for forbidden in ["tauri", "react"] {
        assert!(
            !lower.contains(forbidden),
            "Cargo.toml не должен зависеть от {forbidden}"
        );
    }
}

#[test]
fn lockfile_pins_matrix_sdk() {
    let root = crate_dir()
        .parent()
        .expect("корень workspace")
        .to_path_buf();
    let lock_path = root.join("Cargo.lock");
    let lock = fs::read_to_string(&lock_path)
        .unwrap_or_else(|error| panic!("нет {}: {error}", lock_path.display()));

    for name in ["matrix-sdk", "matrix-sdk-ui"] {
        let expected = format!("name = \"{name}\"\nversion = \"0.20.0\"");
        assert!(
            lock.contains(&expected),
            "Cargo.lock должен фиксировать {name} 0.20.0"
        );
    }
}

#[test]
fn dto_modules_use_crate_json_value() {
    for name in ["json.rs", "views.rs", "error.rs"] {
        let path = crate_dir().join("src").join(name);
        let source = fs::read_to_string(&path)
            .unwrap_or_else(|error| panic!("нет {}: {error}", path.display()));
        assert!(
            !source.contains("serde_json::Value"),
            "{} не должен использовать serde_json::Value вместо JsonValue",
            path.display()
        );
    }

    let views = fs::read_to_string(crate_dir().join("src/views.rs")).expect("views.rs");
    let error = fs::read_to_string(crate_dir().join("src/error.rs")).expect("error.rs");
    assert!(
        views.contains("JsonObject") || views.contains("JsonValue"),
        "views.rs должен использовать JsonValue или JsonObject"
    );
    assert!(
        error.contains("JsonValue"),
        "error.rs должен использовать JsonValue"
    );
}

#[test]
fn source_has_no_browser_only_types() {
    let mut files = Vec::new();
    rust_files(&crate_dir().join("src"), &mut files);
    assert!(!files.is_empty(), "в core/src нет исходников Rust");

    for file in files {
        let source = fs::read_to_string(&file).expect("исходник Rust");
        for forbidden in ["Blob", "ArrayBuffer", "FileReader", "HTMLCanvasElement"] {
            assert!(
                !source.contains(forbidden),
                "{} содержит тип браузера {forbidden}",
                file.display()
            );
        }
    }
}

#[test]
fn public_api_does_not_expose_sdk_types() {
    let mut files = Vec::new();
    rust_files(&crate_dir().join("src"), &mut files);

    for file in files {
        let source = fs::read_to_string(&file).expect("исходник Rust");
        for (index, line) in source.lines().enumerate() {
            let trimmed = line.trim_start();
            if !trimmed.starts_with("pub ") {
                continue;
            }
            for forbidden in ["matrix_sdk", "matrix_sdk_ui", "tauri", "react"] {
                assert!(
                    !trimmed.contains(forbidden),
                    "{}:{}: публичный элемент раскрывает {forbidden}: {trimmed}",
                    file.display(),
                    index + 1
                );
            }
        }
    }
}
