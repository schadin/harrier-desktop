//! Экспорт привязок Tauri-команд в TypeScript.
//!
//! Без аргумента пишет файл в `client/packages/core-tauri/src/generated/`.
//! С аргументом пишет по этому пути: так `check:core-types` сравнивает
//! результат с файлом из репозитория.

fn main() {
    let target = std::env::args_os().nth(1).map(std::path::PathBuf::from);

    let result = match target {
        Some(path) => app_lib::core::export_bindings_to(&path),
        None => app_lib::core::export_bindings(),
    };

    if let Err(error) = result {
        eprintln!("{error}");
        std::process::exit(1);
    }
}
