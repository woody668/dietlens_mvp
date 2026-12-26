# PoC 验证材料

本目录保存五项本地可复现的概念验证，以及最终结果 JSON。它们用于支撑报告中的安全边界、事务一致性、库存分配、微行动回顾和故障恢复结论。

## 结果总览

| PoC | 主题 | 结果 |
| --- | --- | --- |
| PoC-01 | 食品证据与推荐安全边界 | 4/4 通过，60 条结构化食品用例全部按预期分流，误放行和误拦截均为 0。 |
| PoC-02 | 计划版本与局部替换 | 6/6 通过，覆盖并发确认、冲突检测和原子事务。 |
| PoC-03 | 多批次共享库存与差额 | 5/5 通过，覆盖 FEFO、未知数量、单位隔离和多清单分配。 |
| PoC-04 | 微行动反馈窗口与周期回顾 | 5/5 通过，覆盖 24 小时窗口、跨周归属和反馈去重。 |
| PoC-05 | 复合任务与故障恢复 | 6/6 通过，覆盖幂等重放、并发、越权拦截和删除清理。 |

总计 26 组检查通过。最终结果见 [five_pocs_final_results.json](evidence/five_pocs_final_results.json)，补充复测见 [reproduce_results.json](evidence/reproduce_results.json) 和 [audit26_results.json](evidence/audit26_results.json)。

## 运行方式

从仓库根目录运行：

```bash
python tests/run_pocs.py reproduce
```

脚本使用本地 SQLite 和仓库内置样例数据，不需要外部模型服务。详细实验说明位于：

- [PoC-A：食品证据与推荐安全边界](PoC-A.md)
- [PoC-B：计划版本与局部替换](PoC-B.md)
- [PoC-03：多批次共享库存与多清单差额边界](PoC-03.md)
- [PoC-04：微行动状态机、迟到反馈与跨周回顾统计](PoC-04.md)
- [PoC-C：复合任务与故障恢复](PoC-C.md)
