# DietLens MVP

纯代码仓库：后端、前端和自动化测试。产品需求与系统设计以旧仓库中已提交的作业一、作业二材料为准，本仓库不复制那些文档。

## 后端

```powershell
python -m pip install -e ".[server,test]"
$env:DIETLENS_STORAGE = "sqlite"
$env:DIETLENS_AUTH_MODE = "demo"
$env:DIETLENS_DB = "data\local_demo.db"
python -m uvicorn backend.api_server:app --host 127.0.0.1 --port 8000
```

## 前端

```powershell
cd web
npm ci
npm run dev -- --host 127.0.0.1
```

## 测试

```powershell
python -m pytest -q
cd web
npm run build
```
