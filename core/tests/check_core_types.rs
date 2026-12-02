//! Контракт CLI `node scripts/check-core-types.mjs`.

use std::fs;
use std::path::PathBuf;
use std::process::{Command, Output};

fn workspace_root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .expect("корень workspace")
        .to_path_buf()
}

fn generated_path() -> PathBuf {
    workspace_root().join("client/packages/core/src/generated/core.ts")
}

fn run_check() -> Output {
    Command::new("node")
        .arg("scripts/check-core-types.mjs")
        .current_dir(workspace_root())
        .output()
        .expect("node должен быть установлен")
}

struct RestoreFile {
    path: PathBuf,
    contents: String,
}

impl Drop for RestoreFile {
    fn drop(&mut self) {
        let _ = fs::write(&self.path, &self.contents);
    }
}

fn describe(output: &Output) -> String {
    format!(
        "код: {:?}\nstdout:\n{}\nstderr:\n{}",
        output.status.code(),
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    )
}

#[test]
fn check_core_types_accepts_fresh_file_and_rejects_stale_one() {
    let script = workspace_root().join("scripts/check-core-types.mjs");
    assert!(script.is_file(), "нет скрипта {}", script.display());

    let generated = generated_path();
    let original = fs::read_to_string(&generated)
        .unwrap_or_else(|error| panic!("нет {}: {error}", generated.display()));

    let fresh = run_check();
    assert!(
        fresh.status.success(),
        "check:core-types должен проходить на актуальном файле\n{}",
        describe(&fresh)
    );

    let guard = RestoreFile {
        path: generated.clone(),
        contents: original.clone(),
    };
    let stale = format!("{original}\nexport type __StaleProbe = {{ readonly value: string }};\n");
    fs::write(&generated, &stale).expect("подмена generated-файла");

    let failed = run_check();
    assert!(
        !failed.status.success(),
        "check:core-types должен падать на устаревшем файле\n{}",
        describe(&failed)
    );

    drop(guard);
    let restored = fs::read_to_string(&generated).expect("восстановленный generated-файл");
    assert_eq!(restored, original, "проверка должна вернуть исходный файл");
}
