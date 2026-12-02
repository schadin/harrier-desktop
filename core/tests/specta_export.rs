//! Экспорт TypeScript-типов из Rust DTO через specta.

use std::fs;
use std::path::PathBuf;

fn workspace_root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .expect("корень workspace")
        .to_path_buf()
}

fn committed_path() -> PathBuf {
    workspace_root().join("client/packages/core/src/generated/core.ts")
}

fn temp_path(label: &str) -> PathBuf {
    std::env::temp_dir().join(format!("harrier-core-{label}-{}.ts", std::process::id()))
}

fn contains_word(source: &str, word: &str) -> bool {
    source.match_indices(word).any(|(index, _)| {
        let before = source[..index].chars().next_back();
        let after = source[index + word.len()..].chars().next();
        let is_identifier = |value: Option<char>| {
            value.is_some_and(|character| character.is_alphanumeric() || character == '_')
        };
        !is_identifier(before) && !is_identifier(after)
    })
}

fn assert_clean_typescript(source: &str) {
    for forbidden in ["any", "Blob", "ArrayBuffer"] {
        assert!(
            !contains_word(source, forbidden),
            "generated-файл содержит запрещённый тип {forbidden}"
        );
    }
}

#[test]
fn exports_phase_one_dtos_to_typescript() {
    let output = temp_path("export");
    harrier_core::exports::export_typescript(&output)
        .expect("экспорт TypeScript-типов должен завершиться");

    let source = fs::read_to_string(&output)
        .unwrap_or_else(|error| panic!("нет {}: {error}", output.display()));
    assert!(!source.trim().is_empty(), "generated-файл пуст");

    for name in [
        "JsonValue",
        "SessionView",
        "LoginResponseView",
        "ServerDiscoveryView",
        "SyncView",
        "RoomSummaryView",
        "RoomView",
        "TimelineView",
        "TimelineItem",
        "CoreError",
    ] {
        assert!(source.contains(name), "в generated-файле нет типа {name}");
    }

    assert_clean_typescript(&source);
    let _ = fs::remove_file(&output);
}

#[test]
fn export_is_stable_across_runs() {
    let first = temp_path("stable-first");
    let second = temp_path("stable-second");
    harrier_core::exports::export_typescript(&first).expect("первый экспорт");
    harrier_core::exports::export_typescript(&second).expect("второй экспорт");

    let first_source = fs::read_to_string(&first).expect("первый generated-файл");
    let second_source = fs::read_to_string(&second).expect("второй generated-файл");
    assert_eq!(
        first_source, second_source,
        "повторная генерация должна давать тот же файл"
    );

    let _ = fs::remove_file(&first);
    let _ = fs::remove_file(&second);
}

#[test]
fn committed_typescript_matches_generated_output() {
    let output = temp_path("committed");
    harrier_core::exports::export_typescript(&output).expect("экспорт TypeScript-типов");

    let generated = fs::read_to_string(&output).expect("свежий generated-файл");
    let committed_path = committed_path();
    let committed = fs::read_to_string(&committed_path)
        .unwrap_or_else(|error| panic!("нет файла {}: {error}", committed_path.display()));
    assert_eq!(
        committed, generated,
        "закоммиченный generated-файл устарел: запустите generate:core-types"
    );

    assert_clean_typescript(&committed);
    let _ = fs::remove_file(&output);
}
