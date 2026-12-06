//! Экспорт TypeScript-типов из Rust DTO.

use std::borrow::Cow;
use std::fs;
use std::path::Path;

use specta::datatype::{DataType, Fields, NamedFields};
use specta::markers::SERIALIZE_OMISSION_MARKER;
use specta::{Format, FormatError, Types};
use specta_typescript::Typescript;

use crate::error::CoreError;
use crate::json::JsonValue;
use crate::views::{
    IdentityProviderView, LoginFlowView, LoginFlowsView, LoginResponseView, MessageAttachmentKind,
    MessageAttachmentView, MessageContentView, ReactionCountView, ReactionEventView,
    RoomSummaryView, RoomView, ServerDiscoveryView, SessionView, SyncView, TimelineItem,
    TimelineRelationView, TimelineView,
};

/// Заголовок generated-файла. Текст постоянный, чтобы генерация была детерминированной.
const HEADER: &str = "// Сгенерировано из Rust DTO harrier-core. Не правьте файл вручную.";

/// Формат serde с точной формой optional полей контракта.
///
/// `specta_serde` оставляет `Option<T>` в типе поля. Поле с `skip_serializing_if`
/// никогда не выходит в JSON как `null`, поэтому тип поля остаётся `T`.
struct CoreFormat;

impl Format for CoreFormat {
    fn map_types(&self, types: &Types) -> Result<Cow<'_, Types>, FormatError> {
        let mut mapped = match specta_serde::Format.map_types(types)? {
            Cow::Borrowed(types) => types.clone(),
            Cow::Owned(types) => types,
        };

        mapped.iter_mut(|named| {
            if let Some(ty) = named.ty.take() {
                named.ty = Some(strip_omitted_nullable(ty));
            }
        });

        Ok(Cow::Owned(mapped))
    }

    fn map_type(
        &self,
        _types: &Types,
        datatype: &DataType,
    ) -> Result<Cow<'_, DataType>, FormatError> {
        Ok(Cow::Owned(datatype.clone()))
    }
}

/// Убирает `null` у полей, которые serde пропускает при сериализации.
fn strip_omitted_nullable(datatype: DataType) -> DataType {
    match datatype {
        DataType::Struct(mut value) => {
            if let Fields::Named(named) = &mut value.fields {
                strip_fields(named);
            }
            DataType::Struct(value)
        }
        DataType::Enum(mut value) => {
            for (_, variant) in &mut value.variants {
                if let Fields::Named(named) = &mut variant.fields {
                    strip_fields(named);
                }
            }
            DataType::Enum(value)
        }
        DataType::Intersection(parts) => {
            DataType::Intersection(parts.into_iter().map(strip_omitted_nullable).collect())
        }
        DataType::Nullable(inner) => DataType::Nullable(Box::new(strip_omitted_nullable(*inner))),
        other => other,
    }
}

fn strip_fields(named: &mut NamedFields) {
    for (_, field) in &mut named.fields {
        let omitted = field.optional && field.attributes.contains_key(SERIALIZE_OMISSION_MARKER);

        if omitted {
            if let Some(DataType::Nullable(inner)) = &field.ty {
                field.ty = Some((**inner).clone());
            }
        }

        if let Some(ty) = field.ty.take() {
            field.ty = Some(strip_omitted_nullable(ty));
        }
    }
}

/// Записывает TypeScript-типы DTO в файл.
pub fn export_typescript(path: &Path) -> Result<(), String> {
    let source = generate_typescript()?;

    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)
                .map_err(|error| format!("нет каталога {}: {error}", parent.display()))?;
        }
    }

    fs::write(path, source).map_err(|error| format!("нет файла {}: {error}", path.display()))
}

/// Собирает TypeScript-типы DTO фазы 1 в одну строку.
pub fn generate_typescript() -> Result<String, String> {
    let types = Types::default()
        .register::<JsonValue>()
        .register::<SessionView>()
        .register::<LoginResponseView>()
        .register::<LoginFlowsView>()
        .register::<LoginFlowView>()
        .register::<IdentityProviderView>()
        .register::<ServerDiscoveryView>()
        .register::<SyncView>()
        .register::<RoomSummaryView>()
        .register::<RoomView>()
        .register::<TimelineView>()
        .register::<TimelineItem>()
        .register::<TimelineRelationView>()
        .register::<MessageAttachmentKind>()
        .register::<MessageAttachmentView>()
        .register::<MessageContentView>()
        .register::<ReactionCountView>()
        .register::<ReactionEventView>()
        .register::<CoreError>();

    let exporter: Typescript = specta_typescript::Exporter::from(Typescript::default())
        .framework_prelude(HEADER)
        .into();

    exporter
        .export(&types, CoreFormat)
        .map_err(|error| format!("экспорт TypeScript завершился ошибкой: {error}"))
}
