use serde_json::{Value, json};
use std::io::Write;
use std::process::{Command, Output, Stdio};

fn run(args: &[&str], input: &str) -> Output {
    let mut child = Command::new(env!("CARGO_BIN_EXE_run-history"))
        .args(args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    if !input.is_empty() {
        child
            .stdin
            .take()
            .unwrap()
            .write_all(input.as_bytes())
            .unwrap();
    }
    child.wait_with_output().unwrap()
}

fn report(input: &str) -> Value {
    let out = run(&["--json", "-"], input);
    assert!(
        out.status.success(),
        "{}",
        String::from_utf8_lossy(&out.stderr)
    );
    assert!(out.stderr.is_empty());
    serde_json::from_slice(&out.stdout).unwrap()
}

#[test]
fn rounds_half_up_and_sums_before_display() {
    let csv = format!(
        "date,distance_m,duration_s\n{}",
        "2024-02-29,10.1,3\n".repeat(100)
    );
    let out = run(&["--monthly", "--json", "-"], &csv);
    let data: Value = serde_json::from_slice(&out.stdout).unwrap();
    assert_eq!(data["total"]["distance_m"], 1010.0);
    assert_eq!(data["months"][0]["distance_m"], 1010.0);
    let out = run(&["-"], "distance_m,duration_s\n1005,300");
    assert!(String::from_utf8_lossy(&out.stdout).contains("1.01 km"));
}

#[test]
fn shared_accuracy_fixtures() {
    let cases: Value = serde_json::from_str(include_str!("accuracy-cases.json")).unwrap();
    for case in cases.as_array().unwrap() {
        let input = json!([{"distance":1234,"costTime":345,"note":"private"},case["row"]]);
        let out = run(&["--export-csv", "-"], &input.to_string());
        let expected = case["error"].as_str().unwrap();
        if expected.is_empty() {
            assert!(out.status.success(), "{}", case["name"]);
            let csv = String::from_utf8(out.stdout).unwrap();
            assert_eq!(
                csv.lines().last().unwrap().split(',').next().unwrap(),
                case["row"]["date"]
            );
            assert_eq!(report(&csv), report(&input.to_string()));
        } else {
            let err = String::from_utf8_lossy(&out.stderr);
            assert!(
                !out.status.success() && out.stdout.is_empty(),
                "{}",
                case["name"]
            );
            assert!(
                err.contains("第 2 条") && err.contains(expected) && !err.contains("private"),
                "{err}"
            );
        }
    }
}

#[test]
fn reads_example_and_weights_pace_by_distance() {
    let out = run(&["examples/history.json"], "");
    assert!(out.status.success());
    let text = String::from_utf8(out.stdout).unwrap();
    for expected in ["2 次", "4.00 km", "00:23:00", "5:45 /km"] {
        assert!(text.contains(expected), "{text}");
    }
}

#[test]
fn accepts_legacy_fields_and_excludes_personal_data() {
    let rows = json!([{"totalDis":0,"distance":"1500.5","totalTime":null,
        "costTime":"420","name":"private","location":[1,2]}]);
    for input in [
        rows.clone(),
        json!({"recordList":rows}),
        json!({"data":{"recordList":rows},"error":10000}),
    ] {
        assert_eq!(
            report(&input.to_string()),
            json!({
                "records":1, "distance_m":1500.5, "duration_s":420, "pace_s_per_km":280
            })
        );
    }
}

#[test]
fn empty_histories_have_no_pace() {
    for input in [
        "null",
        "[]",
        r#"{"recordList":null}"#,
        r#"{"recordList":[]}"#,
    ] {
        assert_eq!(
            report(input),
            json!({"records":0,"distance_m":0.0,"duration_s":0,"pace_s_per_km":null})
        );
    }
}

#[test]
fn rejects_invalid_or_incomplete_input_without_echoing_it() {
    for input in [
        "{broken",
        "{}",
        "[false]",
        r#"{"recordList":{}}"#,
        r#"[{"totalDis":-1,"totalTime":60}]"#,
        r#"[{"totalDis":1,"totalTime":1.2}]"#,
        r#"[{"totalDis":"NaN","totalTime":60}]"#,
        r#"[{"totalTime":60}]"#,
        r#"{"error":500,"data":[]}"#,
        r#"[{"totalDis":1,"totalTime":1},{"totalDis":"private"}]"#,
    ] {
        let out = run(&["--json", "-"], input);
        assert!(!out.status.success(), "{input}");
        assert!(out.stdout.is_empty());
        assert!(!out.stderr.is_empty());
        assert!(!String::from_utf8_lossy(&out.stderr).contains("private"));
    }
}

#[test]
fn usage_and_io_have_distinct_exit_codes() {
    assert!(run(&["--help"], "").status.success());
    assert_eq!(run(&[], "").status.code(), Some(2));
    assert_eq!(run(&["--bad"], "").status.code(), Some(2));
    assert_eq!(run(&["missing.json"], "").status.code(), Some(1));
}

#[test]
fn handles_windows_bom_and_rounds_across_a_minute() {
    let input = concat!("\u{feff}", r#"[{"totalDis":2000,"totalTime":719}]"#, "\r\n");
    let out = run(&["-"], input);
    assert!(out.status.success());
    assert!(String::from_utf8(out.stdout).unwrap().contains("6:00 /km"));
}

#[test]
fn rejects_overflows_without_partial_output() {
    for input in [
        r#"[{"distance":1,"costTime":18446744073709551615},{"distance":1,"costTime":1}]"#,
        r#"[{"distance":1e308,"costTime":1},{"distance":1e308,"costTime":1}]"#,
        r#"[{"distance":1e-300,"costTime":300}]"#,
    ] {
        let out = run(&["-"], input);
        assert_eq!(out.status.code(), Some(1));
        assert!(out.stdout.is_empty());
        assert!(String::from_utf8(out.stderr).unwrap().contains("超出范围"));
    }
}

#[test]
fn caps_stdin_before_json_parsing() {
    let input = " ".repeat(16 * 1024 * 1024 + 1);
    let out = run(&["-"], &input);
    assert_eq!(out.status.code(), Some(1));
    assert!(String::from_utf8(out.stderr).unwrap().contains("16 MiB"));
}

#[test]
fn converts_seconds_and_milliseconds_to_local_dates_and_roundtrips() {
    let source = r#"[{"startTime":1709222399,"totalDis":1000,"totalTime":300,"name":"private"},
        {"startTime":"1709222400000","distance":1234.5,"costTime":412,"location":[1,2]},
        {"distance":2000,"costTime":700}]"#;
    let out = run(&["--export-csv", "-"], source);
    assert!(
        out.status.success(),
        "{}",
        String::from_utf8_lossy(&out.stderr)
    );
    let csv = String::from_utf8(out.stdout).unwrap();
    assert_eq!(
        csv,
        "date,distance_m,duration_s\n2024-02-29,1000,300\n2024-03-01,1234.5,412\n,2000,700\n"
    );
    assert_eq!(report(source), report(&csv));
}

#[test]
fn range_is_inclusive_and_excludes_undated_rows() {
    let csv = "\u{feff}duration_s,distance_m,date\r\n300,1000,2024-02-28\r\n420,1200,2024-02-29\r\n320,1000,2024-03-01\r\n100,300,\r\n";
    let output = run(
        &["--from", "2024-02-29", "--json", "--to", "2024-03-01", "-"],
        csv,
    );
    assert!(output.status.success());
    assert_eq!(
        serde_json::from_slice::<Value>(&output.stdout).unwrap(),
        json!({"records":2,"duration_s":740,"distance_m":2200.0,"pace_s_per_km":336})
    );
}

#[test]
fn rejects_bad_columns_and_dates_before_exporting() {
    for input in [
        "date,distance_m\n2024-01-01,1000",
        "distance_m,duration_s,duration_s\n1000,1,2",
        "distance_m,duration_s\n1000,200\n2000,0",
        "date,distance_m,duration_s\n2023-02-29,1,1",
        "date,distance_m,duration_s\nsecret,1,1",
        "distance_m,duration_s\n1000,100,123",
        r#"[{"date":"2024-13-01","distance":1000,"costTime":300}]"#,
    ] {
        let out = run(&["--export-csv", "-"], input);
        assert_eq!(out.status.code(), Some(1), "{input}");
        assert!(out.stdout.is_empty());
        assert!(!String::from_utf8_lossy(&out.stderr).contains("secret"));
    }
}

#[test]
fn monthly_totals_are_sorted_and_include_undated_records() {
    let out = run(&["--json", "--monthly", "examples/history.csv"], "");
    assert!(out.status.success());
    let data: Value = serde_json::from_slice(&out.stdout).unwrap();
    assert_eq!(
        data,
        json!({
            "total":{"records":5,"distance_m":21810.0,"duration_s":7625,"pace_s_per_km":350},
            "months":[
                {"month":"2024-02","records":2,"distance_m":11010.0,"duration_s":3845,"pace_s_per_km":349},
                {"month":"2024-03","records":2,"distance_m":7700.0,"duration_s":2460,"pace_s_per_km":319},
                {"month":null,"records":1,"distance_m":3100.0,"duration_s":1320,"pace_s_per_km":426}
            ]
        })
    );
}

#[test]
fn file_export_never_clobbers_and_can_be_read_back() {
    let path = std::env::temp_dir().join(format!("run-history-{}-月报.csv", std::process::id()));
    let name = path.to_str().unwrap();
    let args = ["--export-csv", "--output", name, "-"];
    assert_eq!(run(&args, "[false]").status.code(), Some(1));
    assert!(!path.exists());
    let out = run(&args, include_str!("../examples/history.csv"));
    assert!(out.status.success());
    assert!(out.stdout.is_empty());
    assert_eq!(run(&args, "[]").status.code(), Some(1));
    let content = std::fs::read_to_string(&path).unwrap();
    std::fs::remove_file(&path).unwrap();
    assert!(!content.contains("notes"));
    assert_eq!(
        report(&content),
        report(include_str!("../examples/history.csv"))
    );
}

#[test]
fn empty_range_exports_a_reusable_header() {
    let output = run(
        &[
            "--export-csv",
            "--from",
            "2025-01-01",
            "examples/history.csv",
        ],
        "",
    );
    assert!(output.status.success());
    let csv = String::from_utf8(output.stdout).unwrap();
    assert_eq!(csv, "date,distance_m,duration_s\n");
    assert_eq!(report(&csv), report("[]"));
}

#[test]
fn invalid_options_are_usage_errors() {
    for args in [
        &["--from", "2023-02-29", "-"][..],
        &["--from", "2024-02-01", "--to", "2024-01-01", "-"],
        &["--json", "--export-csv", "-"],
        &["--monthly", "--export-csv", "-"],
        &["--output", "--json", "-"],
    ] {
        assert_eq!(run(args, "").status.code(), Some(2));
    }
}
