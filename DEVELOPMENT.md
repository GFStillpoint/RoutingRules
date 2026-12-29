# Development notes

## Repository conventions

Review all README files for every development change and update affected user-facing functionality, setup, settings and structure in the same commit. Keep public documentation bilingual, written for new users, with practical instructions and no internal process narration. User-facing interfaces should use natural product language, show only useful results and actionable exceptions, and keep raw logs, compatibility experiments, test requirements and implementation details separate. Preserve truthful claims and material usage requirements.

## RoutingRules v2 technical reference

See [technical architecture](assets/architecture.svg). Four configuration files are independent of the adapter registry, immutable Rule model and client exporters. The V2Fly adapter consumes the official fully expanded release YAML and verifies its SHA-256; it does not run upstream code or implement include semantics. Each source record retains selected group membership and attributes. Exact duplicate resolution is followed by conservative same-category suffix containment compaction; explicit assignments, protected exact matches and peer duplicates are retained. Domain regex rules remain in the normalized model and sing-box export; Loon lacks an equivalent host-regex rule and the exact omissions are reported. Regex is never weakened into a keyword or suffix. Loon USER-AGENT has no sing-box equivalent and no-resolve is client-specific.

Run `python -m pip install -r requirements.txt`, `python -m unittest discover -s tests -v` and `python scripts/build.py` with the pinned sing-box compiler installed. Candidate builds use `--candidate` on the migration branch, retain production subscriptions on main, and compare the original baseline. Initial production is blocked until config/validation.json binds approval to the exact candidate release manifest, including policy digest, source versions and all subscription hashes. A migration receipt records the accepted baseline; regular updates are validated automatically. Candidate continuity deviations are reported separately from policy errors. Historical matches are comparison evidence, not an unconditional retention requirement. The six retired custom sources are audited directly at the migration baseline to verify maintainer-curated coverage; original third-party general lists are not carried forward indiscriminately. CI replays the exact verified upstream release and compares all 12 artifact digests. Apple enterprise IP exceptions use Apple's official documented network ranges. GeoIP country datasets are not imported merely to reproduce old IP ranges. A successful compile is not proof of device-side routing; inspect peer and structural overlaps and test clients. First migration does not blindly retain historical upstream matches; explicit curated rules not covered by the chosen source are carried as traceable exceptions. Older source references in the migration report are historical, not live data dependencies. Review provenance and redistribution terms of imported historical IP and keyword exceptions before production cutover.

## README statistics

Run `python scripts/rule_statistics.py` after a validated production build. Only the marked statistics block in README.md is generated. Keep both markers intact. The workflow stages the updated README together with reports and subscriptions. The SVG figures use only the Python standard library.

The rolling history in `reports/statistics.json` contains ten UTC+8 days and one earlier close for the first delta. The initial window uses the repository's daily publications of 19–29 December 2026. A scheduled build records the current day. Rebuilding the same release outside the schedule preserves its date. A new release on the same day replaces the close. Missing days carry the last published totals and are marked in the table.

Project totals count category memberships before export. Loon counts list entries and sing-box counts JSON match values, without counting the compiled SRS files a second time. Charts contain aggregates only. The configuration and rule engine remain the source of routing policy.

## Smart Selection technical reference

Current candidate: 1.0.0-rc.6. The core measurement engine has device evidence from previous builds; actual automatic switching and new quiet-hours behavior require device acceptance. The underlying Loon group type is not reliably exposed. Only configure node-only select groups for automatic selection; explicit scope is available for other configurations. Runtime measurements are shared by node and network identity. The stored daily ledger is an estimate, not carrier accounting.

## 测量与决策 / Measurement and decisions

- Google/Apple HTTPS HEAD (5 s timeout), Cloudflare binary download (2 MB, adaptive 5 MB, 15 s timeout). Valid download requires HTTP 200 and exact byte length; TLS verified, no redirects. Serial probing, pre-charge requested bytes plus 16 KB allowance. Effective end-to-end throughput, not peak bandwidth.
- 评分：下载40%、HTTP响应20%、历史请求成功率30%、同目标重复请求波动10%；缺少波动时其余权重归一化。历史速度近期加权，未知及过期样本不用于切换。失败自动复检退避1/2/4/6小时；优先覆盖未测节点。
- 普通切换须当前与候选本轮均有可比较下载、候选至少2次有效样本、成功率≥80%、下载记录不超过1小时；评分至少提升10分，或同时提升至少5分及15%且速度提升至少25%，连续两轮确认。已确认故障（连续两轮完整检测且无有效下载）允许跳过普通冷却；未回调不能当作已确认故障。当前与候选必须精确属于同一组。
- 独立决策，操作前重新读取成员和当前选择，写入后回读验证；外部选择保护2小时，切换失败保护2小时。网络身份未识别时使用网络变化事件划分短期会话，严格要求同轮有效样本和连续确认；网络变化触发重检，Wi-Fi 历史按本地 SSID 哈希区分。在复检已知故障节点及可选出口诊断之前，先完成已经取得可比较样本的独立管理组决策；每组每轮只决策一次。回调未结束或网络变化后不再启动新的切换或请求，已完成的决策保留。诊断报告列出实际传入的自动选路开关、全选或指定范围、符合条件的管理组名单；观察模式不代表切换失败。未检测到用户操作发生的精确时间，只能通过两次巡检选择变化推断。
- 定时任务按剩余预算、剩余非休眠时间和周期动态分配；手动检测使用全天剩余预算，单轮仍限16 MB。预算是预扣估算而非运营商精确计数；失败仍计入，响应超出预期及协议开销可能增加消耗。存储租约为尽力互斥，非原子锁。
- 手动出口观察只输出本轮匿名编号和服务数据中心，不输出原始IP；不同编号只能证明观察到不同出口，非每次请求的完整路由验证。补充测速使用 CacheFly 固定 1 MiB 文件（允许十进制 1 MB）；Cloudflare 5/10 MB 自适应测试单独展示，不混入统一 2 MB 排名；YouTube/OpenAI HEAD 只代表 HTTP 可达，不证明登录或实际业务可用。



## Quiet hours

Default 00:00–08:00 local device time; start inclusive, end exclusive. Supports same-day and overnight intervals. Enabled by default; disabling skips time validation. Equal endpoints and invalid HH:mm are configuration errors. All probe triggers respect the schedule, including manual Check Now. Read-only legacy quality reports remain accessible. Before each request and before each switch (including after membership preflight), recheck the clock. A request already sent before quiet hours may finish; no new probes or selection writes begin during the interval. Do not record incomplete samples caused by the quiet-hours boundary as failures. No budget reservation on skipped runs. Resume depends on normal Loon scheduling; there is no separate wake timer.

## Diagnostics and testing

The user-facing result shows current/recommended nodes, budget and plain-language selection status. Complete structured diagnostics remain in script logs (SMART_SELECTION_DIAGNOSTIC_BEGIN/END). Use those logs for troubleshooting; do not require routine manual testing.

`node --check plugins/loon/smart-selection/Smart_Selection.js`

`node plugins/loon/smart-selection/tests/smart-selection.test.js`

Mock tests cover group discovery, isolation, ranking, shared budget, failure backoff, route observation, selection safeguards, and quiet-hours boundaries. GitHub Actions runs plugin tests separately from rule updates. Device testing is required for Loon plugin parsing, background scheduling and actual selection writes.

References: [Loon Script API](https://nsloon.app/docs/Script/script_api/), [Plugin arguments](https://nsloon.app/docs/Plugin/), [Script syntax](https://nsloon.app/docs/Script/script_v2/), [Cloudflare speedtest](https://github.com/cloudflare/speedtest).

## RC.5 measurements

Exact membership wins. Narrow normalization of width, whitespace and explicit `节点(中转/直连)` spelling is accepted only for a unique candidate. Request and switch targets remain original candidate names; raw selection is checked again before writing. Unknown network sessions use the network-change trigger, not a guessed cellular field. Unknown-to-unknown changes that Loon does not report cannot be reliably detected. Supplemental endpoints require device validation. Larger-file results measure end-to-end HTTP throughput, not physical bandwidth. Sources: https://nsloon.app/docs/Script/script_api/ ; https://github.com/cloudflare/speedtest ; https://docs.rs/nd300/latest/src/nd_300/speedtest/cachefly.rs.html .

## Connection recovery

Minute cron (90 s script timeout), network change and normal quality checks share the existing storage lease. The health path uses only HEAD, one successful expected-status response suffices for current-node health, two explicit transport failures are needed to mark a node unavailable, and a candidate must pass both independent targets in the same run. No unreturned callback is treated as a confirmed fault. A candidate is verified within its original group, including exact/unique alias matching, live membership, raw selected name, network, quiet hours, lease and read-back. Failed writes have a five-minute retry hold. Successful recovery bypasses quality threshold and manual/cooldown holds, synchronizes quality control, and marks failed nodes for 30 minutes of ordinary probe/selection avoidance. Existing quality-only recovery remains when automatic failover is disabled. Auto selection off disables all automatic writes.

Reserve 20% of the selected overall daily budget for the health ledger; precharge 8 KB per HEAD as an estimate, never as measured transport bytes. Both ledgers share the overall budget and day rollover. The health path paces routine checks against remaining operating minutes, reserve and selected-node count, and keeps a share for fault confirmation. Manual and network-change checks may bypass pacing, not the budget. Ordinary download runs cannot spend the unused health reserve. Old state migrates with zero recovery charge, without resetting the existing daily total. Health tasks stop at 45 s nominal work window or 320 KB estimate per run. Quality runs prioritize health and yield between nodes when the guard window has elapsed; requests already in progress cannot be cancelled reliably. No event-driven detection of arbitrary application failures is exposed; actual latency depends on Loon scheduling, available budget and concurrent script completion. Device acceptance remains pending.
