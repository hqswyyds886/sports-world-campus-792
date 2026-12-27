# 逆向结论与报文形态对齐记录

这份文档记录本次工作的**核心技术结论**：服务端为什么判「作弊」、判据是什么、
报文该长什么样。代码只是结论的实现，读这份比读代码快。

样本：`运动世界_7.3.92.apk`（330,104,718 字节）
SHA256 `27a3d5064fa485984ff35b22a42639512c67f1726169b76ffa41f4e0191f1439`

---

## 一、协议的加密栈（NetSecKit 4.2.4）

```
请求信封  {"d":"<AES密文b64>","h":"<MD5>","k":"<RSA加密的AES key>","p":"101","t":"0"}
内层明文  {"data":"<业务JSON b64>","keyDataFour":"…","keyDataOne":"…",
           "keyDataThree":"…","keyDataTwo":"…","platform":2,"timeStamp":<秒>}\n
响应信封  {"r":"<AES密文b64>","s":"<RSA签名b64>","v":101}
```

- AES-128-CBC，**IV 全零**（不是随机）
- 每次请求随机 16 位 AES key，用 RSA-1024 公钥 PKCS#1 v1.5 加密后放 `k`
- 内层 JSON 字段顺序与末尾换行都不能改，否则 `h` 对不上
- 响应 key 由四段 keyData 经自定义 feistel KDF 派生（`byte_hash → feistel → final_mix`）
- 签名盐 `2slhe02lsfiwowlcixisla_sls-_slaor`

## 二、关键接口

| 用途 | 路径 |
|---|---|
| 安全初审 | `POST /api/v65/security/checkGeeUse` |
| 极验绑定 | `POST /api/v70270/security/geevalidate` |
| 登录 | `POST /api/v70100/login`（Basic Auth） |
| 跑步规则 | `POST /api/v70103/runModePolicy` |
| 电子围栏 | `POST /api/v1/getGeoFenceForRun` |
| 打卡点位 | `POST /api/v560/get/1/distance/{米}` |
| 提交成绩 | `POST /api/v70260/runnings/save/record` |
| OBS 换签名 | `POST /api/obs/temporary/url` |
| 历史列表 | `POST /api/v70230/runnings/records` |
| 单条详情 | `POST /api/v70320/runnings/get_one_record` |
| 作弊特征库 | `POST /api/v78/cheat/cheatlist` |
| 信用分 | `GET /api/creditscore/v70390/popup?taskType=2` |
| 无障碍策略 | `GET /api/v1/barrierFree/getBarrierFree` |
| 控制信令 | `GET https://control.gxapp.iydsj.com/getMessage` |

宿主 `run.gxapp.iydsj.com` / `discovery.gxapp.iydsj.com` / `datapoint.gxapp.iydsj.com`

## 三、设备锁：10121 与 DeviceId

新设备登录直接返回：

```
10121 登录失败，此账号已在其他设备登录，因账号保护机制，原状态未退出
```

`DeviceId` 是服务端认设备的唯一凭据，**32 位小写十六进制**，不能带横线，
大小写不同算两台设备（服务端做字符串比对，且整个 headers 参与签名）。

真机值可从 APK 数据目录取到：

```
/data/data/com.zjwh.android_wh_physicalfitness/files/.imprint
```

文件尾部有一个 32 位 hex，就是 DeviceId。需要 root（本机用 KernelSU）。

## 四、反作弊打分函数 isValidPoint

`lib/arm64-v8a/libswsport.so` 里的 JNI：

```
Java_com_zjwh_sw_sport_SportJniUtils_isValidPoint    偏移 0x10e84，388 字节
```

用 capstone 精确反汇编后还原（ARM64，入参 `w2` 模式、`w3` 计数、`s0`/`s1` 浮点）：

```
基础分 w8：按 w3 分档
    w3 < 3        → 0
    3 ≤ w3 < 5    → 5
    5 ≤ w3 < 8    → 15
    8 ≤ w3 < 15   → 25
    w3 ≥ 15       → 30

模式分 w9：w2 == 1 → 30，w2 == 2 → 15，否则 20

距离分 w10：比较 s1（米）
    s1 < 10        → 30
    10 ≤ s1 < 50   → 20
    50 ≤ s1 < 100  → 10
    s1 ≥ 100       → 0

时间分 w11：s0 > 0 → 10，否则 0

总分 = w8 + w9 + w10 + w11
valid = (总分 > 65) && (w4 & 0xFF != 0) && (w5 & 0xFF == 0)
```

**硬结论**：越过 65 分要求基础分 ≥ 25，即 `w3 ≥ 8`。

`.rodata` 里的两个阈值常量实测为 `C = 50.0`、`D = 100.0`（0x42480000 / 0x42c80000）。

## 五、真正的判罚链路（从真实记录反推）

同一账号 17 条记录里 15 条 `status=2`（判作弊）。逐条拉详情后，判负项只出现在一条：

```
type=9   按顺序通过所有点位      completeStatus=1
type=1   最少要跑2.00公里        completeStatus=1
type=7   跑5分钟以上             completeStatus=1
type=11  步频控制在60-300步/分钟  completeStatus=1
type=12  配速控制在3′00″-10′00″  completeStatus=1
type=0   运动数据有问题          completeStatus=0   ← 唯一判负项
```

里程、配速、步频、点位顺序**全部通过**，只有一条兜底判负。那说明问题不在这些
可解释的指标上，而在报文本身的形态。

### 直接比对 OBS 原始明细

`run_data/{YYYYMMDDHH}/{uuid}.json` 是 gzip+base64 双层的，解出来后
`fixed_point_json` 内层是关键：

**通过的记录**
```
id=6  position=0  isFixed=0  田径场2
id=7  position=1  isFixed=0  田径场5
id=8  position=2  isFixed=0  田径场1
id=9  position=3  isFixed=1  田径场3
id=10 position=4  isFixed=0  田径场6
```

**判作弊的记录**
```
id=1  position=999  ...
id=2  position=999  ...
（5 个点全是 999）
```

`position` 是服务端排序「按顺序通过所有点位」的依据。999 是无效占位值，
拿到它就没法排序，于是落到 `type=0 运动数据有问题`。

**这就是「判定作弊」的机械原因，与配速快慢无关。**

### 其他字段鸿沟（PASS vs CHEAT 逐点统计）

| 字段 | PASS | CHEAT | 说明 |
|---|---|---|---|
| 轨迹点数 | 804 / 803 | 198 | 采样密度差 4 倍 |
| `count` | 恒 10 | 20~88 乱跳 | 真机是常量 |
| `queueNum` | 0~23 | 恒 0 | 真机有队列深度 |
| `radius` | 1.5~3.1 | 最大 **517** | 荒谬的精度半径 |
| `bdS` | 平滑无 0 | 有 0 值断点 | 低通后的速度 |
| `bdD` | 6~7 个唯一值 | 连续 | 方位角离散化 |
| `segment_json` | 完整 22~23 段 | 空 | 真机有分段表 |
| `laps_json` | 3 圈 | 空 | 真机有圈表 |
| 点字段数 | **27** | 6 | 真机结构 |

## 六、真机的 27 字段点结构

```
avgSpeed bdA bdD bdG bdS coorType count dtr flag gLat gLng gainTime
id lat lng locType locationId queueNum radius speed state stepDistance
totalDis totalTime type validDis validTime
```

关键点：

- `lat` / `lng` **恒为 -1.0**（占位，服务端不读）
- 真实坐标在 `gLat` / `gLng`，坐标系由 `coorType` 声明为 `gcj02`
- `speed` 是**配速 分/公里**（不是 m/s）；`avgSpeed` 才是 m/s
- `flag` 全场同一个值 = 本场起始毫秒戳
- `stepDistance` 恒 0.0，`state` 恒 1
- `totalDis` / `validDis` / `totalTime` / `validTime` 单调不减
- `type` 分布：起点窗口 7、起步灰点 5、打卡命中 2、收尾 3、终点 6、其余 0

## 七、两个 runAreaId 取值不同

真机报文里它们是两个不同的值：

```
fivePointJson envelope 里的 runAreaId  →  -1
save_record 顶层 runAreaId             →  真实围栏 id
```

真实围栏 id 只出现在 `geoFencesJson[0].id` 里。早先两者共用一个参数，
只能同时 -1 或同时真实 id，两种都与真机不符。

## 八、两个容易踩的数值坑

### 1. `acos` 的零点缺陷

球面余弦定律写成 `acos(sin·sin + cos·cos·cos(Δλ))`。两点重合时括号里数学上
是 1，但浮点给出 `0.9999999999999999`；`acos` 得到 1.49e-8 弧度，
乘地球半径 6371000 = **0.0949 米**。

也就是说 `distance(p, p)` 不是 0，是 9.5 厘米。后果是「打卡点必须落在轨迹上」
的判据永远不成立。

**必须用 haversine**：`sin(Δ/2)²` 在两点重合时是精确 0，`asin(0) = 0`。

### 2. 采样密度 × 测距口径

采样间距决定「用两个公式算出的里程能差多少」：

| 采样间距 | 2150m 时两公式差 | 5037m 时 |
|---|---|---|
| 2.5m | 0.12m | — |
| 5.0m | 0.007m | 0.108m |
| **6.0m** | **0.043m** | **0.033m** |
| 7.0m | 0.062m | 0.018m |

服务端容差是 0.1%。取 6.0m 时两套口径都落在容差内。

## 九、验证方式

```bash
# 离线对拍（不联网）：25 项检查 × 2 条真机基准样本
python pass_parity.py

# 干跑（联网拉实时规则，但不提交）：打印报文全部关键指标
python dry_run.py

# 提交前人工核查
python final_check.py
```

`pass_parity.py` 的基准样本需要自行抓取（见 `obs_fetch.py` 与 `obs_unbox.py`），
仓库不含真实记录数据。

## 十、7.4.x 报文形态差异（modern 档，2.0.0 起默认）

7.3.92 的 PASS 样本让我们修好了 `position`、围栏回显、`run_data` 包裹结构；
但同一条记录还能从**报文本身是否像官方客户端**被区分。pace-forge 对
7.4.20–7.4.30 脱壳包与真机 golden 报文的核对给出了五处可验证差异，本项目的
`modern` 档逐项对齐（代码见 `running/wire.py`、`core/geetoken.py`、
`running/builder.py`）：

| 项目 | legacy / 7.3.92 旧实现 | modern / 7.4.x 官方形态 | 证据 |
|---|---|---|---|
| `geeToken` | 空串 | 本地生成的 `GEE\0` v5 帧，AES-256-CBC，Base64；明文 `{"uid","uuid","scene":7}` | 官方固定 key `WS1nbWQfMJ1merhqY5RsFZIxrJ/54JE=`；pace-forge 黄金向量与我的实现逐字节一致 |
| 签名 | 只有加盐 MD5 `signature` | `signature` + `originalSign`（原始大小写敏感排序、不加盐、不哈希；布尔小写；跳过 null 与签名字段） | `UploadSignEntity` 31 字段；`originalSign` 为原始拼接串 |
| `save_record.speed` | `round(配速×1000)`，可出现 5891 | `round_half_up(配速×100)×10`，恒为 10 的倍数（5890） | `UploadFormatEntity.setSpeed`: 先保留两位小数再 ×1000 |
| `save_record.segmentJson` | 发完整分段表 | **空串**；完整分段表仍在 OBS `segment_json` | `CreditRunPIml.setSegmentJson` 算完反作弊后清空 |
| body 字段集 | 带顶层 `runAreaId`、`geoFenceJson`、`allLocJson` 有值、`maxRunTime=7200` 等 | 官方 47 字段：`allLocJson=""`、`maxRunTime=0`、`minSteps=0`、`status=0`、`more=true`、`prizeName=null`；无顶层 `runAreaId`/`geoFenceJson`；轨迹只走 OBS `run_data.allLocJson` | `UploadFormatEntity` 47 字段；`SubmitBodyWire` |

### 为什么空 `geeToken` 很致命

服务端拿不到有效 GEE token 时不一定直接拒单，而是把本次 run 的采样点统一打上
「未通过校验」的兜底标记。现象是里程、时长、步频、配速、几何全部合格，唯独
「按顺序通过点位」恒为 false，容易反复去改轨迹而找不到根因。`modern` 档的
`geeToken` 直接进入 31 字段签名域与 body，两处同值。

### 自由跑 / 户外跑的映射

pace-forge 汇总 neko 的实测结论：`sportType=1` 为校园记分跑（`runMode=1`，需围栏、
打卡点、`fivePointJson` 完整 envelope）；`sportType=4` 为自由跑、`6` 为户外跑，
两者策略走 `runMode=2`（无固定时段、无围栏、无打卡点），body **整个省略**
`fivePointJson`，OBS `fixed_point_json` 仍发内层空数组的 envelope。`2`/`5` 会被
服务端以 uid 不存在拒绝，`3` 有单独的 roomId 签名规则，本项目不开放。

### 无围栏学校（实测账号所在学校）

本次实测账号所在学校，服务端 `runMode=1` 返回
`geoFence.geoFences=[]`，围栏接口 `/api/v1/getGeoFenceForRun` 返回
`{"geoFences": null}`；`runMode=2` 的 `geoFence=null`。这是真实「未配置围栏」，
不是解析失败，但计分跑仍要求「经过必经点位 / 至少通过 2 个普通点位 / 至少 2km /
配速 3′00″–9′00″」。

解决方法与 pace-forge #76/#77 一致：用校区锚点（`[anchor] lat/lng` 或 `--center`，
GCJ-02）直接调用官方点位接口 `/api/v560/get/1/distance/{最低里程}`。同一锚点
两次请求会返回不同点位组合（例如 `{点位18,15,19,13,12}` 与
`{点位10,8,13,11,12}`），都来自 `pointsResModels`，每次以当次返回为准规划；
`isFixed=1` 的必过点与其余普通点都必须命中。轨迹不伪造围栏，OBS envelope 发
`geoFencesJson="[]"`、`runAreaId=-1`。

另注意：历史记录详情里 `fivePointJson=""`、`allLocJson=null`、`jsonFromObs=1`
是服务端把轨迹转入 OBS 后的正常回读形态，不能把详情里的 `position=999` 当成
判罚原因；真实裁定以 `status / isCheat / reasonList` 为准。

### 两个档位为什么同时保留

7.3.92 的两条 PASS 样本里 `segmentJson` 是完整分段表，这与 7.4.x 脱壳确认的
「清空后再上传」冲突。最稳妥的解释是服务端/客户端版本口径在这期间变化，或者
样本落在不同的上传路径。因此我们不做无依据的二选一：`modern` 面向现行服务端，
`legacy` 逐字节保留旧行为用于对拍历史样本，由 `[protocol] wire_profile` 选择。

### 实机验证与边界（2026-12-27）

- 离线：393 项单元测试通过（31 跳过），`smoke.py` 5/5；GEE token 黄金向量、47 字段
  顺序、双签名互校、OBS/body 分离、modern 记分跑/无围栏计分跑/sportType=4 自由跑
  全链路均有回归。
- **在线**：真实账号登录（极验通过）后以 modern 档提交 2100m/780s 计分跑，服务端
  正常入账。提交后按记录号回读详情：`status=0`、`isCheat=0`、
  `stepFreqStatus=0`、`unCompleteReason=0`、`complete=true`、`validDis=2100.0`、
  `validTime=780`、`speed=6.19`、`avgStepFreq=171`、`avgPower=201`、`totalAscent=15`、
  `jsonFromObs=1`；`reasonList` 的 type 2/3/1/12 四条全部 `completeStatus=1`。
  这确认服务端当前接受「modern 7.4.x 报文 + 7.3.92 `appVersion` 头」，且无围栏
  直查点位、双签名、非空 geeToken、两位小数 speed、OBS 双 key 链路全部生效。
- 未验证：服务端事后延迟复核（本轮只回读即时裁定）；sportType=4/6 在线提交
  （仅离线）；TLS/HTTP2 指纹、`appVersion` 头版本与埋点上报差异仍在。

## 十一、参考

- [Inverx/com.zjwh.android_wh_physicalfitness](https://github.com/Inverx/com.zjwh.android_wh_physicalfitness) — 协议资料
- [IRmsk/pace-forge](https://github.com/IRmsk/pace-forge) — Rust 实现，判据与单位口径的交叉验证来源

## 免责声明

仅供网络协议学习与安全研究。请遵守所在学校规定与相关法律法规，
因使用本代码产生的一切后果由使用者自行承担。
