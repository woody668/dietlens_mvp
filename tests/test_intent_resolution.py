from dietlens_mvp.intent_resolution import resolve_intent


def test_intent_resolution_keeps_chat_separate_from_business_writes():
    result = resolve_intent("chat", [], "今天有点累", source="model")

    assert result["intent"] == "chat"
    assert result["rule"] == "schema_candidate"
    assert result["write_authorized"] is False


def test_explicit_comparison_with_grounded_options_routes_to_choose():
    result = resolve_intent("discuss", ["鸡肉饭", "番茄面"], "鸡肉饭和番茄面选哪个好？", source="model")

    assert result["intent"] == "choose"
    assert result["rule"] == "explicit_comparison"
    assert result["evidence"] == ["grounded_options:2", "comparison_cue"]


def test_two_options_without_comparison_stay_in_discussion():
    result = resolve_intent("discuss", ["鸡肉饭", "番茄面"], "这两道都挺常见", source="model")

    assert result["intent"] == "discuss"
    assert result["rule"] == "schema_candidate"


def test_unsupported_candidate_falls_back_to_clarification():
    result = resolve_intent("surprise", [], "随便看看", source="model")

    assert result["intent"] == "clarify"
    assert result["rule"] == "unsupported_candidate"
    assert result["write_authorized"] is False


def test_record_requires_evidence_of_completed_meal():
    result = resolve_intent("record", ["鸡肉饭"], "明天准备吃鸡肉饭", source="model")

    assert result["intent"] == "clarify"
    assert result["rule"] == "missing_intent_evidence"
    assert result["write_authorized"] is False


def test_completed_meal_can_route_to_explicit_record_confirmation():
    result = resolve_intent("record", ["鸡肉饭"], "我中午吃了鸡肉饭", source="model")

    assert result["intent"] == "record"
    assert "completed_meal_cue" in result["evidence"]
    assert result["write_authorized"] is False


def test_feedback_requires_reference_or_outcome_language():
    result = resolve_intent("feedback", [], "今晚想吃面", source="model")

    assert result["intent"] == "clarify"
    assert result["rule"] == "missing_intent_evidence"


def test_negated_or_declined_record_cannot_enter_record_flow():
    not_eaten = resolve_intent("record", [], "我还没吃", source="model")
    declined = resolve_intent("record", ["鸡肉饭"], "我吃了鸡肉饭，不用记", source="model")

    assert not_eaten["rule"] == "negated_completed_meal"
    assert not_eaten["intent"] == "clarify"
    assert declined["rule"] == "explicit_no_record"
    assert declined["intent"] == "chat"
