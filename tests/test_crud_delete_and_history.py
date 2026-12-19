"""Tests for plan slot cancel, plan archive/soft-delete, and inventory optimistic-lock delete."""
from __future__ import annotations

from datetime import date, timedelta
from pathlib import Path

import pytest

from dietlens_mvp.errors import ToolError
from dietlens_mvp.models import InventoryItem, PlanItem
from dietlens_mvp.planning import PlanningService
from dietlens_mvp.store import InMemoryStore, SQLiteStore


def _make_store(kind: str, tmp_path: Path):
    return InMemoryStore() if kind == "memory" else SQLiteStore(tmp_path / "crud.db")


@pytest.mark.parametrize("kind", ["memory", "sqlite"])
def test_plan_remove_slot_archive_and_soft_delete(kind: str, tmp_path: Path):
    store = _make_store(kind, tmp_path)
    planning = PlanningService(store)
    tomorrow = (date.today() + timedelta(days=1)).isoformat()

    draft = planning.preview(
        "u-crud",
        start_date=tomorrow,
        days=1,
        servings=1,
        items=[
            PlanItem("it-1", tomorrow, "breakfast", "燕麦牛奶杯", "燕麦", 50, "g"),
            PlanItem("it-2", tomorrow, "lunch", "香煎鸡胸沙拉", "鸡胸肉", 150, "g"),
        ],
    )
    confirmed = planning.confirm(draft.plan_id)
    shopping = planning.generate_shopping_list(confirmed.plan_id)
    assert shopping.status == "active"

    # Remove single slot: closes only it-2 active ref and stales shopping list
    planning.remove_slot(confirmed.plan_id, "it-2")
    refs = store.list_active_meal_slots("u-crud")
    active_ids = {r.plan_item_id for r in refs if r.effective_to is None}
    closed_ids = {r.plan_item_id for r in refs if r.effective_to is not None}
    assert active_ids == {"it-1"}
    assert closed_ids == {"it-2"}
    assert store.get_shopping_list(shopping.list_id).status == "stale"

    # Removing an already-closed slot raises plan_slot_not_active
    with pytest.raises(ToolError) as exc:
        planning.remove_slot(confirmed.plan_id, "it-2")
    assert exc.value.code == "plan_slot_not_active"

    # Archive whole plan: closes remaining active slots & moves plan to archived history
    archived = planning.archive_plan(confirmed.plan_id)
    assert archived.status == "cancelled"
    assert archived.archive_state == "archived"
    assert all(r.effective_to is not None for r in store.list_active_meal_slots("u-crud"))
    reloaded = store.get_plan(confirmed.plan_id)
    assert reloaded.status == "cancelled"
    assert reloaded.archive_state == "archived"

    # Soft-delete archived plan: hides from active/history lists while keeping DB row
    deleted = planning.delete_plan(confirmed.plan_id)
    assert deleted.status == "cancelled"
    assert deleted.archive_state == "deleted"
    reloaded_deleted = store.get_plan(confirmed.plan_id)
    assert reloaded_deleted.status == "cancelled"
    assert reloaded_deleted.archive_state == "deleted"


@pytest.mark.parametrize("kind", ["memory", "sqlite"])
def test_inventory_delete_enforces_ownership_and_version(kind: str, tmp_path: Path):
    store = _make_store(kind, tmp_path)
    planning = PlanningService(store)

    saved = planning.inventory_upsert(
        InventoryItem("inv-1", "u-owner", "牛奶", "纯牛奶", 2, "瓶", version=1)
    )
    assert len(store.list_inventory("u-owner")) == 1

    # Wrong user rejected
    with pytest.raises(ToolError) as exc_owner:
        planning.inventory_delete("u-other", "inv-1", saved.version)
    assert exc_owner.value.code == "user_ownership_required"

    # Stale version rejected
    with pytest.raises(ToolError) as exc_ver:
        planning.inventory_delete("u-owner", "inv-1", saved.version + 1)
    assert exc_ver.value.code == "version_conflict"

    # Valid delete removes item cleanly
    result = planning.inventory_delete("u-owner", "inv-1", saved.version)
    assert result["deleted"] is True
    assert store.list_inventory("u-owner") == []

    # Deleting again raises inventory_not_found
    with pytest.raises(ToolError) as exc_missing:
        planning.inventory_delete("u-owner", "inv-1", saved.version)
    assert exc_missing.value.code == "inventory_not_found"
