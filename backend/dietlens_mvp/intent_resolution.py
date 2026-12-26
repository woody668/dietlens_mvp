"""Deterministic resolution of conversational intent candidates.

The language model proposes a label and grounded fields. This module applies
small, inspectable routing rules. It never grants permission to write domain
facts or user data.
"""
from __future__ import annotations

import re


SUPPORTED_INTENTS = frozenset({
    "clarify", "discuss", "switch", "chat", "decided", "record",
    "feedback", "choose", "coach", "review", "plan",
})

COMPARISON_CUES = re.compile(r"选哪个好|怎么选|帮我选|选一个|比较一下|哪个更|哪个好|二选一")
RECORD_CUES = re.compile(r"吃了|吃完了|吃好了|已经吃|实际吃|刚吃|用餐结束")
NO_RECORD_CUES = re.compile(r"不(?:用|想|要)?记(?:录)?|别记(?:录)?|不用保存")
NOT_EATEN_CUES = re.compile(r"没吃|还没吃|尚未吃|没有吃")
DECISION_CUES = re.compile(r"准备吃|打算吃|去吃|正要吃|点好了|就吃|决定吃|選好了")
FEEDBACK_CUES = re.compile(r"上次|之前建议|那个建议|没按|没做|没吃|没买|没点|做到了|做了一点|不合适|挺有用|有帮助")


def resolve_intent(candidate: str, grounded_options: list[str], text: str, *, source: str) -> dict:
    """Resolve one schema candidate and return a compact, auditable explanation.

    Two extracted options alone do not prove a request to choose. A comparison
    cue in the user's current utterance and at least two grounded options are
    both required to promote ``discuss`` to ``choose``.
    """
    if candidate not in SUPPORTED_INTENTS:
        return {
            "intent": "clarify",
            "candidate": str(candidate),
            "rule": "unsupported_candidate",
            "evidence": ["candidate_outside_supported_taxonomy"],
            "source": source,
            "write_authorized": False,
        }

    if candidate == "record" and NO_RECORD_CUES.search(text):
        return {
            "intent": "chat",
            "candidate": candidate,
            "rule": "explicit_no_record",
            "evidence": ["user_declined_recording"],
            "source": source,
            "write_authorized": False,
        }

    if candidate == "record" and NOT_EATEN_CUES.search(text):
        return {
            "intent": "clarify",
            "candidate": candidate,
            "rule": "negated_completed_meal",
            "evidence": ["meal_not_reported_as_eaten"],
            "source": source,
            "write_authorized": False,
        }

    if candidate == "discuss" and len(grounded_options) >= 2 and COMPARISON_CUES.search(text):
        return {
            "intent": "choose",
            "candidate": candidate,
            "rule": "explicit_comparison",
            "evidence": [f"grounded_options:{len(grounded_options)}", "comparison_cue"],
            "source": source,
            "write_authorized": False,
        }

    evidence = []
    required_cue = {
        "record": (RECORD_CUES, "completed_meal_cue"),
        "decided": (DECISION_CUES, "decision_cue"),
        "feedback": (FEEDBACK_CUES, "feedback_cue"),
    }.get(candidate)
    if required_cue:
        pattern, cue_name = required_cue
        if not pattern.search(text):
            return {
                "intent": "clarify",
                "candidate": candidate,
                "rule": "missing_intent_evidence",
                "evidence": [f"missing:{cue_name}"],
                "source": source,
                "write_authorized": False,
            }
        evidence.append(cue_name)

    if grounded_options:
        evidence.append(f"grounded_options:{len(grounded_options)}")
    if candidate in {"record", "decided", "feedback"}:
        evidence.append("requires_followup_confirmation_for_domain_write")
    else:
        evidence.append("no_domain_write_requested_by_resolver")
    return {
        "intent": candidate,
        "candidate": candidate,
        "rule": "schema_candidate",
        "evidence": evidence,
        "source": source,
        "write_authorized": False,
    }
