"""Explicit fictional voice commands. Only server-authored data enters the graph."""

import uuid

from app.voice.byol import ByolTurn

_PROFILE = (
    "Fictional testing scenario: I am 35 years old, live in Mumbai, "
    "need health insurance for myself only, have no pre-existing health conditions, "
    "and want 10 lakh rupees of cover with a yearly budget of 20000 rupees. "
)

FIXTURE_QUESTIONS = {
    "test fictional insurance comparison": _PROFILE + "Compare health insurance options.",
    "test fictional waiting periods": _PROFILE + "Explain applicable waiting periods.",
    "test fictional exclusions": _PROFILE + "Explain applicable exclusions and conditions.",
}


def fixture_command(turn: ByolTurn) -> str | None:
    if not turn.transcript or turn.transcript[-1].role != "user":
        return None
    raw = turn.transcript[-1].content
    if not raw.isascii() or not raw.isprintable() or len(raw) > 100:
        return None
    command = " ".join(raw.casefold().split()).rstrip(".?!")
    return command if command in FIXTURE_QUESTIONS else None


async def execute_fixture(issuer: str, owner: uuid.UUID, receipt: uuid.UUID, command: str) -> None:
    """Process one isolated case with the normal durable graph, with profile memory off."""
    from app.api.v1.message import MessageRequest, process_message
    from app.core.correlation import correlation_scope

    case_id = uuid.uuid5(uuid.NAMESPACE_URL, f"assurely:voice-fixture:{issuer}:{owner}:{receipt}")
    with correlation_scope(str(case_id)):
        await process_message(
            MessageRequest(session_id=str(case_id), user_message=FIXTURE_QUESTIONS[command]),
            owner,
            use_saved_profile=False,
            new_session_only=True,
        )
