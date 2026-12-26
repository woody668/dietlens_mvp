# 领域模型

当前代码围绕用户档案、计划、库存、实际用餐和微行动形成一组明确的业务对象。Harness 负责交互任务和恢复进度，不持有业务事实。

| 对象 / 类型 | 代码位置 | 业务职责 |
| --- | --- | --- |
| `Profile`, `ProfileDraft` | `models.py`、档案服务 | 用户偏好、过敏、忌口和编辑草稿。 |
| `Task`, `Context`, `Action`, `Event` | `models.py`、`harness.py` | 任务协调、候选动作、确认状态、反馈窗口和操作轨迹。 |
| `Plan`, `PlanItem`, `ActiveMealSlotRef` | `models.py`、`planning.py` | 计划版本、计划条目和按日期/餐次保存的生效来源。 |
| `ShoppingList`, `ShoppingListItem` | `models.py`、`planning.py` | 采购缺口、手工调整、购买状态和库存核对状态。 |
| `InventoryItem` | `models.py`、`planning.py` | 食材批次、单位、有效期和数量未知状态。 |
| `MealRecord` | `models.py`、`meal_records.py` | 用户确认后的实际用餐记录。 |
| `FoodObservation`, `FoodRecord` | `models.py`、`food.py` | 食品资料、来源和食品核对结果。 |
| `Decision`, `Execution` | `models.py`、微行动服务 | 微行动采纳决定与执行反馈。 |
| `TaskState`, `CareState` | `models.py`、Harness/状态模块 | 任务和照护流程的状态表示。 |

## 关键语义

- 计划、采购、库存和实际用餐分别保存，计划不会自动变成实际用餐记录。
- 同一食材可以存在多个库存批次，数量未知与数量为零是不同状态。
- 过敏和硬忌口属于用户档案约束，推荐、食品核对和微行动新增食材都要经过同一套约束检查。
- 微行动的反馈窗口固定为采纳后 24 小时。窗口内显示进行中，窗口结束后按冻结口径统计覆盖率。关联决策见 [ADR-001](decisions/ADR-001-feedback-window-24h.md)。
- 回顾读取已授权的用餐记录、计划和微行动反馈，并保留计划与实际之间的来源关系。
