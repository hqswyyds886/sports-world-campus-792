use super::{History, Run, parse_date};
use csv::{ReaderBuilder, Trim, Writer};
use std::io::Write;

pub(super) fn read(bytes: &[u8]) -> Result<History, String> {
    let mut reader = ReaderBuilder::new().trim(Trim::All).from_reader(bytes);
    let headers = reader.headers().map_err(|_| "无法读取 CSV 表头")?;
    let column = |name: &str| {
        let mut indices = headers.iter().enumerate().filter(|(_, h)| *h == name);
        let index = indices.next().map(|(i, _)| i);
        if indices.next().is_some() {
            return Err(format!("CSV 列 {name} 重复"));
        }
        Ok(index)
    };
    let distance = column("distance_m")?.ok_or("CSV 缺少 distance_m 列")?;
    let duration = column("duration_s")?.ok_or("CSV 缺少 duration_s 列")?;
    let date = column("date")?;
    let mut runs = Vec::new();
    for (i, row) in reader.records().enumerate() {
        let n = i + 1;
        let row = row.map_err(|_| format!("第 {n} 条 CSV 记录的列数或编码无效"))?;
        let day = match date.and_then(|col| row.get(col)) {
            None | Some("") => None,
            Some(text) => Some(parse_date(text).ok_or_else(|| format!("第 {n} 条记录的日期无效"))?),
        };
        runs.push(Run::new(
            n,
            day,
            row[distance].parse().ok(),
            row[duration].parse().ok(),
        )?);
    }
    Ok(History(runs))
}

impl History {
    /// Export normalized rows only; never forward extra columns such as free-form notes.
    pub fn write_csv(&self, output: impl Write) -> csv::Result<()> {
        let mut writer = Writer::from_writer(output);
        writer.write_record(["date", "distance_m", "duration_s"])?;
        for run in &self.0 {
            writer.write_record([
                run.date.map(|d| d.to_string()).unwrap_or_default(),
                run.metres.to_string(),
                run.seconds.to_string(),
            ])?;
        }
        writer.flush()?;
        Ok(())
    }
}
