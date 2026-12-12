# 系统架构

本页并列记录作业二初始设计和当前代码结构。除非有 Accepted ADR 或团队确认的验证结论，不将实现现状解释为最终架构决策。

## 作业二初始设计基线

作业二正式报告（第 3 章）采用模块化单体思路：React + TypeScript 前端通过 FastAPI 与后端交互；Harness 协调自然语言任务、草稿、确认与恢复；领域服务负责业务规则和数据写入。报告按领域职责拆分服务，并描述 SQLite 本地演示与 Supabase/Postgres 作为目标部署方向。模型/工具的候选理解与确定性业务判断分离，正式写入需按相应流程确认。

报告还设计了对象版本、操作键、事件轨迹和恢复点等一致性机制，并分别管理计划、清单、库存、实际餐食和微行动。具体模块职责与技术取舍以正式报告为准，见 [基线索引](../baseline/README.md)。

## 当前代码结构

```text
web/                         React 前端与 Vite 配置
backend/api_server.py        FastAPI 应用、配置、请求模型、路由及存储初始化
backend/dietlens_mvp/        Python 领域模型、Harness、存储及业务模块
backend/dietlens_mvp/migrations/ SQLite schema migrations
tests/                       Python 自动化测试
pyproject.toml               Python 包及开发依赖配置
```

Vite 将 `/api` 请求代理到本地 FastAPI 服务。`pyproject.toml` 将 Python 包映射到 `backend/`。仓库包含 SQLite 与内存存储实现；配置中可见存储和认证模式选择。此结构描述可见源码，不代表所有配置路径均已端到端验证。

## 部署与技术现状

- 本地开发入口见仓库根目录 `README.md`：FastAPI 默认监听 `127.0.0.1:8000`，前端通过 Vite 开发服务器运行。
- 数据库迁移脚本位于 `backend/dietlens_mvp/migrations/`；代码仓库当前未包含运行数据或食品参考数据文件。
- 当前仓库没有独立确认的云端部署环境、Supabase/Postgres 端到端证据或可访问的部署地址。
- 前端依赖清单位于 `web/package.json`；本次未安装依赖或运行构建。

## 已确认的设计改进

截至 2026-12-11，本次文档初始化没有形成新的 Accepted ADR，也没有基于 PoC 接受相对作业二的架构改进。代码中出现的实现选择先作为现状描述；有意改变设计时按 [ADR 规则](decisions/README.md)记录并在验证后更新本页。
