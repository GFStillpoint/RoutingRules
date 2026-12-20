# Smart Selection

Smart Selection 1.1.0 是一款 Loon 智能线路优选插件，以实际下载吞吐量为首要评价指标，在连接可靠、节点属于相应策略组的前提下，优先选择速度更快的线路。所有策略组采用统一的质量评价标准。

Smart Selection prioritizes measured download throughput for reliable nodes, using the same quality model within every policy group.

## 功能 / Features

- 智能选路：综合线路质量与历史表现，按策略组独立优选。 / Quality-based selection within each policy group.
- 自动检测：定时测速，网络变化时重新评估，支持 Wi-Fi 和其他网络。 / Scheduled checks and reassessment on network changes.
- 连接保障：可选轻量巡检，跨轮确认故障并验证同组备用节点后才切换。 / Optional health checks with independent confirmation and a verified in-group backup.
- 稳定选路：避免因微小评分差异频繁切换。 / Stable quality-based selection.
- 流量管理：所有策略组共享每日测速预算，按剩余时间和线路情况安排检测。 / Shared daily traffic budget.
- 休眠时段：在指定时间内暂停测速和选路。 / Custom quiet hours.
- 切换通知：可选接收线路切换提醒。 / Optional switch notifications.

## 安装 / Installation

适用于 Loon 3.5.1 (983) 及以上版本。 / Requires Loon 3.5.1 (983) or later.

[添加 Smart Selection](https://raw.githubusercontent.com/GFStillpoint/RoutingRules/main/plugins/loon/Smart_Selection.plugin)

1. 在 Loon 的插件页面添加上述订阅地址。 / Add the URL in Loon's plugin settings.
2. 将需要自动优选的策略组设为 `select`，保留原有节点及分流设置。 / Set the policy groups to `select`, retaining their nodes and routing rules.
3. 在「管理策略组」中留空以管理全部符合条件的线路组，或填写指定组名，以英文分号分隔。 / Leave Managed Groups blank to include all eligible node-only groups, or enter group names separated by semicolons.

包含直连、拒绝或嵌套策略的组保留原有选择；如只希望管理部分纯节点组，请填写组名。 / Mixed and nested policy groups retain their original selection. Specify group names to manage only a subset of node-only groups.

## 设置 / Settings

| 设置 / Setting | 默认值 / Default | 说明 / Description |
| --- | --- | --- |
| 管理策略组 / Managed Groups | 全部 / All | 留空即全选 / Blank includes all eligible groups |
| 自动选路 / Auto Selection | 开启 / On | 根据质量选择线路 / Select nodes by quality |
| 自动故障恢复 / Automatic Failover | 关闭 / Off | 默认关闭；两轮确认后才切换 / Opt-in, two independent confirmations |
| 自动检测 / Automatic Checks | 开启 / On | 每30分钟及网络变化时检测 / Every 30 minutes and on network changes |
| 每日套餐测速预算 / Daily Quota Budget | 200 MB | 50、100、200、300 MB 可选 / Shared across groups |
| 流量计费倍率 / Traffic Multiplier | 1 | 双倍计费选 2；自动折算下载预算 / Select 2 for double charging |
| 休眠时段 / Quiet Hours | 开启 / On | 暂停测速与选路 / Pause probes and selection |
| 休眠开始 / Start | 00:00 | 24小时制 / 24-hour time |
| 休眠结束 / End | 08:00 | 24小时制 / 24-hour time |
| 切换通知 / Notifications | 关闭 / Off | 成功切换时通知 / Notify on successful switches |

休眠时间以设备本地时间为准，支持跨午夜（如 23:00–07:00）。休眠期间所有检测暂停，现有线路继续使用；结束后随下一次自动检测恢复。需要临时测速时，可关闭休眠开关后执行「立即检测」。

Quiet hours follow the device's local time and can span midnight, e.g. 23:00–07:00. The current connection remains in use while checks and selection are paused. Automatic checks resume at the next scheduled opportunity. Turn quiet hours off to run an immediate check during that period.

## 使用 / Usage

自动选路负责正常质量优选；自动故障恢复是独立的可选功能，关闭后不会因连接故障而自动切换。开启后只在轻量巡检中两轮确认失败且同组备用节点通过双目标验证时切换，并遵守手动选择保护。关闭自动选路会停止所有自动切换。可运行「立即检测」查看当前线路、推荐线路和测速预算；关闭自动选路后仍可测速。切换通知可按需开启。

Quality optimization is distinct from opt-in failover. Failover requires repeated failure and a verified in-group alternative, respects manual holds, and never runs when disabled. Turning off auto selection disables all automatic switching. Run **Check Now** to view current and recommended nodes and daily budget. Disable automatic selection to monitor quality without changing nodes.

### 1.1.0：速度优先 / Speed-first model

- 默认评价权重为下载吞吐量 60%、连接成功率 20%、响应延迟 10%、延迟波动 10%（缺失波动样本时对其余项重新归一）；稳定性仍是自动切换的准入条件。 / Throughput 60%, success 20%, latency 10%, deviation 10%, normalized when deviation is unavailable. Reliability remains a switch gate.
- 不再以 50 Mbps 封顶；采用平滑递增的速度分数，让高速线路仍能体现优势。 / No hard 50 Mbps ceiling.
- 2 MB 是统一基础样本；5–10 MB 大文件测速按预算补充、同时保留独立 CDN 和服务 HTTP 响应信息。仅在双方都有近期、相同规模的大文件数据时将其纳入切换比较；否则使用统一基础样本。/ Comparable 2 MB baseline; use equal-size fresh larger transfers for paired decisions. All speeds are end-to-end download estimates, not raw link bandwidth.
- 自动检测每30分钟调度。三次连续稳定测速后，当前节点原则上每小时复查，其他稳定候选原则上每两小时复查；候选比较、网络变化、手动检测可改变实际节奏。 / Stable routes are retested less often. Scheduling depends on Loon.
- 同一网络下，候选节点变动会使该组待确认的切换决策失效；未见过的节点优先检测。接口无法识别名称不变但服务器已经替换的情况。 / Membership changes invalidate pending decisions; unchanged names cannot prove endpoint identity.
- 日志只记录归类后的 TLS、证书、DNS、连接、超时、回调超时、HTTP、响应校验等错误类型，不记录原始错误中的地址或凭证；无法识别时标记原因未明。/ Redacted diagnostic error categories; unrecognized errors remain unknown.
- 双倍计费时将「流量计费倍率」设为 2，例如 50 MB 套餐测速预算对应约 25 MB 本地预估探测流量。预算含请求预留开销，实际机场账单可能不同；同一天调整倍率时按当前倍率重估当天预算。/ Set multiplier to 2 to halve the physical probe budget for the selected quota. Actual billing may differ.

[版本记录 / Version history](https://github.com/GFStillpoint/RoutingRules/commits/main/plugins/loon/smart-selection/) · [反馈 / Issues](https://github.com/GFStillpoint/RoutingRules/issues)

连接保障默认关闭、开启后每5分钟调度（后台受 Loon 和预算约束）。两次不同巡检均确认当前节点的两个独立轻量目标出现传输失败，再验证备用节点；单次异常、TLS/证书错误、未知错误或回调超时不会直接触发切换。无同组健康备选时保持原选择。开启故障恢复时每日总预算的20%预留给轻量连接保障。/ Optional health checks run at five-minute intervals, subject to scheduling and budget. Two separate rounds of transport failures and a verified backup are required. TLS/certificate or unknown failures alone do not trigger a switch. 20% of the budget is reserved only when failover is enabled.

升级时原订阅地址不变；在 Loon 中更新插件即可。请检查原有「自动故障恢复」开关是否仍为关闭。/ Update the existing plugin subscription; no new URL. Check the failover toggle after upgrading.
