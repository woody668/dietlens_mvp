"""Tests for situational micro-actions, barrier filtering, switch cooldown, and review action items."""
from __future__ import annotations

from datetime import date, datetime, timezone

import pytest

from dietlens_mvp.comprehensive_review import ComprehensiveReviewService
from dietlens_mvp.errors import ToolError
from dietlens_mvp.harness import Harness
from dietlens_mvp.models import Decision, Execution, Profile
from dietlens_mvp.store import InMemoryStore


def _confirmed_profile(store: InMemoryStore, user_id: str = "u-micro", goal: str | None = None) -> Profile:
    profile = Profile(
        user_id=user_id,
        allergies=["花生"],
        hard_avoids=["猪肉"],
        goal=goal,
        confirmed_fields=["allergies"],
        consents={"history": True, "reminders": False, "review_history": True},
    )
    return store.put_profile(profile)


def test_situational_menuless_micro_action_and_fail_closed():
    store = InMemoryStore()
    harness = Harness(store)

    # Unconfirmed allergies must fail closed even in situational mode
    store.put_profile(Profile(user_id="u-unconfirmed", confirmed_fields=[]))
    t_unconfirmed = harness.create_task("u-unconfirmed")
    res_unconfirmed = harness.context(t_unconfirmed.task_id, "下午茶", [], coaching=True, barrier="craving")
    assert res_unconfirmed.candidates == []
    assert res_unconfirmed.stopped_reason == "allergies_unconfirmed"

    # Confirmed profile gets up to 3 situational micro-actions with concrete cues
    _confirmed_profile(store, "u-micro")
    task = harness.create_task("u-micro")
    offered = harness.context(task.task_id, "下午茶", [], coaching=True, barrier="craving")
    assert len(offered.candidates) == 3
    assert offered.candidates[0].dimension == "substitution"
    assert "甜饮" in offered.candidates[0].cue
    assert "不用多花钱" in offered.candidates[0].effort


def test_barrier_and_veg_dish_filtering_avoids_redundant_or_costly_addon():
    store = InMemoryStore()
    _confirmed_profile(store, "u-filter", goal="多吃蔬菜")
    harness = Harness(store)

    # Tight budget must not push paid add_on
    t_budget = harness.create_task("u-filter")
    r_budget = harness.context(t_budget.task_id, "午餐", ["鸡肉饭 20元", "番茄面 18元"], budget=20, coaching=True, barrier="budget_tight")
    assert r_budget.candidates
    assert all(c.dimension != "add_on" for c in r_budget.candidates)

    # Dish that already visibly includes vegetables must not suggest adding vegetables
    t_veg = harness.create_task("u-filter")
    r_veg = harness.context(t_veg.task_id, "晚餐", ["清蒸鲈鱼配青菜"], coaching=True)
    assert len(r_veg.candidates) == 1
    assert r_veg.candidates[0].dimension != "add_on"


def test_switch_candidate_records_7day_cooldown_and_enforces_max_2_switches():
    store = InMemoryStore()
    _confirmed_profile(store, "u-switch")
    harness = Harness(store)

    task = harness.create_task("u-switch")
    offered = harness.context(task.task_id, "午餐", [], coaching=True, barrier="busy")
    first_dim = offered.candidates[0].dimension

    sw1 = harness.switch_candidate(offered.task_id, 0, expected_version=offered.version)
    assert sw1.linked_objects["switches"] == 1
    assert sw1.candidates[0].dimension != first_dim
    skipped = [a for a in store.list_actions("u-switch") if a.decision == Decision.SKIP]
    assert len(skipped) == 1
    assert skipped[0].cooldown_until is not None and skipped[0].cooldown_until > datetime.now(timezone.utc)

    sw2 = harness.switch_candidate(sw1.task_id, 0, expected_version=sw1.version)
    assert sw2.linked_objects["switches"] == 2

    with pytest.raises(ToolError) as exc:
        harness.switch_candidate(sw2.task_id, 0, expected_version=sw2.version)
    assert exc.value.code == "switch_limit_reached"


def test_review_returns_action_items_and_14d_habit_prompt():
    store = InMemoryStore()
    _confirmed_profile(store, "u-habit", goal=None)
    harness = Harness(store)
    today_iso = date.today().isoformat()

    # Adopt 3 substitution micro-actions and complete 2 of them within 14 days
    for idx in range(3):
        t = harness.create_task("u-habit")
        offered = harness.context(t.task_id, "午餐", [], coaching=True, focus="substitution")
        adopted = harness.decide(offered.task_id, Decision.ADOPT, 0, expected_version=offered.version)
        if idx < 2:
            harness.feedback(adopted.task_id, Execution.COMPLETE, performed_at=today_iso)

    review = ComprehensiveReviewService(store).generate("u-habit", period="week")
    assert len(review["actions"]["items"]) == 3
    assert any(item["execution"] == "pending_feedback" for item in review["actions"]["items"])
    assert sum(item["execution"] == "complete" for item in review["actions"]["items"]) == 2
    assert review["habit_prompt"] is not None
    assert review["habit_prompt"]["dimension"] == "substitution"
    assert review["habit_prompt"]["goal"] == "少喝甜饮"
    assert review["habit_prompt"]["adopted_count"] == 3
    assert review["habit_prompt"]["completed_count"] == 2
