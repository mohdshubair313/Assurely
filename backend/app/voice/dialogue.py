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
    "This voice session is in testing. I can guide you through Assurely. What would you like to do?"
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
        "Ask me how to upload a policy, find a clause, compare your options, or request human "
        "review. For your own policy details, use the workspace with your documents."
    ),
    "upload": (
        "In your workspace, open the private policy area, add a label and review consent. "
        "Upload the policy wording and schedule PDFs. Please do not read private identifiers aloud."
    ),
    "question": (
        "Open the question area in your workspace. For your own policy, upload the documents "
        "first, then type your question."
    ),
    "clause": (
        "Choose the policy PDF option in your workspace. "
        "Add the policy wording and schedule, then type the clause name or question. "
        "If a clause is missing, ask your insurer for the full wording."
    ),
    "thanks": "You're welcome. Is there anything else about using Assurely I can help with?",
    "goodbye": (
        "Take care. Use the end-session control on screen to request the call to end, "
        "and wait for its confirmation. Saying goodbye alone does not end this call."
    ),
    "audio": "Your message reached me. If you can hear this reply, audio is reaching you too.",
    "documents": (
        "For a policy question, add the policy wording and schedule PDFs in your private policy "
        "area. Wait for processing to finish, then ask your question there."
    ),
    "review": (
        "Open the handoff page in your workspace to request or check human review. "
        "The advisor will need to review your case independently."
    ),
    "comparison": (
        "Use Find my cover in the workspace, enter your needs, and review the available "
        "comparisons and their sources."
    ),
    "repeat": (
        "You can ask me about uploading documents, finding a clause, using the workspace, "
        "or requesting human review. Which would you like?"
    ),
}

# Closed matching prevents a helpful-looking prefix from authorizing appended
# instructions. Unknown questions remain on the existing safe fallback path.
_PHRASES = {
    "greeting": {"hi", "hello", "hey", "hello sanjay", "hi sanjay", "namaste", "namaskar"},
    "identity": {"who are you", "are you human", "are you an ai", "what is your name"},
    "capabilities": {
        "help",
        "what can you do",
        "how can you help me",
        "how do i use assurely",
        "what can i ask",
        "how does this work",
        "how do i use this",
        "how can i use this voice agent",
        "how do i use this voice agent",
        "how can i use this platform",
        "how do i use this platform",
        "what is assurely",
        "assurely kaise use karu",
        "aap meri kaise madad kar sakte hain",
    },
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
    "documents": {
        "what documents do i need",
        "which pdfs do i need",
        "what should i upload",
        "which documents do i need",
    },
    "review": {
        "how do i contact an advisor",
        "how do i request human review",
        "how can i talk to a human advisor",
    },
    "comparison": {
        "how do i compare policies",
        "how to compare policies",
        "how do i find my cover",
    },
    "repeat": {"what should i ask you", "can you help me", "what do i do next", "where do i start"},
}
_CLAUSE = re.compile(r"\b(?:clause|clauses)\b")
_FIND_CLAUSE = re.compile(r"\b(?:find|check|locate|where|missing)\b")


def operational_intent(turn: ByolTurn) -> str | None:
    if not turn.transcript or turn.transcript[-1].role != "user":
        return None
    raw = turn.transcript[-1].content
    # Reject controls rather than turning an ambiguous utterance into a command.
    if len(raw) > 2000 or any(unicodedata.category(char).startswith("C") for char in raw):
        return None
    value = " ".join(raw.strip().casefold().split()).rstrip(".?!")
    for intent, phrases in _PHRASES.items():
        if value in phrases:
            return intent
    value = re.sub(r"^(?:(?:hi|hello|hey)(?: sanjay)?[, ]+|(?:please|sanjay,?) +)", "", value)
    value = re.sub(r"(?:,? please|,? sanjay)$", "", value)
    for intent, phrases in _PHRASES.items():
        if value in phrases:
            return intent
    if re.fullmatch(
        r"(?:can you (?:tell|explain to) me )?how (?:do i|can i|should i|i can) "
        r"(?:use|start using) "
        r"(?:assurely|ashirley|this (?:app|platform|voice agent)|the voice agent)",
        value,
    ):
        return "capabilities"
    if re.fullmatch(
        r"how (?:do|can|should) i (?:upload|add) (?:my |a |the )?"
        r"(?:health )?(?:insurance )?policy(?: documents| pdfs?)?",
        value,
    ):
        return "upload"
    # A conversational clause lookup can only select static workspace directions.
    if _CLAUSE.search(value) and _FIND_CLAUSE.search(value):
        return "clause"
    return None


def operational_response(turn: ByolTurn) -> str | None:
    intent = operational_intent(turn)
    return _RESPONSES.get(intent) if intent else None


DIALOGUE_PHRASES = _PHRASES
DIALOGUE_RESPONSES = _RESPONSES
