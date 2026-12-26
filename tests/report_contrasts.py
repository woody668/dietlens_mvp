"""Additional controlled comparisons for the Assignment 3 report. Run from project root."""
from datetime import date, timedelta
from pathlib import Path
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
from dietlens_mvp import DietLensAgent, Harness, SQLiteStore
from dietlens_mvp.intent_resolution import resolve_intent
from dietlens_mvp.planning import PlanningService, PlanItem, InventoryItem


def tomato_gap(first_expiry):
    with tempfile.TemporaryDirectory() as temp:
        store = SQLiteStore(str(Path(temp) / "case.db"))
        try:
            agent = DietLensAgent(Harness(store))
            agent.onboard("sample", budget=40, allergies=[], consents={"review_history": True})
            planning = PlanningService(store)
            def day(offset):
                return (date.today() + timedelta(days=offset)).isoformat()
            for i in (1, 3):
                plan = planning.preview("sample", start_date=day(i), days=1, servings=1, items=[
                    PlanItem(str(i), day(i), "午餐", "番茄面", "tomato", 100, "g", ingredient_name="番茄")])
                planning.confirm(plan.plan_id)
                planning.generate_shopping_list(plan.plan_id)
            for key, expiry in (("late", 7), ("early", first_expiry)):
                planning.inventory_upsert(InventoryItem(key, "sample", "tomato", "番茄", 100, "g", expires_on=day(expiry)))
            result = planning.cross_plan_summary("sample")[0]
            assert sorted(x.quantity for x in store.list_inventory("sample")) == [100, 100]
            return result["needed"]
        finally:
            store.close()


if __name__ == "__main__":
    for offset in (2, -1):
        gap = tomato_gap(offset)
        print("expiry offset", offset, "gap", gap)
        assert gap == (0 if offset == 2 else 100)
    for phrase in ("我吃了番茄面。", "如果吃了番茄面会怎样？", "我吃了番茄面，不用记。"):
        output = resolve_intent("record", ["番茄面"], phrase, source="model")
        print(phrase, output["intent"], output["write_authorized"])
        assert not output["write_authorized"]
