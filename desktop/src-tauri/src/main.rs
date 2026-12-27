#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use run_history::History;
use rusqlite::{Connection, OptionalExtension};
use serde_json::{Value, json};
use std::{
    collections::{HashMap, HashSet},
    sync::Mutex,
};
use tauri::Manager;

type Store = Mutex<Connection>;

#[tauri::command]
fn import_runs(input: String, previous: Vec<(String, f64, u64)>) -> Result<Value, String> {
    if input.len() > 16 * 1024 * 1024 {
        return Err("文件超过 16 MiB".into());
    }
    let history = History::parse(input.as_bytes())?;
    let total = history.summary()?;
    if total.records > 50000 || previous.len() > 50000 {
        return Err("单次最多导入 50000 条记录".into());
    }
    // Exact comparisons only: rounding distances to display units loses distinct runs.
    let mut available = HashMap::new();
    for (date, m, s) in previous {
        if !date.is_empty() {
            *available.entry((date, m.to_bits(), s)).or_insert(0usize) += 1;
        }
    }
    let mut seen = HashSet::new();
    let mut matched = Vec::new();
    let mut undated = 0;
    let mut rows = Vec::with_capacity(total.records);
    for (i, (day, m, s)) in history.rows().enumerate() {
        let date = day.map(|d| d.to_string()).unwrap_or_default();
        rows.push(json!({"date":date,"m":m,"s":s}));
        let key = (date, m.to_bits(), s);
        if day.is_none() {
            undated += 1;
        } else if let Some(n) = available.get_mut(&key).filter(|n| **n > 0) {
            *n -= 1;
            matched.push(i);
        }
        seen.insert(key);
    }
    Ok(
        json!({"rows":rows,"matched":matched,"undated":undated,"within":total.records-seen.len(),"distance":total.distance_m,"duration":total.duration_s}),
    )
}

fn init(connection: &Connection) -> rusqlite::Result<()> {
    connection.execute_batch("CREATE TABLE IF NOT EXISTS journal (id INTEGER PRIMARY KEY CHECK(id=1), snapshot TEXT NOT NULL);")
}

fn read(connection: &Connection) -> rusqlite::Result<Option<String>> {
    connection
        .query_row("SELECT snapshot FROM journal WHERE id=1", [], |row| {
            row.get(0)
        })
        .optional()
}

fn write(connection: &Connection, snapshot: &str) -> rusqlite::Result<usize> {
    // Replace the whole local journal atomically, including its goal settings.
    connection.execute("INSERT INTO journal VALUES(1, ?1) ON CONFLICT(id) DO UPDATE SET snapshot=excluded.snapshot", [snapshot])
}

#[tauri::command]
fn load_journal(store: tauri::State<Store>) -> Result<Option<String>, String> {
    let db = store.lock().map_err(|_| "数据库忙")?;
    read(&db).map_err(|_| "无法读取本地记录".into())
}

#[tauri::command]
fn save_journal(store: tauri::State<Store>, snapshot: String) -> Result<(), String> {
    let db = store.lock().map_err(|_| "数据库忙")?;
    write(&db, &snapshot)
        .map(|_| ())
        .map_err(|_| "本地保存失败，请检查磁盘空间".into())
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let folder = app.path().app_local_data_dir()?;
            std::fs::create_dir_all(&folder)?;
            let db = Connection::open(folder.join("running.sqlite3"))?;
            init(&db)?;
            app.manage(Mutex::new(db));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            import_runs,
            load_journal,
            save_journal
        ])
        .run(tauri::generate_context!())
        .expect("桌面窗口启动失败");
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn shared_merge_cases() {
        let cases: Value =
            serde_json::from_str(include_str!("../../tests/merge-cases.json")).unwrap();
        for case in cases.as_array().unwrap() {
            let old = case["old"]
                .as_array()
                .unwrap()
                .iter()
                .map(|r| {
                    (
                        r["date"].as_str().unwrap().to_owned(),
                        r["m"].as_f64().unwrap(),
                        r["s"].as_u64().unwrap(),
                    )
                })
                .collect();
            let added: Vec<_> = case["added"]
                .as_array()
                .unwrap()
                .iter()
                .map(|r| json!({"date":r["date"],"distance":r["m"],"costTime":r["s"]}))
                .collect();
            let result = import_runs(json!(added).to_string(), old).unwrap();
            assert_eq!(
                result["matched"].as_array().unwrap().len() as u64,
                case["matched"],
                "{}",
                case["name"]
            );
            assert_eq!(result["undated"], case["undated"]);
            assert_eq!(result["within"], case["within"]);
        }
    }
    #[test]
    fn csv_and_json_stay_private() {
        let csv=import_runs("date,distance_m,duration_s,notes\n2026-01-01,3000,600,secret\n2026-01-10,5000,900,secret".into(), vec![]).unwrap();
        assert_eq!(csv["distance"], 8000.0);
        assert_eq!(csv["duration"], 1500);
        assert!(!csv.to_string().contains("secret"));
        let data = import_runs(
            include_str!("../../../rust/examples/history.json").into(),
            vec![],
        )
        .unwrap();
        assert_eq!(data["distance"], 4000.0);
        assert_eq!(data["rows"][0]["date"], "");
        assert!(import_runs("[false]".into(), vec![]).is_err());
    }
    #[test]
    fn persists_across_connections() {
        let file = std::env::temp_dir().join(format!(
            "stride-check-{}-{}.sqlite",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let data = import_runs(
            include_str!("../../../rust/examples/history.csv").into(),
            vec![],
        )
        .unwrap()
        .to_string();
        {
            let db = Connection::open(&file).unwrap();
            init(&db).unwrap();
            assert_eq!(read(&db).unwrap(), None);
            write(&db, "{}").unwrap();
            write(&db, &data).unwrap();
        }
        assert_eq!(read(&Connection::open(&file).unwrap()).unwrap(), Some(data));
        std::fs::remove_file(file).unwrap();
    }
}
