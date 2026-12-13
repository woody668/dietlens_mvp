# 作业三交付追踪

本页依据作业三官方要求建立证据追踪入口，不是最终报告。官方要求文件及交付边界见[正式基线](../baseline/README.md)。状态表示交付准备程度，不代表相关功能是否已实现。

## 九项成果

| # | 官方成果 | 项目证据入口 | 当前状态 | 尚缺成果 | 最后核验 |
| --- | --- | --- | --- | --- | --- |
| 1 | Summary（约 500 词）：构建内容、经验、相对 Part II 的设计演化、当前状态 | 本表；`development/status.md`、`design/changelog.md` | 未开始 | 依据最终证据撰写总结 | 2026-12-11 |
| 2 | Refined Design：更新后的逻辑/部署/技术架构、图、决策及相对 Part II 的变更记录 | `design/architecture.md`、`design/domain-model.md`、`design/decisions/`、`design/changelog.md` | M4 回顾口径及 Action 扩展已映射到领域模型；当前为实现校正与待确认参数，没有新增已接受 ADR | 团队复核 24 小时反馈窗口；如确认是产品规则，补 ADR 与变更记录；更新最终设计视图 | 2026-12-12 |
| 3 | Prototype and PoC：代码仓库链接、运行说明、实现覆盖/未覆盖范围，若有则含部署信息 | 新仓库根目录 `README.md`、`development/status.md`、[验证问题与 PoC 安排](../evaluation/poc/README.md)、工程验证记录 | M0–M4 主路径已有浏览器记录；本轮自动化回归 253 passed、Web 构建通过。11 项问题已分为 3 项重点 PoC、5 项常规验证、3 项视时间研究；PoC 和部署尚无完成结果 | 本轮新增交互浏览器复核；按方案审阅流程完成重点 PoC；Postgres/在线部署验证及最终覆盖说明 | 2026-12-13 |
| 4 | PoC Evaluation：设计问题、方法、结果及对最终方案的影响 | [作业二 11 项验证问题与分类](../evaluation/poc/README.md)、`evaluation/poc/`、`design/decisions/` | 已建立验证目录和分类：重点 PoC 为食品证据安全、计划版本与局部替换、复合任务与恢复；三项均未执行，当前无 PoC 结论 | 审阅并批准具体方案，按模块就绪情况执行；记录真实数据、分析、限制及设计影响；资源不足事项如实标注未开展 | 2026-12-13 |
| 5 | Progress toward Production System：完成项、待设计/实现项、后续实际计划 | `development/status.md`、`development/roadmap.md`、`development/risks.md` | 全量 Python 回归 253 passed、Web 构建通过；M2–M4 新增交互仍待浏览器回归 | M5 端到端、PoC、Postgres 和在线部署；补充异常态和移动端验证 | 2026-12-13 |
| 6 | Agentic Development Reflection：AI 编码/Agentic 使用、审查验证、迭代结果、成败经验；适用时说明 Harness | `development/worklog.md`、`evaluation/validation/` | 已记录 M0–M4 开发、Harness 边界、真实模型调用、故障模拟、自动化验证和本轮新增交互的浏览器验证范围 | 作业结束时基于完整工作日志总结收益、局限及人工审查方式 | 2026-12-13 |
| 7 | Open Issues and Risks：未解决缺口、问题和潜在风险 | `development/risks.md` | 已更新 M2 恢复、M4 模型/反馈、浏览器覆盖及费用证据风险 | 团队复核影响、状态、处理和剩余风险 | 2026-12-13 |
| 8 | AI Tools Reflection：工具及贡献、优势局限、质量可靠性和效用评价 | `development/worklog.md`、最终总结材料待定 | 已记录本轮 AI 工具的实际用途与验证边界；整体反思待总结 | 基于整个作业阶段真实使用经历完成批判性反思 | 2026-12-11 |
| 9 | Team Member Contributions：每位成员对设计、开发、评估和整体方案的贡献 | 最终作业材料待定；作业二贡献仅作为历史正式记录 | 作业三贡献未记录 | 团队核实的作业三实际贡献；不得沿用作业二分工推断 | 2026-12-11 |

## 展示与提交要求

开发前整体审查已形成：[DietLens 项目整体审查](../project-review.md)。报告包含需求/设计/实现映射、当前测试证据、托管存储缺口和待团队讨论的问题；它不代表新的设计决策或 PoC 结果。

- 课堂展示安排在第 15 或第 16 周，具体场次由 Canvas 公布；每组 12 分钟，含问答，全体成员出席。
- 建议约 10 分钟展示和演示，预留问答时间；内容覆盖 refined design、关键决策、PoC 问题和结果、系统演示、AI coding/Harness（如适用）及开放问题。
- 需准备录制演示视频作为现场演示失败时的备选；slides 和 demo videos 须在展示场次开始前上传 Canvas。
- 最终材料通过 Canvas 提交，截止时间为 **2027-01-01 19:00**。正式要求还包括代码、设计文件和相应支持材料。
- 将展示反馈和问答纳入最终材料，并在提交前核对其对设计、风险、计划或结论的影响。

## 完成交付前检查

- 九项成果均有真实证据和明确状态；没有证据的内容保持待完成。
- 设计图、ADR 和变更记录与实际接受的设计及 PoC 结果一致。
- 代码链接和运行说明在干净环境中核验；演示视频和 slides 已按时上传。
- 团队成员贡献由团队核实；AI 工具反思来自实际使用记录。
- 展示反馈与问答已经纳入最终 artifacts。
