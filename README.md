# RoutingRules

RoutingRules 是面向多客户端的网络分流规则治理与自动化发布项目，采用可替换上游、配置化分类、统一数据模型和独立格式导出器。

RoutingRules is a cross-platform routing rule management and publishing framework with replaceable sources, policy-driven classification, a normalized rule model, and independent exporters.

## 架构 / Architecture

项目校验上游数据后，按统一模型整理规则，并对照上一版本检查覆盖变化。每个分类同时导出 Loon 和 sing-box 格式。

RoutingRules verifies upstream data, normalizes the rules and checks coverage against the previous release. Each category is exported for both Loon and sing-box.

![RoutingRules architecture / 项目架构](assets/architecture.svg)

## 规则分类 / Rule Categories

| 分类 / Category | 内容 / Coverage |
| --- | --- |
| US | 海外 AI 服务（含国产 AI 海外版）、Google 与 Meta 生态（Facebook、Instagram、WhatsApp、Threads 等）、全球财经与新闻媒体 / International AI services (including international editions of Chinese AI products), Google and Meta ecosystems (Facebook, Instagram, WhatsApp, Threads, etc.), financial news and international media |
| Crypto | 加密资产、交易所及其配套网站、API、静态资源和 CDN、第三方交易终端、钱包、行情分析、量化交易、历史行情与链上数据服务 / Crypto assets, exchanges and their supporting websites, APIs, static assets and CDNs, third-party trading clients, wallets, market analytics, algorithmic trading, historical market data and on-chain data services |
| Overseas | GitHub、国际网站及网络工具 / GitHub, international websites and online utilities |
| Direct | 国产 AI 国内版、中国大陆常用服务、银行、支付及 Apple 服务 / Mainland Chinese AI editions, services, banking, payments and Apple services |

## 订阅地址 / Subscriptions

选择客户端对应的格式，复制链接添加至远程规则或 Rule Set，为各分类配置所需的连接策略。

Choose the format for your client, copy its URL into a remote rule or rule set, and assign a connection policy to each category.

| 分类 / Category | Loon (LIST) | sing-box (SRS) | sing-box (JSON) |
| --- | --- | --- | --- |
| US | [US.list](https://raw.githubusercontent.com/GFStillpoint/RoutingRules/main/subscriptions/loon/US.list) | [US.srs](https://raw.githubusercontent.com/GFStillpoint/RoutingRules/main/subscriptions/sing-box/US.srs) | [US.json](https://raw.githubusercontent.com/GFStillpoint/RoutingRules/main/subscriptions/sing-box/US.json) |
| Crypto | [Crypto.list](https://raw.githubusercontent.com/GFStillpoint/RoutingRules/main/subscriptions/loon/Crypto.list) | [Crypto.srs](https://raw.githubusercontent.com/GFStillpoint/RoutingRules/main/subscriptions/sing-box/Crypto.srs) | [Crypto.json](https://raw.githubusercontent.com/GFStillpoint/RoutingRules/main/subscriptions/sing-box/Crypto.json) |
| Overseas | [Overseas.list](https://raw.githubusercontent.com/GFStillpoint/RoutingRules/main/subscriptions/loon/Overseas.list) | [Overseas.srs](https://raw.githubusercontent.com/GFStillpoint/RoutingRules/main/subscriptions/sing-box/Overseas.srs) | [Overseas.json](https://raw.githubusercontent.com/GFStillpoint/RoutingRules/main/subscriptions/sing-box/Overseas.json) |
| Direct | [Direct.list](https://raw.githubusercontent.com/GFStillpoint/RoutingRules/main/subscriptions/loon/Direct.list) | [Direct.srs](https://raw.githubusercontent.com/GFStillpoint/RoutingRules/main/subscriptions/sing-box/Direct.srs) | [Direct.json](https://raw.githubusercontent.com/GFStillpoint/RoutingRules/main/subscriptions/sing-box/Direct.json) |

### 快速开始 / Quick Start

**Loon:** 在规则设置中添加远程规则，填入 LIST 地址并选择策略。 / Add a remote rule using its LIST URL and select a policy.

**Karing:** 在分流规则中添加自定义规则组，填入 SRS 或 JSON 地址并选择策略。 / Create a custom diversion group, add the SRS or JSON rule-set URL, and select a policy.

建议优先匹配 US、Crypto 等专项规则，再匹配 Overseas、Direct 等基础规则。同层级的匹配顺序和默认策略由客户端配置。 / Match specialized rules (US and Crypto) before general rules (Overseas and Direct). Choose the order within each tier and the default policy in your client.

## 规则统计 / Rule Statistics

<!-- rule-statistics:start -->
**2027-01-01** · [校验通过 / Checks passed](reports/validation.json) **286/286**

<p align="center">
<picture><source media="(prefers-color-scheme: dark)" srcset="reports/figures/total-dark.svg"><img width="354" src="reports/figures/total.svg" alt="规则总量 / Total entries · 31,214"></picture>
<picture><source media="(prefers-color-scheme: dark)" srcset="reports/figures/change-dark.svg"><img width="354" src="reports/figures/change.svg" alt="每日净变动 / Daily net change · +106"></picture>
</p>

**Loon** 31,057 (+106) · **sing-box** 31,214 (+106)<br>
sing-box 另含 157 条域名正则规则。<br>
The sing-box export includes 157 additional domain regex rules.

<details>
<summary>分类明细与统计口径 / Breakdown and notes</summary>

#### 按分类统计 / By category

| 分类<br>Category | 条数<br>Total | 日变动<br>1d net | 10 日变动<br>10d net |
| :--- | ---: | ---: | ---: |
| US | 2,411 | 0 | +18 |
| Crypto | 587 | 0 | +2 |
| Overseas | 20,328 | 0 | +19 |
| Direct | 7,888 | +106 | +130 |
| **合计 / Total** | **31,214** | **+106** | **+169** |

总量为导出前各分类条数之和。跨分类去重后共 31,213 条。<br>
The total counts entries in each category before export. Removing duplicates leaves 31,213 distinct entries.

#### 每日条数与净变动 / Daily totals and net changes

| 日期 / Date | Loon | sing-box |
| :--- | ---: | ---: |
| 01-01 | 31,057 (+106) | 31,214 (+106) |
| 12-31 | 30,951 (+10) | 31,108 (+10) |
| 12-30 | 30,941 (+1) | 31,098 (+1) |
| 12-29 | 30,940 (+43) | 31,097 (+44) |
| 12-28 | 30,897 (0) | 31,053 (0) |
| 12-27 | 30,897 (0) | 31,053 (0) |
| 12-26 | 30,897 (+2) | 31,053 (+2) |
| 12-25 | 30,895 (+6) | 31,051 (+6) |
| 12-24 | 30,889 (0) | 31,045 (0) |
| 12-23 | 30,889 (0) | 31,045 (0) |

按 UTC+8 统计，括号内为较前一日的净变动。2026-12-22 的基数为 Loon 30,889 条、sing-box 31,045 条。<br>
Days use UTC+8. Parentheses show daily changes. On 2026-12-22, Loon had 30,889 entries and sing-box had 31,045.

#### 分流校验 / Routing checks

Loon 143/143 · sing-box 143/143

校验仅覆盖分流匹配结果，不涉及网络连通性或速度。<br>
These checks verify rule matches. They do not measure connectivity or speed.

[统计数据 / Statistics](reports/statistics.json) · [冲突报告 / Conflicts](reports/conflicts.md) · [校验结果 / Validation](reports/validation.json)

</details>
<!-- rule-statistics:end -->

## 规则质量 / Rule Quality

构建时移除基础规则中与专项规则完全相同的条目。同层级规则的重复项以及域名后缀、关键词、IP 网段等匹配范围重叠项保留，由客户端处理优先级。

Exact duplicates of specialized rules are removed from general rule sets during the build. Duplicates within each tier and detected domain, keyword and IP range overlaps remain available for client-side priority selection.

[冲突报告 / Conflict report](reports/conflicts.md) · [结构化数据 / JSON](reports/conflicts.json)

## 特殊分流 / Policy overrides

中国大陆住宅物业、智慧停车、门禁、生活缴费、家政及本地生活服务使用 Direct。优先利用上游已有覆盖，仅补充经核实的独立服务域名；不将公共云、CDN 或短链平台整域强制直连。 / Mainland property, parking, access control, utilities, household and local-life services use Direct; verified service domains supplement upstream coverage without blanket overrides of shared cloud, CDN or short-link platforms.

AI 分流以服务面向的市场和实际区域入口为准，而非厂商国籍：国产 AI 国内版走 Direct，海外版及独立国际 API 走 US；共用入口不按域名后缀或厂商国籍强行拆分。 / Route AI by service edition and regional endpoint, not vendor nationality: mainland editions use Direct, international editions and dedicated international APIs use US. Shared endpoints are not split solely by TLD or vendor nationality.

使用 `config/policies.json` 引用上游服务分类，通过 `config/overrides.json` 添加、指定归属或排除个别规则。规则范围冲突仍需遵循客户端顺序。 / Map upstream service categories in `config/policies.json`; add, assign or exclude individual matches in `config/overrides.json`. Runtime precedence remains client-controlled for overlapping ranges.

## 规则扩展与插件 / Rule Extensions & Plugins

针对特定网络场景，项目同时提供可独立启用的客户端规则插件。 / The project also provides independently enabled rule plugins for specialized network scenarios.

| 客户端 / Client | 插件 / Plugin | 功能 / Features |
| --- | --- | --- |
| Loon | [Device Loopback](https://raw.githubusercontent.com/GFStillpoint/RoutingRules/main/plugins/loon/Device_Loopback.plugin) | 通过 Loon 处理本地开发服务的回环连接，使兼容的 iOS 开发工具能够在使用 Loon 时访问本地服务，避免为此反复切换 LocalDevVPN。 / Handles local development loopback traffic through Loon, allowing compatible iOS development tools to access local services without repeatedly switching to LocalDevVPN. |
| Loon | [Smart Selection](https://raw.githubusercontent.com/GFStillpoint/RoutingRules/main/plugins/loon/Smart_Selection.plugin) · [使用说明 / Guide](plugins/loon/smart-selection/README.md) | 速度优先的统一评价、分级测速、可选故障恢复、动态流量预算与计费倍率、休眠和切换通知。 / Speed-first uniform scoring, adaptive probes, optional failover, quota multipliers, quiet hours and notifications. |

在 Loon 的插件页面添加对应链接即可使用。 / Add the plugin URL in Loon's plugin settings.

## 自动更新 / Automatic Updates

每天核对上游正式版本及 SHA-256 校验值。订阅与统计报告通过校验后一起发布。检查失败时保留上一有效版本。

The daily build verifies the upstream release and its SHA-256 checksum. Subscriptions and statistics are published together after validation. A failed build leaves the last valid release in place.

更新计划 / Schedule: **00:17 UTC (08:17 UTC+8)**

## 项目结构 / Project Structure

| 目录 / Directory | 用途 / Purpose |
| --- | --- |
| [config/](config/) | 数据来源、分类、例外及验证标准 / Sources, policies, overrides and validation |
| [subscriptions/](subscriptions/) | 按客户端格式发布的规则 / Client-specific subscriptions |
| [scripts/](scripts/) | 统一规则整理及各格式生成 / Shared rule processing and format-specific exporters |
| [plugins/](plugins/) | 客户端规则扩展 / Client-specific rule plugins |
| [reports/](reports/) | 规则统计图表、历史数据与质量报告 / Statistics, figures and quality reports |
| [assets/](assets/) | 项目文档图示 / Documentation diagrams |
| [.github/workflows/](.github/workflows/) | 自动更新与发布 / Automated updates and publishing |

主要来源为 [V2Fly Domain List Community](https://github.com/v2fly/domain-list-community)，使用官方展开后的正式发布数据（MIT，见 [许可声明](LICENSES/V2Fly-MIT.txt)）。 / The primary source is V2Fly's officially flattened release data (MIT; see license notice). Necessary explicit exceptions are recorded in config/overrides.json. Routing matches do not imply trust or endorsement. Domain regular expressions are exported to sing-box where supported; Loon-specific and sing-box-specific limitations are listed in the audit. / 域名正则按客户端能力导出，格式差异见审计报告。

欢迎通过 Issues 或 Pull Requests 提供建议与补充规则。 / Suggestions and contributions are welcome through Issues and Pull Requests.
