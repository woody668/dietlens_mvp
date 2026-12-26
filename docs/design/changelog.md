# 设计变更记录

本页只记录已经落地，并有自动化测试、PoC 或界面复核证据的设计变化。

| 日期 | 变更 | 工程原因 | 证据 |
| --- | --- | --- | --- |
| 2026-12-25 | 增加独立的确定性 intent 解析层，记录路由、规则、证据和 `write_authorized=false`。 | 将模型候选与业务写入授权明确分离，便于审查和回归。 | `tests/test_intent_resolution.py`、`tests/test_companion.py` |
| 2026-12-15 | 自由对话按意图选择介入程度，普通选餐不创建微行动任务。 | 减少无关追问，区分选餐、记录、反馈和回顾。 | `backend/dietlens_mvp/conversation.py`、相关自动化测试 |
| 2026-12-15 | 选餐与实际进食分开保存。选择可在 24 小时内补记，实际记录需再次确认。 | 避免把计划选择误写成已吃过的事实。 | `backend/dietlens_mvp/meal_records.py`、相关自动化测试 |
| 2026-12-14 | 计划确认、快速记餐和取消计划改为同一事务提交，并支持幂等重放。 | 防止业务写入成功但任务状态悬空。 | [PoC-B](../evaluation/poc/PoC-B.md)、[PoC-C](../evaluation/poc/PoC-C.md) |
| 2026-12-14 | 过敏和忌口校验统一覆盖食品查询、推荐和微行动新增食材，并支持中英文别名。 | 防止跨入口约束传播遗漏。 | [PoC-A](../evaluation/poc/PoC-A.md) |
| 2026-12-14 | 微行动反馈窗口固定为 24 小时。 | 固定跨日反馈、迟到反馈和周期覆盖率的统计口径。 | [ADR-001](decisions/ADR-001-feedback-window-24h.md)、[PoC-04](../evaluation/poc/PoC-04.md) |
