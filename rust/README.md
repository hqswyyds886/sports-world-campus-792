# run-history 0.2.1

离线查看自己的跑步历史。程序读取本地 JSON、CSV 或标准输入，不登录、不联网，不修改原始记录。报告仅统计输入文件中的数据，不代表官方成绩。

## 快速试用

在解压后的 Windows 版目录中打开 PowerShell，执行：

```powershell
.\run-history.exe examples\history.json
.\run-history.exe --json examples\history.json
.\run-history.exe --monthly examples\history.csv
```

从源码运行：在含 `Cargo.toml` 的 `rust` 目录中使用支持 2024 edition 的稳定版 Rust。首次构建需要下载依赖。

```sh
cargo run --locked -- examples/history.json
cargo run --locked -- --json examples/history.json
```

JSON 示例为两条虚构记录：1 公里用时 5 分钟，3 公里用时 18 分钟。平均配速等于总时长除以总里程，四舍五入到整秒。

```text
跑步 2 次
总里程 4.00 km
总时长 00:23:00
平均配速 5:45 /km
```

## 查月报、按学期筛选和导出

```powershell
# 按自己的学期起止日期筛选，包含首尾两天
.\run-history.exe --monthly --from 2024-02-01 --to 2024-06-30 examples\history.csv
# 将月报写入 JSON 文件
.\run-history.exe --monthly --json --output months.json examples\history.csv
# 导出明细，再读取核对
.\run-history.exe --export-csv --output runs.csv examples\history.csv
.\run-history.exe runs.csv
```

CSV 示例共 5 次、21.81 公里，其中 1 次没有日期。`--monthly` 按年月升序列出，最后单列日期未知的记录。搭配 `--json` 返回 `total` 和 `months`，未知月份用 `null` 表示。指定 `--from` 或 `--to` 后，缺少日期的记录不参与统计或导出。未匹配到记录时汇总为零，CSV 输出仅有表头。

`--export-csv` 只输出 `date,distance_m,duration_s`，保持原顺序，移除备注、身份和位置字段。它与 `--json`、`--monthly` 互斥。默认输出到终端；`--output 路径` 新建 UTF-8 文件，不覆盖现有文件。

## 数据约定

`run-history [选项] <路径或 ->`。`-` 从标准输入读取。输入为 UTF-8 JSON 或 CSV，允许 BOM，最大 16 MiB。

- CSV：以逗号分隔，必需列 `distance_m` 和 `duration_s`，可选列 `date`，列顺序不限。额外列忽略。日期格式严格为 `YYYY-MM-DD`，允许空值。
- JSON：`date` 指开始日期。`startTime`（Unix 秒或毫秒）按固定 UTC+08:00 换算，时间戳 0 表示未知。两者同时存在时须为同一天，日期或时间戳无效则拒绝整批。

- 接受数组、`{"recordList":[...]}`，以及 `{"error":10000,"data":{"recordList":[...]}}`。空数组及 `null` 视为空历史。
- JSON 记录使用 `totalDis` 或 `distance`（米，正数），以及 `totalTime` 或 `costTime`（秒，正整数）。支持数字字符串。空白、`null`、零按缺失处理；同一指标有两个非空非零值时必须相等，否则报告记录序号和冲突字段。若源文件同时给出移动时长和总时长，请核对后只提供需要统计的一项。
- 里程采用补偿求和减少小数累积误差，文本报告按 10 米四舍五入。配速和 CSV 不使用显示时取整的公里数。
- 每行计一次，不去重、不筛选运动类型。请只传入自己的跑步记录，勿合并含重叠条目的分页。
- `--json` 输出 `records`、`distance_m`、`duration_s`、`pace_s_per_km`；空历史的配速为 `null`。默认文本显示的公里数保留两位小数。
- 退出码：`0` 成功，`1` 读取或数据错误，`2` 参数错误。一条记录不完整时整批失败，不返回可能误导的部分结果。错误提示不回显原始记录。

建议把个人文件放在 `rust/private/`（已忽略），也可以使用仓库外的路径。提交问题时只提供能复现问题的虚构样例，移除身份、位置与账号信息。

## 贡献与验证

`src/lib.rs` 的 `summarize(&[u8])` 只负责解析和汇总。文件读取、输入上限与展示在 `src/main.rs`。兼容性依据是原项目的 `history/models.py`，仅迁移用户历史数据的离线读取部分。

```sh
cargo fmt --check
cargo clippy --locked --all-targets -- -D warnings
cargo test --locked
cargo build --release --locked
```

修改输入格式时请在 `tests/cli.rs` 同时补上成功及失败样例。使用 MIT 许可。
