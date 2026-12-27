//! Read-only summaries of local running history. Distances are metres, times are seconds.

mod dates;
mod table;

use chrono::{Datelike, NaiveDate};
pub use dates::parse_date;
use serde_json::Value;
use std::collections::BTreeMap;

struct Run {
    date: Option<NaiveDate>,
    metres: f64,
    seconds: u64,
}

impl Run {
    fn new(
        n: usize,
        date: Option<NaiveDate>,
        metres: Option<f64>,
        seconds: Option<u64>,
    ) -> Result<Self, String> {
        let metres = metres
            .filter(|m| m.is_finite() && *m > 0.0)
            .ok_or_else(|| format!("第 {n} 条记录的里程必须为正数（米）"))?;
        let seconds = seconds
            .filter(|s| *s > 0)
            .ok_or_else(|| format!("第 {n} 条记录的时长必须为正整数（秒）"))?;
        Ok(Self {
            date,
            metres,
            seconds,
        })
    }
}

pub struct History(Vec<Run>);

#[derive(Debug, PartialEq)]
pub struct Summary {
    pub records: usize,
    pub distance_m: f64,
    pub duration_s: u64,
    pub pace_s_per_km: Option<u64>,
}

fn records(root: &Value) -> Result<&[Value], String> {
    let data = match root.get("error") {
        Some(code) if code.as_u64() != Some(10000) => return Err("无法统计失败响应".into()),
        Some(_) => root.get("data").ok_or("缺少 data 字段")?,
        None => root,
    };
    match data.get("recordList").unwrap_or(data) {
        Value::Null => Ok(&[]),
        Value::Array(rows) => Ok(rows),
        _ => Err("历史记录应为数组或含 recordList 的对象".into()),
    }
}

// Empty and zero fields in older exports are placeholders, not measurements.
fn measurement<T: PartialEq + Copy + Default>(
    row: &Value,
    n: usize,
    keys: [&str; 2],
    label: &str,
    parse: impl Fn(&Value) -> Option<T>,
) -> Result<Option<T>, String> {
    let mut chosen = None;
    for key in keys {
        let v = &row[key];
        if v.is_null() || v.as_str().is_some_and(|s| s.trim().is_empty()) {
            continue;
        }
        let number = parse(v).ok_or_else(|| format!("第 {n} 条记录的{label}字段 {key} 无效"))?;
        if number == T::default() {
            continue;
        }
        if chosen.is_some_and(|old| old != number) {
            return Err(format!(
                "第 {n} 条记录的{label}字段 {} 与 {} 不一致",
                keys[0], keys[1]
            ));
        }
        chosen = Some(number);
    }
    Ok(chosen)
}

fn parse_json(bytes: &[u8]) -> Result<History, String> {
    let root: Value = serde_json::from_slice(bytes)
        .map_err(|e| format!("JSON 格式错误：第 {} 行，第 {} 列", e.line(), e.column()))?;
    let rows = records(&root)?;
    let mut runs = Vec::with_capacity(rows.len());
    for (index, row) in rows.iter().enumerate() {
        let n = index + 1;
        if !row.is_object() {
            return Err(format!("第 {n} 条记录不是对象"));
        }
        let metres = measurement(row, n, ["totalDis", "distance"], "里程", |v| {
            v.as_f64()
                .or_else(|| v.as_str()?.trim().parse().ok())
                .filter(|m| m.is_finite() && *m >= 0.0)
        })?;
        let seconds = measurement(row, n, ["totalTime", "costTime"], "时长", |v| {
            v.as_u64()
                .or_else(|| v.as_str()?.trim().parse().ok())
                .or_else(|| {
                    let s = v.as_f64()?;
                    (s.fract() == 0.0 && (0.0..=9007199254740991.0).contains(&s))
                        .then_some(s as u64)
                })
        })?;
        runs.push(Run::new(n, dates::json_date(row, n)?, metres, seconds)?);
    }
    Ok(History(runs))
}

#[derive(Default)]
struct Totals {
    count: usize,
    metres: f64,
    correction: f64,
    seconds: u64,
}

impl Totals {
    fn add(&mut self, run: &Run) -> Result<(), String> {
        self.seconds = self
            .seconds
            .checked_add(run.seconds)
            .ok_or("总时长超出范围")?;
        // Neumaier summation: keep low-order bits until the report is finalized.
        let sum = self.metres + run.metres;
        self.correction += if self.metres >= run.metres {
            (self.metres - sum) + run.metres
        } else {
            (run.metres - sum) + self.metres
        };
        self.metres = sum;
        self.count += 1;
        Ok(())
    }

    fn finish(self) -> Result<Summary, String> {
        let Self {
            count,
            metres,
            correction,
            seconds: duration_s,
        } = self;
        let distance_m = metres + correction;
        let pace_s_per_km = if count == 0 {
            None
        } else {
            let pace = (duration_s as f64 * 1000.0 / distance_m).round();
            if !distance_m.is_finite() || !(1.0..u64::MAX as f64).contains(&pace) {
                return Err("总里程或配速超出范围".into());
            }
            Some(pace as u64)
        };
        Ok(Summary {
            records: count,
            distance_m,
            duration_s,
            pace_s_per_km,
        })
    }
}

impl History {
    /// Normalized rows for local UI consumers, without source metadata.
    pub fn rows(&self) -> impl Iterator<Item = (Option<NaiveDate>, f64, u64)> + '_ {
        self.0.iter().map(|row| (row.date, row.metres, row.seconds))
    }

    /// Parse all rows before emitting a report or export. Ignore personal metadata.
    pub fn parse(bytes: &[u8]) -> Result<Self, String> {
        let bytes = bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(bytes);
        let trimmed = bytes.trim_ascii_start();
        if matches!(trimmed.first(), Some(b'[' | b'{')) || trimmed.trim_ascii_end() == b"null" {
            parse_json(bytes)
        } else {
            table::read(bytes)
        }
    }

    /// Bounds are inclusive. Undated rows only match an unrestricted query.
    pub fn filter_dates(&mut self, from: Option<NaiveDate>, to: Option<NaiveDate>) {
        if from.is_some() || to.is_some() {
            self.0.retain(|row| {
                row.date
                    .is_some_and(|d| from.is_none_or(|x| d >= x) && to.is_none_or(|x| d <= x))
            });
        }
    }

    pub fn summary(&self) -> Result<Summary, String> {
        let mut total = Totals::default();
        for run in &self.0 {
            total.add(run)?;
        }
        total.finish()
    }

    /// Months in ascending order; a final None represents unknown dates.
    pub fn monthly(&self) -> Result<Vec<(Option<String>, Summary)>, String> {
        let mut months = BTreeMap::<_, Totals>::new();
        let mut unknown = Totals::default();
        for run in &self.0 {
            match run.date {
                Some(d) => months.entry((d.year(), d.month())).or_default().add(run)?,
                None => unknown.add(run)?,
            }
        }
        let mut groups = Vec::new();
        for ((year, month), totals) in months {
            groups.push((Some(format!("{year:04}-{month:02}")), totals.finish()?));
        }
        if unknown.count > 0 {
            groups.push((None, unknown.finish()?));
        }
        Ok(groups)
    }
}

pub fn summarize(bytes: &[u8]) -> Result<Summary, String> {
    History::parse(bytes)?.summary()
}
