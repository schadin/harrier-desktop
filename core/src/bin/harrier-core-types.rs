//! Записывает TypeScript-типы DTO в путь из первого аргумента.

use std::path::PathBuf;

fn main() -> Result<(), String> {
    let path = std::env::args_os()
        .nth(1)
        .map(PathBuf::from)
        .ok_or_else(|| "укажите путь к выходному файлу".to_string())?;

    harrier_core::exports::export_typescript(&path)
}
