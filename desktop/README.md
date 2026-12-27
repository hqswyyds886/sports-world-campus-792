# 运动世界 0.4.1 · 日落山脊

独立的离线跑步日志，支持 Windows x64 桌面端和单文件网页版。不需要账号或网络，不连接校园服务。演示记录为虚构数据，汇总不代表官方成绩。

## 使用

解压 Windows 预览包后打开 `stride-campus.exe`，系统需有 WebView2 运行时。或直接在支持本地存储的现代浏览器中打开 `index.html`。

1. 总览可切换统计范围、里程、配速和时长。每个点代表一个有记录的跑步日；没有日期的记录只计入全部时间。点击数据点或日历上的日期查看详情。
2. 点击学期目标右侧的编辑按钮设置里程与起止日期，包含首尾两天。目标独立于总览的时间选择。
3. 导入 UTF-8 JSON 或 CSV，最多 16 MiB、50,000 条。CSV 表头为 `date,distance_m,duration_s`，日期格式 `YYYY-MM-DD`，距离单位米，时长为整数秒。可在导入窗口下载示例。旧版 JSON 的 `startTime` 按 UTC+08:00 转日期。
4. 首次导入会替换演示记录。合并时，日期非空且日期、米数、秒数均相同的记录按次数一对一匹配，默认跳过匹配项。可逐条勾选或全部保留。文件内的相同项只提示，不自动删除。无日期记录始终保留，反复导入会重复计数。替换前建议在数据管理中导出全部 CSV。
5. JSON 中 `date` 与 `startTime` 必须对应同一个北京时间开始日。若 `totalDis` 与 `distance` 或 `totalTime` 与 `costTime` 同时提供了不同的有效数值，导入会停止并提示记录序号。请先核对来源和单位，尤其是移动时长与总时长的区别。缺失、空白和零视为未提供。

里程先按米汇总，再按 10 米四舍五入显示。详情可核对原始米数，CSV 保留导入时的数值。目标是否达成、配速和去重均不依赖显示的两位小数。新校验仅针对重新导入的文件，不能恢复旧版本导入时已舍弃的字段。

趋势图按首末运动日之间的实际天数定位，同日配速按总秒数除以总公里数计算。连线仅表示趋势，不为缺失日期填入里程。超过 400 个运动日时，只简化绘图路径，保留每个时间段的高低点；统计和详情仍使用全部记录。45 个运动日起，可聚焦图中圆点，用方向键逐日切换、Home/End 跳转首尾、回车打开详情。

Windows 使用 `%LOCALAPPDATA%\app.stride.campus\running.sqlite3` 保存记录和目标。网页版使用当前浏览器的本地存储，移动文件或清除浏览器数据可能令记录不可用。两个版本不自动同步，可用 CSV 迁移记录。CSV 只导出日期、距离和时长，不包含目标或原文件中的其他字段。存储未加密，勿在共享设备留存个人记录。

## 源码构建

保留 `desktop/` 与 `rust/` 的同级目录关系。在 Windows x64 上安装 Node.js 22.12+、Rust stable MSVC、Visual Studio C++ 构建工具和 WebView2。在 `desktop/` 中运行：

```powershell
npm ci
npm run desktop
cargo test --release --locked --manifest-path src-tauri/Cargo.toml
npm test
```

`npm run desktop` 产物在 `src-tauri/target/release/stride-campus.exe`。`npm run portable` 生成 `../dist/portable/index.html`。`npm test` 重建单文件并通过 Edge 做端到端回归。开发时用 `npm run dev` 预览浏览器模式。桌面端从本地 `run-history` crate 读取运动文件，网页版使用 TypeScript 和 Papa Parse 独立解析。

Rust 桌面端和网页端共用 `tests/merge-cases.json` 核对匹配规则。`npm test` 还会用虚构的 50,000 个运动日检查图表和键盘访问。

本版本在 Windows 上测试。未签名、未打包安装程序。原画和程序依照仓库 MIT 许可提供；前端组件及字体许可见 `THIRD-PARTY.txt`。
