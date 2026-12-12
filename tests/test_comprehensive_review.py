from datetime import date
from datetime import datetime, timezone

import pytest

from dietlens_mvp import Harness, InMemoryStore
from dietlens_mvp.comprehensive_review import ComprehensiveReviewService, resolve_period
from dietlens_mvp.errors import ToolError
from dietlens_mvp.meal_records import MealRecordService
from dietlens_mvp.models import MealRecord, PlanItem
from dietlens_mvp.models import Execution
from dietlens_mvp.planning import PlanningService


def setup_user():
    store = InMemoryStore()
    from dietlens_mvp import DietLensAgent, Harness
    agent = DietLensAgent(Harness(store))
    agent.onboard("u", budget=30, allergies=[], consents={"review_history": True})
    return store, PlanningService(store), MealRecordService(store), ComprehensiveReviewService(store)


def test_period_boundaries():
    assert resolve_period("day", "2026-11-04") == (date(2026, 11, 4), date(2026, 11, 4))
    assert resolve_period("week", "2026-11-04") == (date(2026, 11, 2), date(2026, 11, 8))
    assert resolve_period("month", "2026-11-04") == (date(2026, 11, 1), date(2026, 11, 30))
    with pytest.raises(ToolError, match="invalid_review_period"):
        resolve_period("quarter", "2026-11-04")


def test_review_keeps_plan_actual_and_unknown_separate():
    store, plans, records, review = setup_user()
    items = [PlanItem("b", "2026-11-04", "早餐", "燕麦", "oat", 50, "g"),
             PlanItem("l", "2026-11-04", "午餐", "鸡肉饭", "chicken", 1, "份"),
             PlanItem("d", "2026-11-04", "晚餐", "番茄面", "tomato", 1, "份")]
    plan = plans.preview("u", start_date="2026-11-04", days=1, servings=1, items=items)
    plans.confirm(plan.plan_id)
    saved = records.confirm(records.preview(user_id="u", meal_date="2026-11-04", meal_slot="午餐", name="鸡肉饭"))
    result = review.generate("u", period="day", anchor_date="2026-11-04")
    assert result["plan"]["planned_meals"] == 3
    assert result["actual"]["recorded_meals"] == 1
    assert result["actual"]["coverage"]["value"] is None
    assert result["actual"]["coverage"]["status"] == "unknown"
    assert result["actual"]["plan_record_count"] == {"recorded_meals": 1, "planned_meals": 3}
    assert result["nutrition"]["coverage"]["value"] is None
    assert result["nutrition"]["coverage"]["status"] == "unknown"
    assert result["nutrition"]["unknown"] == 1
    assert result["actual"]["records"][0]["record_id"] == saved.record_id
    assert len(result["timeline"]) == 3
    assert sum(item["status"] == "same_slot" for item in result["timeline"]) == 1
    assert sum(item["status"] == "planned" for item in result["timeline"]) == 2
    assert result["source"] == "deterministic_template"


def test_zero_denominator_is_not_zero_ratio_and_consent_is_required():
    store, _, _, review = setup_user()
    result = review.generate("u", period="day", anchor_date="2026-11-04")
    assert result["actual"]["coverage"]["value"] is None
    assert result["nutrition"]["coverage"]["value"] is None
    store.profiles["u"].consents["review_history"] = False
    with pytest.raises(ToolError, match="review_consent_required"):
        review.generate("u", period="day", anchor_date="2026-11-04")


def test_frozen_period_does_not_count_later_feedback():
    store, _, _, review = setup_user()
    from dietlens_mvp import DietLensAgent
    agent = DietLensAgent(Harness(store))
    task = agent.begin("u", "午餐", ["鸡肉饭"])
    agent.adopt(task.task_id)
    action = store.list_actions("u")[0]
    action.created_at = datetime(2026, 11, 4, 9, tzinfo=timezone.utc)
    action.execution = Execution.COMPLETE
    action.feedback_history = [{"execution": "complete", "recorded_at": "2026-11-05T09:00:00+00:00", "version": 2, "note": ""}]
    store.actions[action.action_id] = action
    result = review.generate("u", period="day", anchor_date="2026-11-04")
    assert result["actions"]["completed"] == 0
    assert result["actions"]["feedback_received"] == 0


def test_review_emits_explanatory_insights_for_plan_gap_and_unknown_quantity():
    store, plans, records, review = setup_user()
    items = [PlanItem("b", "2026-11-04", "早餐", "燕麦", "oat", 50, "g"),
             PlanItem("l", "2026-11-04", "午餐", "鸡肉饭", "chicken", 1, "份")]
    plan = plans.preview("u", start_date="2026-11-04", days=1, servings=1, items=items)
    plans.confirm(plan.plan_id)
    records.confirm(records.preview(user_id="u", meal_date="2026-11-04", meal_slot="午餐", name="临时的一餐"))
    result = review.generate("u", period="day", anchor_date="2026-11-04")
    kinds = {item["kind"] for item in result["insights"]}
    assert "plan_gap" in kinds
    assert "unknown_quantity" in kinds
    assert all(item["body"] and item["evidence"] for item in result["insights"])



def test_at09_feedback_window_metrics_and_performed_week_north_star():
    store, _, _, review = setup_user()
    from dietlens_mvp import DietLensAgent
    agent = DietLensAgent(Harness(store))
    outcomes = ["complete", "complete", "partial", "not_done", "unknown"]
    for index, outcome in enumerate(outcomes):
        task = agent.begin("u", "??", [f"????{index}"])
        agent.adopt(task.task_id)
        action = store.list_actions("u")[-1]
        action.decision_at = datetime(2026, 12, 7, 10, tzinfo=timezone.utc)
        action.feedback_window_ends_at = datetime(2026, 12, 8, 10, tzinfo=timezone.utc)
        action.execution = Execution(outcome)
        action.feedback_history = [{
            "execution": outcome,
            "performed_at": "2026-12-09" if outcome == "complete" else None,
            "note": "",
            "version": 2,
            "recorded_at": "2026-12-08T09:00:00+00:00",
        }]
        store.actions[action.action_id] = action

    result = review.generate("u", period="week", anchor_date="2026-12-10")

    assert result["actions"]["closed_adoptions"] == 5
    assert result["actions"]["feedback_received"] == 4
    assert result["actions"]["completed"] == 2
    assert result["actions"]["feedback_coverage"]["value"] == 0.8
    assert result["actions"]["completion_among_feedback"]["value"] == 0.5
    assert result["north_star"]["value"] == 2
    assert result["north_star"]["period_basis"] == "performed_at"
    assert result["period"]["timezone"] == "Asia/Shanghai"


def test_late_correction_updates_performed_week_but_keeps_feedback_window_frozen():
    store, _, _, review = setup_user()
    from dietlens_mvp import DietLensAgent
    agent = DietLensAgent(Harness(store))
    task = agent.begin("u", "??", ["???"])
    agent.adopt(task.task_id)
    action = store.list_actions("u")[0]
    action.decision_at = datetime(2026, 12, 7, 10, tzinfo=timezone.utc)
    action.feedback_window_ends_at = datetime(2026, 12, 8, 10, tzinfo=timezone.utc)
    action.execution = Execution.PARTIAL
    action.feedback_history = [{
        "execution": "partial", "performed_at": "2026-12-09", "note": "",
        "version": 2, "recorded_at": "2026-12-08T09:00:00+00:00",
    }]
    store.actions[action.action_id] = action
    agent.report(task.task_id, Execution.PARTIAL, performed_at="2026-12-09")
    current = store.get_task(task.task_id)
    agent.correct_report(task.task_id, Execution.COMPLETE, performed_at="2026-12-09",
                         operation_key="late-correction", expected_version=current.version)

    result = review.generate("u", period="week", anchor_date="2026-12-10")

    assert result["north_star"]["value"] == 1
    assert result["actions"]["feedback_coverage"]["value"] == 1.0
    assert result["actions"]["completion_among_feedback"]["value"] == 0.0



def test_candidate_switch_is_recorded_as_an_explicit_review_event():
    store, _, _, review = setup_user()
    from dietlens_mvp import DietLensAgent
    agent = DietLensAgent(Harness(store))
    task = agent.begin("u", "lunch", ["chicken rice", "tomato noodles"])
    agent.adopt(task.task_id, action_index=1)

    result = review.generate("u", period="week")

    changes = result["actions"]["candidate_changes"]
    assert changes["switched"] == 1
    assert changes["modified"] == 0
    assert len(changes["source_event_ids"]) == 1
