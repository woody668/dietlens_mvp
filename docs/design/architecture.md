# 系统架构

DietLens 采用前后端分离的模块化单体结构。React + TypeScript 前端通过 FastAPI 与 Python 领域服务交互，SQLite 作为本地演示环境的权威数据存储。Vite 开发服务器把 `/api` 请求代理到本地 FastAPI 服务。

## 代码边界

```text
web/                         React 前端、页面组件、状态和 Vite 配置
backend/api_server.py        FastAPI 应用、配置、请求模型、路由和存储初始化
backend/dietlens_mvp/        领域模型、Harness、确定性规则、业务服务和存储
backend/dietlens_mvp/migrations/ SQLite schema migrations
tests/                       自动化测试和五项 PoC 脚本
pyproject.toml               Python 包配置和可选依赖
```

## 交互与写入边界

自然语言入口由 `conversation.py` 生成结构化候选。`intent_resolution.py` 对候选执行确定性证据检查，给出路由、规则和证据摘要。模型只生成候选，不直接调用写入工具。

Harness 负责任务状态、确认门控、恢复和幂等重放。领域服务负责食品核对、计划、采购、库存、实际记餐、微行动和回顾。任何会改变业务事实的操作都经过明确确认或对应的权限门控。选餐结果可以保存为可补记的选择，实际餐食记录在用户确认后写入。

## 数据与并发

本地运行默认使用 SQLite。存储层包含迁移脚本、事务边界、版本校验和操作回执。计划确认、快速记餐和取消计划等跨对象操作在同一事务内提交。并发请求通过请求上下文隔离当前用户和任务，避免跨请求状态污染。

食品资料、过敏和忌口校验使用确定性规则。模型输出和候选标签不能绕过过敏、授权、版本或确认门控。

## 当前运行边界

- 后端默认监听 `127.0.0.1:8000`，前端默认监听 `127.0.0.1:5173`。
- 演示模式使用本地 SQLite 和演示用户，不需要模型 API key。
- 数据库路径可通过 `DIETLENS_DB` 指定，首次启动会自动创建父目录和数据库。
- `backend/dietlens_mvp/data/food_catalog.json` 随 Python 包提供本地食品样例。
- 仓库没有声称已经部署可访问的云端环境。Supabase/Postgres 是配置和迁移层支持的生产演进方向。
