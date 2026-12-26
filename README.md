# DietLens MVP

DietLens 是一套响应式 Web 应用，用于在预算、时间、过敏和忌口等条件下比较餐食、规划餐次、核算采购与库存、记录实际摄入，并回顾微行动反馈。

当前仓库是作业三的可运行原型和 PoC 验证仓库。最终报告、PPT 和演示视频作为 Canvas 提交材料单独提供，报告中包含完整的设计说明、实验结果、生产演进路线和风险说明。

## 本地运行

准备 Python 3.11 或以上、Node.js 和 npm。打开两个终端，均从仓库根目录开始。

### 后端

```bash
python -m pip install -e '.[server,test]'
export DIETLENS_STORAGE=sqlite DIETLENS_AUTH_MODE=demo DIETLENS_DB=data/local_demo.db
python -m uvicorn backend.api_server:app --host 127.0.0.1 --port 8000
```

Windows PowerShell：

```powershell
python -m pip install -e ".[server,test]"
$env:DIETLENS_STORAGE = "sqlite"
$env:DIETLENS_AUTH_MODE = "demo"
$env:DIETLENS_DB = "data\local_demo.db"
python -m uvicorn backend.api_server:app --host 127.0.0.1 --port 8000
```

SQLite 数据库会在首次启动时创建。仓库包含本地食品样例数据，基本路径不需要模型密钥。

### 前端

```bash
cd web
npm ci
npm run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

浏览器打开 `http://127.0.0.1:5173`。前端开发服务器会把 `/api` 请求代理到本地后端。

手机端直接用手机浏览器访问电脑的局域网地址，例如 `http://192.168.1.20:5173`。桌面端使用左侧导航，手机端使用底部五项导航，依次为“今日饮食”“饮食计划”“食品核对”“食材库存”“饮食回顾”。手机端的“设置”通过首页顶部右侧齿轮进入。首页内部还可以通过“今日对话 / 今日概览”分页切换。

如需手机访问，将前端命令中的 `127.0.0.1` 改为 `0.0.0.0`，并让手机和电脑连接同一局域网。后端仍可保持绑定在 `127.0.0.1`，因为 Vite 会代理前端请求。

## 测试与 PoC

```bash
python -m pytest -q
python tests/run_pocs.py reproduce
python tests/report_contrasts.py
cd web
npm run build
```

最终复测基线为 341 项自动化测试通过，五项概念验证共 26 组通过。PoC 说明和结果保存在 `docs/evaluation/poc/`。

## 当前范围

当前版本覆盖偏好与过敏信息、手动和自然语言选餐、食品核对、餐次计划、采购差额、库存批次、实际记餐、微行动和周期回顾。当前原型使用 SQLite 与演示身份运行，托管数据库迁移、真实多租户运行、长期用户研究和图像识别效果评估不属于已完成范围。

## 仓库文档

- `docs/design/` 保存架构、领域模型和设计决策
- `docs/development/` 保存实现状态、风险、路线图和开发记录
- `docs/evaluation/poc/` 保存 PoC 设计、脚本对应说明和最终结果
