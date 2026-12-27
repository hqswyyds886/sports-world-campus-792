# Changelog

本项目的所有重要变更都记录在这里。

格式遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，
版本号遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

## [Unreleased]

暂无。

---

## [2.0.0] - 2026-12-27

发布日志见 [docs/release-notes/v2.0.0.md](docs/release-notes/v2.0.0.md)。
本版同时收录桌面端 **运动世界 0.4.1「日落山脊」**、Rust 工具 **run-history 0.2.1**
与 **Python 协议套件 2.0.0**。

### 桌面端：运动世界 0.4.1「日落山脊」

独立的离线跑步日志，支持 Windows x64 原生窗口和单文件网页版，不需要账号或网络，
不连接校园服务。详见 [desktop/README.md](desktop/README.md)。

- Windows x64 原生窗口 + 单文件网页版；Windows 使用 SQLite，网页版使用浏览器本地存储。
- 支持 UTF-8 JSON / CSV 导入，上限 16 MiB、50,000 条；首次导入替换演示记录，合并导入支持逐条审阅与按次数一对一匹配，默认跳过匹配项。
- 严格校验：`date` 与 `startTime` 必须对应同一个北京时间开始日；`totalDis`/`distance`、`totalTime`/`costTime` 同时给出且冲突时整批拒绝并提示记录序号。
- 精度与展示：里程先按米汇总再按 10 米四舍五入显示；详情保留原始米数；配速、目标判定和去重不依赖显示取整后的公里数；修复学期目标临界值误判。
- 趋势图按首末运动日之间的实际天数定位；超过 400 个运动日只降采样绘图、保留统计原始日汇总；45 个运动日起支持键盘逐日浏览。
- 学期目标可编辑起止日期；增加无日期提示、本地快照校验与导入审阅交互。

### Rust 工具：run-history 0.2.1

独立的离线跑步历史汇总 CLI，读取本地 JSON、CSV 或标准输入，不登录、不联网、不修改原始记录。详见 [rust/README.md](rust/README.md)。

- 文本 / `--json` 输出跑步次数、总里程、总时长、平均配速。
- `--monthly` 按月汇总，支持 `--from` / `--to` 学期日期筛选（含首尾两天）。
- `--export-csv --output` 仅导出 `date,distance_m,duration_s`，移除备注、身份和位置字段；不覆盖已有文件。
- 严格输入校验：日期与时间戳一致性、重复字段冲突检查、整批失败并返回明确退出码。
- 使用补偿求和降低里程小数累计误差，文本里程按 10 米四舍五入；补充月报、筛选、导出与精度回归用例。

### Python 协议套件：2.0.0

结算报文对齐到 7.4.x 形态（`wire_profile = modern`，默认），把「字段自洽但不像真机」
的几处机器指纹补掉；原 7.3.92 报文完整保留为 `legacy`。参考实现：
[IRmsk/pace-forge](https://github.com/IRmsk/pace-forge)（7.4.20–7.4.30 脱壳核对、
真机 golden 报文与 GEE token 黄金向量）。

#### 新增

- **本地 `geeToken` 生成**（`core/geetoken.py`、`core/crypto.py`）
  - 官方提交里的 `geeToken` 不是空串，而是本地用固定 32 字节 key 做 AES-256-CBC
    得到的 `GEE\0` v5 帧：`magic(4) | ver(1) | iv(16 ASCII hex) | len(4 BE) | cipher`，
    整体 Base64。IV = `hex(random4 || sha256(plain)[:4])`，明文是固定键序的紧凑 JSON
    `{"uid":"...","uuid":"...","scene":7}`。
  - 纯 Python 补了 AES-256 密钥扩展、单块加解密与 CBC/PKCS#7，与 pace-forge
    黄金向量 `R0VFAAUxMTIyMzM0NDAxNWFiZDdmAAAAECc8nwc1mlvLNbq5fbAGXQs=` 逐字节一致。
  - 空 `geeToken` 会让服务端接收记录却把点位标成「未通过校验」，表现为轨迹干净但
    「通过点位」恒为 false；modern 档下 `sign_fields` 与 body 使用同一个新 token。
- **`originalSign` 双签名**（`running/wire.py`）
  - 与加盐 MD5 的 `signature` 同时生成：31 个签名字段跳过 `null`/`signature`/
    `originalSign`，布尔转小写，按**原始大小写敏感**键名排序，`k=v&...` 直接拼接，
    不加盐、不做 MD5。modern body 中位于 `more` 与 `signature` 之间。
- **记录级 `speed` 的真机舍入口径**（`core/pace.py::pace_wire_speed`）
  - 官方 `UploadFormatEntity.setSpeed` 先保留两位小数再 ×1000：`round_half_up(配速×100)×10`，
    结果恒为 10 的倍数（2150m/760s：旧 5891 → 新 5890）。`signature`/`originalSign`
    与 body 使用同一个新值。
- **自由跑 / 户外跑真正可用**（`running/client.py`、`running/builder.py`）
  - `sportType` 与 `runMode` 解耦：`1→runMode=1`，`4(自由跑)/6(户外跑)→runMode=2`；
    旧实现把 6 当 runMode 传。4/6 不拉围栏、不拉打卡点，轨迹围绕锚点生成。
  - modern 档自由跑 body **整个省略** `fivePointJson`（记分跑仍发完整 envelope）；
    OBS 的 `fixed_point_json` 仍是内层为空数组的 envelope。
  - 主 CLI 新增 `--mode 4|6` 与 `--center lat,lng`（自由跑锚点；不传时只读尝试取
    校区围栏首点作锚点）。策略门槛允许 0 里程/0 时长。
- **无围栏学校计分跑**（`running/client.py`、`config_loader.py`）
  - 实测账号所在学校 `runMode=1` 的 `geoFence.geoFences=[]`，围栏接口
    `geoFences=null`：服务端确实没有下发电子围栏，但计分跑仍要求经过官方打卡点。
    旧实现遇空围栏直接报「未取得电子围栏锚点」，计分跑完全走不通。
  - 现支持 `[anchor] lat/lng`（GCJ-02）或 `--center lat,lng` 指定校区锚点（命令行优先）：
    空围栏时直接用锚点调用官方点位接口 `/api/v560/get/1/distance/{最低里程}`，
    拿到 `pointsResModels` 后按点位几何规划轨迹，不向服务端伪造围栏回显
    （`geoFencesJson=[]`、envelope `runAreaId=-1`）。无锚点时明确报错，不盲猜位置。
  - 该路径同时作为自由跑/户外跑未显式给 `--center` 时的首选锚点。
- **验证码浏览器可配置**（`login/captcha.py`、`config_loader.py`）
  - `[captcha]` 新增 `chromium_path`（也支持环境变量 `CHROMIUM_PATH`），指向本机已装的
    `msedge.exe`/`chrome.exe` 即可作为 Playwright 的 `executablePath`，无需下载与
    npm 包版本匹配的 Chromium。本次真实登录即用系统 Edge 通过极验。

#### 变更

- **modern body 严格对齐官方 47 字段**（`running/builder.py`）
  - 字段与顺序：`address, allLocJson, avgPower, avgStepFreq, calorie, complete,
    errorCode, faceCheck, fivePointJson, geeToken, getPrize, goalId, prizeName,
    isUpload, latitude, longitude, maxRunTime, minSteps, policy, recordUrl, roomId,
    segmentJson, selDistance, selRunTime, selectedUnid, more, originalSign,
    signature, speed, speedPerTenSec, sportType, startTime, status, stepsPerTenSec,
    stopTime, themeId, totalAscent, totalDis, totalSteps, totalTime, uid,
    unCompleteReason, unauthorized, useMobilityTools, uuid, validDis, validTime`。
  - `allLocJson=""`（轨迹只走 OBS `run_data.allLocJson`）、`maxRunTime=0`、
    `minSteps=0`、`status=0`、`more=true`、`prizeName=null`；顶层不再带
    `runAreaId` / `geoFenceJson`（围栏回显仍在 `fivePointJson` envelope 内）。
  - `segmentJson=""`：官方客户端算完分段反作弊后把 body 字段清空再上传；完整分段表
    继续写在 OBS `segment_json`，圈表、步频/速度桶照旧。
- **报文形态开关**：`config_loader.get_wire_profile()` 读取 `[protocol] wire_profile`，
  默认 `modern`；环境变量 `SPORT_WIRE_PROFILE` 优先。`RunningTrackBuilder` /
  `RunningClient` 的库默认值仍是 `legacy`，主入口 `SportClient792` 显式传入配置值。
  `legacy` 分支的字段、签名、速度舍入与旧测试完全未变，便于对拍历史样本。
- **`validate_kinematics(..., wire_profile="modern")`**：按两位小数口径校验
  `speed`；modern body 的轨迹点由调用方传入，不再要求 body 内 `allLocJson` 非空。
- 版本 `2.0.0`（2026-12-27），README / VERSION / config.ini.example 同步。

#### 验证

| 项目 | 结果 |
|---|---|
| AES-256 GEE token 黄金向量 | 与 pace-forge 逐字节一致 |
| `python -m unittest discover -p "test_*.py"` | 393 通过，31 跳过（新增 `test_wire_modern.py` 21 项 + captcha 环境 1 项） |
| `python smoke.py` | 5/5 通过 |
| modern 记分跑离线全链路 | 47 字段、双签名互校、geeToken 可解密、OBS 段落非空、一致性自检通过 |
| modern 自由跑离线全链路 | 请求 `runMode=2`、不碰围栏/打卡点接口、46 字段（无 fivePointJson） |
| **真实账号在线提交（modern 记分跑，无围栏学校）** | 实跑 2100m/780s，**服务端回读 `status=0`、`isCheat=0`、`complete=true`**；见下 |

#### 实机验证（2026-12-27）

- 通过真实账号登录（极验通过）后，以默认 `modern` 档提交 1 条计分跑：
  `distance=2100m`、`time=780s`、锚点取自本人历史 OBS 轨迹首点。提交链路日志：
  官方点位 5 个（`pointsResModels`，无围栏直查）→ 本地合规 5/5 与一致性自检通过 →
  双 key OBS 上传成功 → 成绩结算成功。
- 提交后按记录号回读详情：
  - `status=0`、`isCheat=0`、`stepFreqStatus=0`、`unCompleteReason=0`、`complete=true`；
  - `validDis=2100.0`、`validTime=780`、`totalDis=2100.0`、`totalTime=780.0`；
  - `speed=6.19`（提交 `6190`）、`avgStepFreq=171`、`avgPower=201`、`calorie=130`、
    `totalAscent=15`、`jsonFromObs=1`、`fivePointJson=""`、`allLocJson=null`；
  - `reasonList` 四条全部 `completeStatus=1`：`type=2 经过必经点位`、
    `type=3 至少通过2个普通点位`、`type=1 最少要跑2.00公里`、
    `type=12 配速控制在3′00″-9′00″`。
  这证明「7.4.x 报文 + 现有 7.3.92 `appVersion` 头」当前可被服务端接受并正常入账。
- 仍未验证：服务端宣称的**事后延迟复核**（不是提交即时判定），本轮只回读了立即裁定；
  `sportType=4/6` 自由跑/户外跑仅离线全链路通过，尚未在线提交；
  TLS/HTTP2 指纹、`appVersion` 头版本、埋点上报仍与本项目不同，本轮未改。

---

## [1.1.1] - 2026-11-24

修一个会**把用户锁在账号外面**的缺陷：网页上的「退出登录」从来只清本地，
没告诉服务端，于是服务端仍认为该设备在线，手机 App 再登录就撞
`10121 此账号已在其他设备登录`。

### 修复

- **`/api/logout` 改为 fail-closed**（`webui.py`）

  旧实现只有两行：`os.remove(SESSION_FILE)` 然后返回成功。它做的是
  「清掉本地的钥匙」，但**没有通知服务端销掉那把锁**。后果是一条单向街：

  | 步骤 | 旧行为 | 实际状态 |
  |---|---|---|
  | 点退出 | 删 `.session.json`，显示「已退出」 | 服务端会话仍有效 |
  | 手机登录 | — | `10121 账号已在其他设备登录` |
  | 想补救 | 本地 token 已没了 | **无法再调 logout** |

  新流程按 `logout_account.py` 的语义重写：

  1. `POST https://run.gxapp.iydsj.com/api/v6/user/logout`，
     token 走 header、body 是空对象 `{}`
  2. **只有**服务端明确返回 `error=10000` 才删本地凭据
  3. 响应不可解析 / 请求异常 → **一律不删**，把凭据留着让用户重试

  响应体新增 `server_confirmed` 字段，让前端能区分
  「服务端确认退出」与「本地清了但服务端没确认」——后者不该显示成成功。

  账户安全上的取舍很明确：**宁可多留一份可用凭据，也不要留下一个
  谁都销不掉的会话**。删本地是破坏性操作，必须放在确认之后。

- **`_confirms_logout()` 兼容信封形态**（`webui.py`）
  与 `logout_account.confirms_logout` 同一套判定：明文 `{"error":10000}`
  与信封 `{"r": "<内层json>"}` 都认。加密栈换包装不会误判成失败。

- **前端如实显示退出结果**（`webui.html`）
  `doLogout()` 不再走 `post()` —— 那个封装把 `ok:false` 折成 `null`，
  失败原因直接丢掉。改成自己 `fetch`：
  - 服务端确认 → 「已退出登录（服务端已确认 token 失效）」
  - 服务端没确认 → 「⚠ 退出未完成」+ 明说**本地凭据仍保留，可以再点一次**
  - 请求本身失败 → 同样明说，并提示可能需要等设备锁自行释放

### 影响范围

本版只改 Web 控制台的两个文件（`webui.py` / `webui.html`），
不动协议层、不动报文形态，CLI 与 `logout_account.py` 的行为不变。
`pass_parity` / `fence_parity` / 离线用例的预期结果均不受影响。

### 已踩过的坑（写在这里避免重复）

- **设备锁是服务端的「设备在位标记」**，本机删凭据不会清它，只能等过期
  （约一小时）或在原设备上注销。
- **不要在锁未释放时反复点登录** —— 每登一次都会刷新在位标记，锁往后延。
- 想复用手机登录态时，用网页的「导入 session」而不是重新登录：
  既不消耗风控额度，也不抢设备锁。

---

## [1.1.0] - 2026-11-24

把 v1.0.0 的「三项待补」做完，并修掉做完之后才暴露的两个自身缺陷。

### 新增

- **提交时同时写入两个 OBS key**
  详情页主路径 `run_data/{YYYYMMDDHH}/{uuid}.json` + 兜底
  `runData/{uid}/{sportType}/{startSec}_{uuid}.txt`。
  `recordUrl` 回填**详情页那个**。v1.0.0 只写兜底 key，App 拿不到轨迹
  → 画不出绿框 → 两天后复核判「轨迹无法归属到任何围栏」。

  > **小时目录用北京时间（UTC+8），不是 UTC。** 实测
  > `startTime=1795488715000` → UTC `02:51`、北京 `10:51`，真机样本落在
  > `run_data/2026112410/`。用 UTC 会算成 `02` 点，目录对不上，App 404。

  两个 key 的错误处理**故意不对称**：详情页 key 失败即中止（它是主路径），
  兜底 key 失败只告警（服务端按 `recordUrl` 关联，不影响结算）。

- **`avgPower` 真实值**（真机 2008m/663s → 223W）
  公式 `1.1 × 体重 × 速度(m/s)`，`DEFAULT_WEIGHT_KG = 68.0`。
  `realism=False` 时 `physio` 是空字典会退化成 0，故 `build_submission_payload`
  里再兜一次，保证关掉拟真也不漏。本机样本算出 227W，与真机差 1.8%。

  > **必须取整。** 服务端 `avgPower` 是 `i64`，发 `187.5` 时它截断成 `187`
  > 再重算签名，而我们的签名串里是 `"187.5"` —— 两侧拼串不同，直接
  > `10501 验证签名失败`。这种错 body 内部完全自洽，本地自检也查不出来。

- **`running/audit.py` — 跨记录体检**（`--audit`）
  把历史记录算成「像不像真人」的报告，补上单条报文自洽性**管不到**的纵向风险：
  单条再完美也挡不住「连续 6 天同一整点起跑」「每条都恰好 2000 米」。

  | 检查码 | 阈值 | 命中含义 |
  |---|---|---|
  | `AUDIT_STREAK` | ≥ 5 天 | 能画出一条直线 |
  | `AUDIT_HOUR` | ≥ 60% | 起跑时刻集中同一整点 |
  | `AUDIT_DIST_FLAT` | CV < 0.05 | 每条里程一样 |
  | `AUDIT_PACE_FLAT` | CV < 0.02 | 每条配速一样 |
  | `AUDIT_OVERLAP` | ≥ 90% | 两两轨迹同一条线 |
  | `AUDIT_REVERSE` | 反向 | 同线反跑（真人行为，只陈述） |
  | `AUDIT_MIDNIGHT` | 23 时 / 0 时 | 贴规则时段边界 |

  接入两处：`--audit` 单独出报告，`--run` 时在风控预检后顺带打一遍。
  **只提示、不拦截**，与 `riskguard` 的降级原则一致；任何异常都降级成
  一行「跳过」，绝不让辅助功能反过来挡住提交。

- **`test_audit.py`** — 21 项离线回归（机器人样本全命中、真人样本不误报、
  退化输入不崩）。

### 修复

- **`URL_RUN_RECORDS` 未导入**（新增代码自身的 bug）
  `client._log_cross_record_audit` 直接用了这个名字，但 `running/client.py`
  的 `from .config import (...)` 里没有它。后果是**每次 `--run` 都抛
  `NameError`，被外层 `try/except` 吃掉后打成一行「跨记录体检: 跳过」** ——
  功能看起来在跑，实际永远不生效。改为走既有的
  `history.get_run_records()`，并显式要 `page_size=50`。

- **`_print_audit` 探测了不存在的方法**
  原写法 `hasattr(client.history, "get_records")` —— `HistoryClient` 上
  这个方法叫 `get_run_records`。`hasattr` 恒为 `False`，于是每次都退到
  硬编码 URL 的分支，把 `https://run.gxapp.iydsj.com/...` 写死在 `cli.py` 里。
  改为直接调 `get_run_records`，URL 只留在 `history/config.py` 一处。

### 变更

- `--audit` 计入 `_no_explicit_action` —— 否则单独跑 `--audit` 会被当成
  「没有任何具体动作」，额外触发一次时钟同步。

### 已验证

| 项目 | 结果 |
|---|---|
| `pass_parity` | 25/25 × 2 基准 |
| `fence_parity` | 17/17，8 顶点逐点相同 |
| `test_audit` | 21/21 |
| `test_e2e_offline` | 15/15（两条断言按双 key 行为更新） |
| 全量离线用例 | 220 项，失败 2 项均为既有环境问题（见「已知限制」） |
| `detail_object_key(1795488715000)` | `run_data/2026112410/...`，与真机样本目录一致 |
| `avgPower` | 拟真开/关两条路径均为 227（真机 223） |

### 未验证

**双 key 写入还没有实机提交验证过。** 代码路径与 key 形态已对拍一致，
但「App 里当天记录是否出现绿框」只能靠真机看一眼。这是 v1.1.0 唯一
悬着的结论。

---

## [1.0.0] - 2026-11-24

首个可运行版本。核心成果：**定位并修复「记录被判作弊 / 两天后失效」的完整因果链**，
并用独立客户端成功提交了一条 `status=0` 通过记录。

### 新增

- **`running/pass_form.py`** — PASS 形态生成器。全部常量从两条真机通过样本
  （804 / 803 个点）反推，不是推测值：
  - 27 字段点结构（`avgSpeed bdA bdD bdG bdS coorType count dtr flag gLat gLng
    gainTime id lat lng locType locationId queueNum radius speed state
    stepDistance totalDis totalTime type validDis validTime`）
  - `count` 恒 10、`queueNum` 0..23 循环、`radius` 夹在 1.5~3.1、`state` 恒 1、
    `stepDistance` 恒 0、`flag` 全场同值
  - `bdS` 一阶低通平滑、`bdD` 量化 6 档
  - `segment_json` 分段表（30 秒一段）、`laps_json` 圈表
- **`pass_parity.py`** — 离线对拍：25 项检查 × 2 条真机基准样本
- **`fence_parity.py`** — 围栏回显对拍：17 项检查，含 8 个顶点逐点比对
- **`final_check.py`** — 提交前人工核查，打印报文全部关键指标
- **`dry_run.py`** — 干跑：走完阶段 1/2/3（拉规则、风控预检、生成报文、本地自检），
  **不进入**等待与上传提交。报文与 `--run` 逐字节相同
- **`live_probe.py`** — 拉取并打印实时规则 / 围栏 / 打卡点明细
- **`obs_fetch.py` / `obs_unbox.py`** — 下载并解包 OBS 原始明细（gzip+base64 双层）
- **`verdict_probe.py` / `risk_probe.py`** — 逐条拉详情看判据、四个风控面全量体检
- **`fix_obs_fence.py`** — 修复已提交记录的 OBS 明细（围栏字段 + run_data 结构）
- **`logout_account.py`** — 调用服务端 `POST /api/v6/user/logout` 真正退登，
  fail-closed：服务端未明确返回 `error=10000` 就不删本地凭据
- **`FINDINGS.md`** — 技术结论汇总：加密栈、`isValidPoint` 反汇编、判罚链路证据链

### 修复

- **`position` 全 999 导致判作弊**（`9ed8de8`）
  真机通过样本的 `position` 是 `0,1,2,3,4` 连续序号，我们之前发的是 `999`。
  服务端按它排序并比对「按顺序通过所有点位」，拿到 999 就无从排序，
  落到 `type=0 运动数据有问题` 这条兜底判负项上。
  **这是账号 17 条记录里 15 条被判作弊的机械原因，与配速快慢无关。**

- **围栏回显为空**（`9ed8de8`）
  `geoFencesJson` 一直是 `[]`，围栏 id 与 8 个顶点根本没发出去。
  真机的真实围栏 id 只出现在 `geoFencesJson[0].id` 里。

- **围栏顶点字段名错误**（`d929822`）
  服务端**下发**用 `glon`/`lon` + `pointsNumber`，真机**回传**用 `glng`/`lng`
  且无 `pointsNumber`、条目多一个 `distance: 0.0`。直接 dump 下发 raw
  会让服务端按 `glng` 取到空值 → 围栏多边形落空 → App 画不出绿框。
  新增 `build_geo_fences_json()` 统一归一化。

- **`run_data` 结构错误**（`a0e379f`）
  真机是对象 `{"allLocJson": "<点数组JSON字符串>", "useZip": false}`，
  我们发的是裸点数组。App 读 `run_data.allLocJson` 在 list 上取到 `null`，
  **轨迹画不出、围栏绿框也画不出**。这是绿框问题的最终根因。

- **中文被转义**
  `json.dumps` 默认 `ensure_ascii=True`，把「围栏2」写成 `\u56f4\u680f2`。
  真机走 Gson 输出 UTF-8 原文。改后长度从 637 降到 627 字符。

- **两个 `runAreaId` 取值混乱**
  真机报文里是两个不同值：`fivePointJson` envelope 里是 `-1`，
  `save_record` 顶层是真实围栏 id。之前共用一个参数，两种形态都与真机不符。

- **`distance()` 的 `acos` 零点缺陷**
  球面余弦定律在两点重合时浮点给出 `0.9999999999999999`，
  `acos` 乘地球半径得到 **0.0949 米** —— `distance(p, p)` 不是 0。
  后果是「打卡点必须落在轨迹上」的判据永远不成立。改回 haversine。

- **采样密度与测距口径冲突**
  采样加密到 2.5m/点后，haversine 与球面余弦在 2150m 上累计差 0.12m，
  顶穿 0.1m 容差。实测找到 6.0m 间距（362 点）时两组基准都落在 0.05m 内。

- **`_restore_length` 锚点导致里程发散**
  把打卡点当 anchors 传给绕首点的相似变换会让相似性失效，
  实测 2150m 被推到 **4191m**，随后在同一批点之间算出 **248 m/s** 的瞬时速度。

- **`_jitter_timestamps` 首尾写死 3000ms**
  采样变密后首尾抖动幅度过大，瞬时速度飙到 225 m/s。改用真实间隔中位数兜底。

### 已验证

| 项目 | 结果 |
|---|---|
| 真机 PASS 对拍 | 25 项检查 × 2 基准，全过 |
| 围栏回显对拍 | 17 项，含 8 顶点逐点相同 |
| `test_run_consistency` | 23/23 |
| `test_e2e_offline` | 15/15 |
| `test_crypto` | 9/9 |
| `test_realism` | 30/30 |
| 实机提交 | `rrid=1374320373`，`status=0` 通过，5 条判据全绿 |

### 已知限制

- ~~`test_config.py` 有一条目录名断言失败（解压目录不叫 `7.3.92`），属环境问题~~
  → v1.1.0 已修（断言改为验证「指向仓库根」这个真契约）
- ~~`test_pace_display.py` 在 Windows 上因 GBK 解码 Node 输出失败，与本项目逻辑无关~~
  → v1.1.0 已修（显式钉住 `encoding="utf-8"`）
- 网络栈是 `urllib` + OpenSSL，无 OkHttp 的 JA3 指纹，服务端若做 TLS 指纹比对无法自证

---

## 版本号说明

主版本号只在**报文协议层不兼容变更**时递增（例如服务端升级导致加密栈或字段语义改变）。
修复类变更递增次版本号，纯文档/工具递增修订号。
