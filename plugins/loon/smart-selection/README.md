# Smart Selection

Smart Selection 是一款 Loon 智能线路优选插件，综合下载速度、响应时间和稳定性，为不同策略组选择表现更好的节点，减少频繁切换。

Smart Selection is a Loon plugin that selects nodes based on download speed, response time and reliability, with independent selection for each policy group.

## 功能 / Features

- 智能选路：综合线路质量与历史表现，按策略组独立优选。 / Quality-based selection within each policy group.
- 自动检测：定时测速，网络变化时重新评估，支持 Wi-Fi 和其他网络。 / Scheduled checks and reassessment on network changes.
- 连接保障：定期检查当前线路，确认故障后优先切换至可用节点。 / Lightweight health checks and automatic failover.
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
| 自动故障恢复 / Automatic Failover | 开启 / On | 当前线路确认故障后切换至可用节点 / Restore connectivity after a confirmed failure |
| 自动检测 / Automatic Checks | 开启 / On | 每30分钟及网络变化时检测 / Every 30 minutes and on network changes |
| 每日测速预算 / Daily Budget | 200 MB | 50、100、200、300 MB 可选 / Shared across groups |
| 休眠时段 / Quiet Hours | 开启 / On | 暂停测速与选路 / Pause probes and selection |
| 休眠开始 / Start | 00:00 | 24小时制 / 24-hour time |
| 休眠结束 / End | 08:00 | 24小时制 / 24-hour time |
| 切换通知 / Notifications | 关闭 / Off | 成功切换时通知 / Notify on successful switches |

休眠时间以设备本地时间为准，支持跨午夜（如 23:00–07:00）。休眠期间所有检测暂停，现有线路继续使用；结束后随下一次自动检测恢复。需要临时测速时，可关闭休眠开关后执行「立即检测」。

Quiet hours follow the device's local time and can span midnight, e.g. 23:00–07:00. The current connection remains in use while checks and selection are paused. Automatic checks resume at the next scheduled opportunity. Turn quiet hours off to run an immediate check during that period.

## 使用 / Usage

开启自动选路后，故障恢复优先检查当前线路，确认失效时在同组内选择可用节点；常规检测负责质量优选。关闭自动选路会停止所有自动切换。可运行「立即检测」查看当前线路、推荐线路和测速预算；关闭自动选路后仍可测速。切换通知可按需开启。

With automatic selection enabled, failover restores connectivity within the same group, while regular checks optimize quality. Turning off auto selection disables all automatic switching. Run **Check Now** to view current and recommended nodes and daily budget. Disable automatic selection to monitor quality without changing nodes.

日常检测使用统一大小的下载样本，另安排大文件测速和独立 CDN 检测，并观察常用服务的 HTTP 响应。大文件速度单独显示，避免因样本大小不同影响排名。测速预算为预计消耗量，包含请求预留开销。自动检测时间取决于 Loon 的后台调度。 / Routine checks use comparable download sizes, complemented by larger files, an independent CDN and HTTP responses from commonly used services. Larger-file throughput is shown separately. The budget estimates probe traffic, including request overhead. Automatic checks depend on Loon's scheduling.

[版本记录 / Version history](https://github.com/GFStillpoint/RoutingRules/commits/main/plugins/loon/smart-selection/) · [反馈 / Issues](https://github.com/GFStillpoint/RoutingRules/issues)

连接保障按分钟调度，实际频率视预算与 Loon 后台运行情况调整。每日总预算的20%用于连接保障，其余用于测速；休眠期间两者均暂停。 / Health checks are scheduled every minute and paced according to the budget and Loon's scheduling. 20% of the daily budget is reserved for connectivity checks. Both checks and selection pause during quiet hours.
