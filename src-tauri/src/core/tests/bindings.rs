//! Тесты привязок `tauri-specta` и таблицы команд контракта.

use std::fs;
use std::time::{SystemTime, UNIX_EPOCH};

use crate::core::commands::COMMANDS;
use crate::core::dto::CoreChannel;
use crate::core::{export_bindings_to, generated_bindings_path};

/// Команды и аргументы из `CORE_COMMANDS` и `CoreTransport`.
const CONTRACT: &[(&str, &[&str])] = &[
    ("core_discover", &["server"]),
    ("core_login", &["baseUrl", "request"]),
    ("core_login_flows", &["baseUrl"]),
    ("core_restore", &["session"]),
    ("core_start", &[]),
    ("core_stop", &[]),
    ("core_retry_sync", &[]),
    ("core_logout", &[]),
    ("core_room_list", &[]),
    ("core_room", &["roomId"]),
    ("core_timeline", &["roomId"]),
    ("core_paginate_backward", &["roomId", "limit"]),
    ("core_subscribe", &["channel", "args", "stream"]),
    ("core_unsubscribe", &["channel", "args"]),
];

#[test]
fn command_names_match_core_commands_order() {
    let names: Vec<&str> = COMMANDS.iter().map(|command| command.name).collect();
    let expected: Vec<&str> = CONTRACT.iter().map(|(name, _)| *name).collect();

    assert_eq!(names, expected);
}

#[test]
fn command_arguments_match_transport_contract() {
    assert_eq!(COMMANDS.len(), CONTRACT.len());

    for (command, (name, args)) in COMMANDS.iter().zip(CONTRACT) {
        assert_eq!(command.name, *name);
        assert_eq!(
            command.args, *args,
            "аргументы команды {} расходятся с контрактом",
            command.name
        );
    }
}

#[test]
fn generated_path_points_to_core_tauri_package() {
    let path = generated_bindings_path();

    assert!(
        path.ends_with("client/packages/core-tauri/src/generated/commands.ts"),
        "привязки должны лежать в core-tauri: {}",
        path.display()
    );
}

#[test]
fn bindings_export_matches_committed_file() {
    let unique = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .expect("системное время доступно")
        .as_nanos();
    let temporary = std::env::temp_dir().join(format!(
        "harrier-core-commands-{}-{unique}.ts",
        std::process::id()
    ));

    export_bindings_to(&temporary).expect("экспорт привязок команд должен пройти");

    let generated = fs::read_to_string(&temporary).expect("экспорт должен создать файл");
    let _ = fs::remove_file(&temporary);

    for command in COMMANDS {
        assert!(
            generated.contains(&format!("\"{}\"", command.name)),
            "привязки не содержат команду {}",
            command.name
        );
    }

    for channel in CoreChannel::all() {
        assert!(
            generated.contains(&format!("\"{}\"", channel.name())),
            "привязки не содержат канал {}",
            channel.name()
        );
    }

    assert!(
        generated.contains("Channel<"),
        "привязки должны описывать потоковый аргумент Channel"
    );

    let committed_path = generated_bindings_path();
    let committed = fs::read_to_string(&committed_path).unwrap_or_else(|error| {
        panic!(
            "нет файла привязок {}: {error}. Запустите экспорт привязок.",
            committed_path.display()
        )
    });

    assert_eq!(
        generated,
        committed,
        "файл привязок расходится с Rust. Обновите {}.",
        committed_path.display()
    );
}
