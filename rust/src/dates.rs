use chrono::{DateTime, NaiveDate, TimeDelta};
use serde_json::Value;

pub fn parse_date(text: &str) -> Option<NaiveDate> {
    let date = text.parse::<NaiveDate>().ok()?;
    (text.len() == 10 && date.to_string() == text).then_some(date)
}

pub(crate) fn json_date(row: &Value, n: usize) -> Result<Option<NaiveDate>, String> {
    let invalid = || format!("第 {n} 条记录的日期无效");
    let explicit = match &row["date"] {
        Value::Null => None,
        Value::String(s) if s.trim().is_empty() => None,
        Value::String(s) => Some(parse_date(s.trim()).ok_or_else(invalid)?),
        _ => return Err(invalid()),
    };
    let start = &row["startTime"];
    if start.is_null() || start.as_str().is_some_and(|s| s.trim().is_empty()) {
        return Ok(explicit);
    }
    let timestamp = start
        .as_i64()
        .or_else(|| {
            start
                .as_f64()
                .filter(|t| t.fract() == 0.0)
                .map(|t| t as i64)
        })
        .or_else(|| start.as_str()?.trim().parse().ok())
        .ok_or_else(invalid)?;
    // Campus exports use Unix seconds or milliseconds. Keep month boundaries
    // independent of the machine's local timezone, including on CI.
    let utc = match timestamp {
        0 => return Ok(explicit),
        1..=9_999_999_999 => DateTime::from_timestamp(timestamp, 0),
        100_000_000_000..=9_999_999_999_999 => DateTime::from_timestamp_millis(timestamp),
        _ => None,
    }
    .ok_or_else(invalid)?;
    let day = (utc + TimeDelta::hours(8)).date_naive();
    if explicit.is_some_and(|d| d != day) {
        return Err(format!(
            "第 {n} 条记录的日期 date 与 startTime（UTC+08:00）不一致"
        ));
    }
    Ok(Some(day))
}
