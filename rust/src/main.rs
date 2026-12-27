use chrono::NaiveDate;
use run_history::{History, Summary, parse_date};
use serde_json::{Value, json};
use std::env;
use std::ffi::OsString;
use std::fs::File;
use std::io::{self, Read, Write};
use std::process::ExitCode;

const USAGE: &str = "用法：run-history [选项] <文件路径 | ->
自动读取 UTF-8 JSON 或 CSV，- 表示标准输入。
  --monthly                 按月汇总，另列日期未知的记录
  --from 日期  --to 日期     可单独使用，含首尾日，格式 YYYY-MM-DD
  --json                    输出 JSON 报告
  --export-csv              输出 CSV 明细，不与 --monthly 或 --json 同用
  --output 路径              新建 UTF-8 输出文件，不覆盖已有文件";
const MAX_BYTES: u64 = 16 * 1024 * 1024;

#[derive(Default)]
struct Options {
    from: Option<NaiveDate>,
    to: Option<NaiveDate>,
    monthly: bool,
    json: bool,
    csv: bool,
    output: Option<OsString>,
}

fn options(mut args: impl Iterator<Item = OsString>) -> Option<(Options, OsString)> {
    let mut opts = Options::default();
    let mut input = None;
    while let Some(arg) = args.next() {
        match arg.to_str() {
            Some("--json") if !opts.json => opts.json = true,
            Some("--monthly") if !opts.monthly => opts.monthly = true,
            Some("--export-csv") if !opts.csv => opts.csv = true,
            Some("--from") if opts.from.is_none() => {
                opts.from = Some(parse_date(args.next()?.to_str()?)?)
            }
            Some("--to") if opts.to.is_none() => {
                opts.to = Some(parse_date(args.next()?.to_str()?)?)
            }
            Some("--output") if opts.output.is_none() => {
                let path = args.next()?;
                if path.is_empty() || path.to_string_lossy().starts_with('-') {
                    return None;
                }
                opts.output = Some(path);
            }
            Some(flag) if flag.starts_with('-') && flag != "-" => return None,
            _ if input.is_none() => input = Some(arg),
            _ => return None,
        }
    }
    if (opts.csv && (opts.json || opts.monthly))
        || opts.from.zip(opts.to).is_some_and(|(a, b)| a > b)
    {
        return None;
    }
    Some((opts, input?))
}

fn read_history(reader: impl Read) -> Result<History, String> {
    let mut bytes = Vec::new();
    reader
        .take(MAX_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| format!("读取失败：{e}"))?;
    if bytes.len() as u64 > MAX_BYTES {
        return Err("输入超过 16 MiB，请按批次统计".into());
    }
    History::parse(&bytes)
}

fn as_json(s: &Summary) -> Value {
    json!({
        "records": s.records,
        "distance_m": s.distance_m,
        "duration_s": s.duration_s,
        "pace_s_per_km": s.pace_s_per_km
    })
}

fn text(summary: &Summary) -> String {
    let pace = summary
        .pace_s_per_km
        .map(|p| format!("{}:{:02} /km", p / 60, p % 60))
        .unwrap_or_else(|| "暂无".into());
    let records = summary.records;
    let km = (summary.distance_m / 10.0).round() / 100.0;
    let duration_s = summary.duration_s;
    let (h, m, s) = (duration_s / 3600, duration_s / 60 % 60, duration_s % 60);
    format!("跑步 {records} 次\n总里程 {km:.2} km\n总时长 {h:02}:{m:02}:{s:02}\n平均配速 {pace}")
}

fn report(history: &History, opts: &Options) -> Result<String, String> {
    let total = history.summary()?;
    if !opts.monthly {
        return Ok(if opts.json {
            as_json(&total).to_string()
        } else {
            text(&total)
        });
    }
    let groups = history.monthly()?;
    if opts.json {
        let months: Vec<_> = groups
            .iter()
            .map(|(month, summary)| {
                let mut item = as_json(summary);
                item["month"] = json!(month);
                item
            })
            .collect();
        return Ok(json!({"total":as_json(&total),"months":months}).to_string());
    }
    let mut result = text(&total);
    for (month, summary) in groups {
        let label = month.as_deref().unwrap_or("日期未知");
        result.push_str(&format!(
            "\n{label}  {}",
            text(&summary).replace('\n', "  ")
        ));
    }
    Ok(result)
}

fn execute(opts: Options, path: OsString) -> Result<(), String> {
    let mut history = if path == "-" {
        read_history(io::stdin().lock())
    } else {
        File::open(path)
            .map_err(|e| format!("无法打开文件：{e}"))
            .and_then(read_history)
    }?;
    history.filter_dates(opts.from, opts.to);
    let report = if opts.csv {
        None
    } else {
        Some(report(&history, &opts)?)
    };
    let mut writer: Box<dyn Write> = match opts.output {
        Some(file) => {
            Box::new(File::create_new(file).map_err(|e| format!("无法新建输出文件：{e}"))?)
        }
        None => Box::new(io::stdout().lock()),
    };
    match report {
        Some(text) => writeln!(writer, "{text}").map_err(|e| format!("报告写入失败：{e}")),
        None => history
            .write_csv(writer)
            .map_err(|e| format!("CSV 写入失败：{e}")),
    }
}

fn main() -> ExitCode {
    let mut args = env::args_os().skip(1).peekable();
    if args.peek().is_some_and(|s| s == "--help" || s == "-h") {
        println!("{USAGE}");
        return ExitCode::SUCCESS;
    }
    let Some((opts, path)) = options(args) else {
        eprintln!("{USAGE}");
        return ExitCode::from(2);
    };
    match execute(opts, path) {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            eprintln!("错误：{message}");
            ExitCode::FAILURE
        }
    }
}
