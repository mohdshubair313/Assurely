"""Deterministic navigation help, never policy advice or authorization.

Only the final customer utterance selects a fixed operational response. No
transcript, vendor override, policy number or sensitive detail is echoed/stored.
Actual insurance answers still require the independently guarded evidence path.
"""

from __future__ import annotations

import re
import unicodedata
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from app.voice.byol import ByolTurn

TEST_GREETING = (
    "Hi, I'm Sanjay, Assurely's AI insurance guide. "
    "This voice session is still in testing. I can help you find your way around "
    "Assurely; policy answers need the evidence-based text journey for now."
)

_RESPONSES = {
    "greeting": (
        "Hello! I'm Sanjay, Assurely's AI insurance guide. "
        "Would you like help uploading a policy or finding the text question area?"
    ),
    "identity": (
        "I'm Sanjay, an AI guide for Assurely, not a human advisor or your insurer. "
        "This voice session is in testing, so I cannot verify policy answers here yet."
    ),
    "capabilities": (
        "I can explain how to use Assurely. To ask about your own health policy, "
        "open the workspace, add your policy documents with your consent, and ask "
        "your question there. This voice session cannot verify cover or approve claims."
    ),
    "upload": (
        "Open your Assurely workspace and find the private policy area. Give your "
        "policy a label, review the processing consent, then add the policy wording "
        "and schedule PDFs. You can ask your question in that area once the documents "
        "are ready. Please do not read private identifiers aloud."
    ),
    "question": (
        "Use the question area in your Assurely workspace. For your own policy, "
        "add its documents in the private policy area first. Share only details "
        "needed for the question; I cannot verify an insurance answer in this test call."
    ),
    "clause": (
        "Open your Assurely workspace and choose the policy PDF option. "
        "Add the policy wording and schedule, then type the clause name or question. "
        "If the wording is missing from your file, ask your insurer for the full policy wording "
        "so you can check it there."
    ),
    "thanks": "You're welcome. Is there anything else about using Assurely I can help with?",
    "goodbye": (
        "Take care. Use the end-session control on screen to request the call to end, "
        "and wait for its confirmation. Saying goodbye alone does not end this call."
    ),
    "audio": "Your message reached me. If you can hear this reply, audio is reaching you too.",
}

# Closed matching prevents a helpful-looking prefix from authorizing appended
# instructions. Unknown questions remain on the existing safe fallback path.
_PHRASES = {
    "greeting": {"hi", "hello", "hey", "hello sanjay", "hi sanjay", "namaste", "namaskar"},
    "identity": {"who are you", "are you human", "are you an ai", "what is your name"},
    "capabilities": {"help", "what can you do", "how can you help me", "how do i use assurely"},
    "upload": {
        "how do i upload my policy",
        "how can i upload my policy",
        "where do i upload my policy",
        "how do i add my policy",
        "help me upload my policy",
        "which documents should i upload",
        "policy kaise upload karu",
        "policy kaise upload karun",
    },
    "question": {
        "where can i ask my question",
        "how do i ask a question",
        "where is the text chat",
    },
    "thanks": {"thanks", "thank you", "thanks sanjay", "thank you sanjay", "shukriya"},
    "goodbye": {"bye", "goodbye", "bye sanjay", "end the call", "end this call"},
    "audio": {"can you hear me", "am i audible", "hello can you hear me"},
}
_CLAUSE = re.compile(r"\b(?:clause|clauses)\b")
_FIND_CLAUSE = re.compile(r"\b(?:find|check|locate|where|missing)\b")


def operational_response(turn: ByolTurn) -> str | None:
    if not turn.transcript or turn.transcript[-1].role != "user":
        return None
    raw = turn.transcript[-1].content
    # Reject controls rather than turning an ambiguous utterance into a command.
    if any(unicodedata.category(char).startswith("C") for char in raw):
        return None
    value = " ".join(raw.strip().casefold().split()).rstrip(".?!")
    for intent, phrases in _PHRASES.items():
        if value in phrases:
            return _RESPONSES[intent]
    # A conversational clause lookup can only select static workspace directions.
    if _CLAUSE.search(value) and _FIND_CLAUSE.search(value):
        return _RESPONSES["clause"]
    return None


DIALOGUE_PHRASES = _PHRASES
DIALOGUE_RESPONSES = _RESPONSES
