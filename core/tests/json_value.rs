//! Рекурсивный `JsonValue`: форма без `any` и типов браузера.

use harrier_core::{JsonObject, JsonValue};
use serde_json::{json, Value};

#[test]
fn json_value_roundtrip_keeps_scalars_and_numbers() {
    let cases = [
        json!(null),
        json!(true),
        json!(false),
        json!("строка"),
        json!(42),
        json!(-7),
        json!(0.5),
    ];

    for case in cases {
        let value: JsonValue = serde_json::from_value(case.clone()).expect("значение JSON");
        assert_eq!(
            serde_json::to_value(&value).expect("сериализация JsonValue"),
            case,
            "значение {case} не прошло round-trip"
        );
    }
}

#[test]
fn json_value_roundtrip_keeps_nested_structures() {
    let expected = json!({
        "message": {
            "body": "привет",
            "flags": [1, 2, 3],
            "meta": {
                "ok": true,
                "missing": null,
                "nested": [[{ "deep": "значение" }]],
            },
        },
    });

    let value: JsonValue = serde_json::from_value(expected.clone()).expect("вложенный JSON");
    assert_eq!(
        serde_json::to_value(&value).expect("сериализация JsonValue"),
        expected
    );
}

#[test]
fn json_value_accepts_deep_recursion() {
    let mut expected = json!("конец");
    for depth in 0..32 {
        expected = json!({ "level": depth, "next": expected });
    }

    let value: JsonValue = serde_json::from_value(expected.clone()).expect("глубокий JSON");
    assert_eq!(
        serde_json::to_value(&value).expect("сериализация JsonValue"),
        expected
    );
}

#[test]
fn json_object_roundtrip_has_no_browser_types() {
    let expected = json!({
        "array": [1, "два", false],
        "object": { "unknown_key": { "value": 0.25 } },
    });

    let object: JsonObject = serde_json::from_value(expected.clone()).expect("JSON-объект");
    let through: JsonValue = JsonValue::Object(object);
    assert_eq!(
        serde_json::to_value(&through).expect("сериализация JsonValue"),
        expected
    );
}

#[test]
fn json_value_deserializes_from_text() {
    let text = r#"{"a":[1,true,null,"x"],"b":{"c":2.5}}"#;
    let value: JsonValue = serde_json::from_str(text).expect("текстовый JSON");
    let value: Value = serde_json::to_value(&value).expect("сериализация JsonValue");

    assert_eq!(
        value,
        json!({ "a": [1, true, null, "x"], "b": { "c": 2.5 } })
    );
}
