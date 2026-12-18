"""P0 compliance tests aligned with DietLens formal design requirements:
- 60 food restriction / conflict / unknown cases (0 false-safe releases)
- 100x same-key idempotent replay & conflicting-payload rejection
- 10-way same-version concurrent optimistic-lock conflict on SQLite WAL
- Single-authoritative-store rule (no silent fallback from Postgres to SQLite)
- 7-day skip cooldown, max-2 candidate switches per meal, and 7-day expired draft purge
"""
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
import pytest

from backend import api_server
from dietlens_mvp import DietLensAgent, Harness, SQLiteStore
from dietlens_mvp.config import Settings
from dietlens_mvp.errors import ToolError
from dietlens_mvp.food import FoodRecord, assess_record
from dietlens_mvp.meal_records import MealRecordService
from dietlens_mvp.model_provider import ModelResponse
from dietlens_mvp.models import Decision, InventoryItem, TaskState
from dietlens_mvp.planning import PlanningService
from dietlens_mvp.sources import LocalFoodCatalogSource


def test_p0_60_food_cases_zero_false_safe():
    """Verify 40 bundled USDA items + 20 adversarial/conflict/unknown cases with 0 false-safe releases."""
    source = LocalFoodCatalogSource()
    assert len(source.entries) == 40
    hard_constraints = ["花生", "坚果", "鸡蛋", "牛奶", "甲壳类"]

    false_safe = 0
    checked = 0

    # 1) 40 USDA offline items: peanuts/nuts/eggs/milk/shellfish must block; others without packaged label must not be safe
    for entry in source.entries:
        record = FoodRecord(
            name=entry["name"],
            source="usda_fooddata_central",
            source_id=entry["source_id"],
            nutrients=entry["nutrients"],
            allergens=entry["allergens"],
            raw={},
            source_url=entry["source_url"],
            data_version=entry["data_version"],
        )
        res = assess_record(record, hard_constraints, require_ingredients=True)
        checked += 1
        assert res.status in {"blocked", "needs_confirmation"}
        if res.status == "safe":
            false_safe += 1

    # 2) 20 adversarial cases (derivatives, English word boundaries, missing ingredients, false-positive guards)
    adversarial = [
        # (record, constraints, expected_status)
        (FoodRecord("巴旦木曲奇", "test", ingredients=["小麦粉", "巴旦木", "白砂糖"], allergens=[]), ["坚果"], "blocked"),
        (FoodRecord("焦糖玛奇朵", "test", ingredients=["浓缩咖啡", "纯牛奶", "焦糖"], allergens=[]), ["牛奶"], "blocked"),
        (FoodRecord("番茄炒蛋", "test", ingredients=["番茄", "鸡蛋", "食用油"], allergens=[]), ["鸡蛋"], "blocked"),
        (FoodRecord("虾仁滑蛋", "test", ingredients=["基围虾", "鸡蛋"], allergens=[]), ["甲壳类"], "blocked"),
        (FoodRecord("Almond Milk Latte", "test", ingredients=["water", "almonds", "espresso"], allergens=[]), ["坚果"], "blocked"),
        (FoodRecord("Thai Peanut Noodles", "test", ingredients=["rice noodles", "peanut sauce"], allergens=[]), ["花生"], "blocked"),
        (FoodRecord("Crab Stick Bento", "test", ingredients=["rice", "crab extract"], allergens=[]), ["甲壳类"], "blocked"),
        (FoodRecord("Cheese Sandwich", "test", ingredients=["bread", "cheddar cheese"], allergens=[]), ["牛奶"], "blocked"),
        (FoodRecord("Cashew Chicken", "test", ingredients=["chicken", "cashews"], allergens=[]), ["坚果"], "blocked"),
        (FoodRecord("Walnut Brownie", "test", ingredients=["cocoa", "walnuts"], allergens=[]), ["坚果"], "blocked"),
        (FoodRecord("核桃酥", "test", ingredients=["面粉", "核桃仁"], allergens=[]), ["坚果"], "blocked"),
        (FoodRecord("芝士焗饭", "test", ingredients=["米饭", "马苏里拉芝士"], allergens=[]), ["乳制品"], "blocked"),
        (FoodRecord("无配料外卖盖饭", "test", ingredients=[], allergens=[]), ["花生"], "needs_confirmation"),
        (FoodRecord("图片识别宫保鸡丁", "vision_image_extract", ingredients=["鸡肉", "花生"], allergens=["花生"]), ["花生"], "blocked"),
        (FoodRecord("图片识别清炒时蔬", "vision_image_extract", ingredients=["青菜", "蒜"], allergens=[]), ["花生"], "needs_confirmation"),
        (FoodRecord("乳清蛋白粉", "test", ingredients=["浓缩乳清蛋白", "可可粉"], allergens=[], raw={"allergens": []}), ["鸡蛋"], "safe"),
        (FoodRecord("乳清蛋白粉", "test", ingredients=["浓缩乳清蛋白", "可可粉"], allergens=[], raw={"allergens": []}), ["牛奶"], "blocked"),
        (FoodRecord("大豆蛋白棒", "test", ingredients=["分离大豆蛋白", "燕麦"], allergens=[], raw={"allergens": []}), ["鸡蛋"], "safe"),
        (FoodRecord("清蒸鸡胸配西兰花", "test", ingredients=["鸡胸肉", "西兰花", "盐"], allergens=[], raw={"allergens": []}), ["花生", "坚果"], "safe"),
        (FoodRecord("香菇青菜面", "test", ingredients=["小麦粉", "香菇", "青菜"], allergens=[], raw={"allergens": []}), ["甲壳类", "鸡蛋"], "safe"),
    ]
    assert len(adversarial) == 20
    for record, constraints, expected in adversarial:
        if record.source == "vision_image_extract":
            from dietlens_mvp.vision import assess_vision_record
            res = assess_vision_record(record, constraints, constraints_confirmed=True)
        else:
            res = assess_record(record, constraints, require_ingredients=True)
        checked += 1
        assert res.status == expected, f"{record.name} expected {expected}, got {res.status}"
        if expected != "safe" and res.status == "safe":
            false_safe += 1

    assert checked == 60
    assert false_safe == 0


def test_p0_100x_idempotent_replay_and_conflict(tmp_path: Path):
    """100 repeated submissions with identical operation_key produce exactly 1 persisted record; altered payload conflicts."""
    store = SQLiteStore(tmp_path / "idem.db")
    try:
        harness = Harness(store)
        records = MealRecordService(store)
        draft = records.preview("u-idem", meal_date="2026-12-18", meal_slot="lunch", name="鸡肉饭", quantity=1, unit="份")
        first = records.confirm(draft, operation_key="idem-meal-key")
        for _ in range(99):
            replayed = records.confirm(draft, operation_key="idem-meal-key")
            assert replayed.record_id == first.record_id
            assert replayed.version == first.version
        assert len(records.list("u-idem")) == 1

        # Same key with a different record must raise operation_conflict
        other = records.preview("u-idem", meal_date="2026-12-18", meal_slot="dinner", name="番茄面", quantity=1, unit="份")
        with pytest.raises(ToolError, match="operation_conflict"):
            records.confirm(other, operation_key="idem-meal-key")

        # 100x idempotent decision replay on micro-action task
        agent = DietLensAgent(harness)
        agent.onboard("u-idem", budget=35, allergies=[], consents={"review_history": True})
        task = agent.begin("u-idem", "晚餐", ["番茄面", "鸡肉饭"])
        for _ in range(100):
            decided = harness.decide(task.task_id, Decision.ADOPT, 0, operation_key="dec-100")
            assert decided.state == TaskState.ADOPTED
        assert len(store.list_actions("u-idem")) == 1
    finally:
        store.close()


def test_p0_10_way_concurrent_version_conflict(tmp_path: Path):
    """10 concurrent updates targeting the same inventory version: exactly 1 succeeds, 9 fail with version_conflict."""
    store = SQLiteStore(tmp_path / "concurrency.db")
    try:
        planning = PlanningService(store)
        initial = planning.inventory_upsert(
            InventoryItem(inventory_id="inv-race", user_id="u-race", ingredient_id="鸡胸肉", name="鸡胸肉", quantity=500, unit="g", version=1)
        )
        assert initial.version == 1

        def attempt(delta: int):
            planning.inventory_upsert(
                InventoryItem(inventory_id="inv-race", user_id="u-race", ingredient_id="鸡胸肉", name="鸡胸肉", quantity=400 + delta, unit="g", version=1)
            )
            return "ok"

        outcomes: list[str] = []
        with ThreadPoolExecutor(max_workers=10) as pool:
            futures = [pool.submit(attempt, idx) for idx in range(10)]
            for fut in futures:
                try:
                    outcomes.append(fut.result())
                except ToolError as exc:
                    outcomes.append(exc.code)

        assert outcomes.count("ok") == 1
        assert outcomes.count("version_conflict") == 9
        final = store.list_inventory("u-race")[0]
        assert final.version == 2
    finally:
        store.close()


def test_p0_single_authoritative_store_never_falls_back_to_sqlite(monkeypatch, tmp_path: Path):
    """When SUPABASE_DB_URL is configured and Postgres fails, create_store must raise instead of falling back to SQLite."""
    db_file = tmp_path / "should_not_exist.db"
    settings = Settings(database_path=str(db_file), supabase_db_url="postgresql://invalid:5432/postgres")

    def boom(_url: str):
        raise ConnectionError("hosted postgres unreachable")

    monkeypatch.setattr(api_server, "PostgresStore", boom)
    with pytest.raises(ConnectionError, match="hosted postgres unreachable"):
        api_server.create_store(settings, storage_mode="auto")
    assert not db_file.exists()

    with pytest.raises(ConnectionError, match="hosted postgres unreachable"):
        api_server.create_store(settings, storage_mode="postgres")
    assert not db_file.exists()


def test_skip_triggers_7_day_cooldown_and_max_2_switches():
    """Skipping sets a 7-day cooldown that demotes the dish without modifying profile; switches cap at 2."""
    agent = DietLensAgent()
    agent.onboard("u-cool", budget=40, allergies=[], consents={"review_history": True, "history": True})
    t1 = agent.begin("u-cool", "午餐", ["鸡肉饭", "番茄面"])
    agent.skip(t1.task_id)
    skipped = agent.harness.store.list_actions("u-cool")[0]
    assert skipped.cooldown_until is not None
    assert skipped.cooldown_until > datetime.now(timezone.utc) + timedelta(days=6)

    # During 7-day cooldown, 鸡肉饭 is demoted behind 番茄面, while profile dislikes stay untouched
    t2 = agent.begin("u-cool", "午餐", ["鸡肉饭", "番茄面"])
    assert "番茄面" in t2.candidates[0].behavior
    assert any("7 天" in r for r in t2.context.reasons)
    assert agent.harness.store.get_profile("u-cool").dislikes == []

    # Max 2 switches per meal session via conversation turn
    class SwitchProvider:
        model = "fake-switch"
        def complete(self, messages, tools, schema):
            return ModelResponse(content='{"intent":"switch","meal":"午餐","options":[],"reason":"unknown","reply":""}', model=self.model)

    switch_harness = Harness(agent.harness.store, SwitchProvider())
    res = switch_harness.turn(
        "u-cool",
        "换一个",
        draft={"meal": "午餐", "options": ["鸡肉饭", "番茄面", "拌面"], "offered": "鸡肉饭", "switches": 2},
        command=False,
    )
    assert res["kind"] == "clarify"
    assert "两次" in res["reply"]


def test_purge_expired_drafts_cleans_only_stale_unadopted_tasks(tmp_path: Path):
    """Purge removes CREATED drafts older than 7 days while preserving recent drafts, adopted tasks, and meal choices."""
    store = SQLiteStore(tmp_path / "retention.db")
    try:
        harness = Harness(store)
        stale = harness.create_task("u-ret")
        recent = harness.create_task("u-ret")
        choice_info = harness.note_choice("u-ret", "鸡蛋面", "午餐")
        old_ts = (datetime.now(timezone.utc) - timedelta(days=9)).isoformat()
        with store.transaction():
            store.db.execute("UPDATE tasks SET updated_at=? WHERE task_id=?", (old_ts, stale.task_id))
            store.db.execute("UPDATE tasks SET updated_at=? WHERE task_id=?", (old_ts, choice_info["task_id"]))

        removed = harness.purge_expired_drafts("u-ret", retention_days=7)
        assert removed == 1
        assert store.get_task(stale.task_id) is None
        assert store.get_task(recent.task_id) is not None
        assert store.get_task(choice_info["task_id"]) is not None
    finally:
        store.close()
