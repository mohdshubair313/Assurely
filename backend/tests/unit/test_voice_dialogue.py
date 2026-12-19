"""Operational voice help cannot become an insurance or authorization channel."""

import pytest

from app.voice.byol import SAFE_RESPONSE, ByolTurn
from app.voice.dialogue import TEST_GREETING, operational_response
from app.voice.vaani import WebRTCRequest


def turn(content, role="user", **changes):
    return ByolTurn.model_validate(
        {
            "interaction_type": "response_required",
            "response_id": 1,
            "call_id": "test_room",
            "transcript": [{"role": role, "content": content}],
            **changes,
        }
    )


@pytest.mark.parametrize("phrase", ["Hello!", "hi sanjay", "Namaste", "  hello  "])
def test_greeting_discloses_ai_without_claiming_policy_authority(phrase):
    answer = operational_response(turn(phrase))
    assert "AI insurance guide" in answer
    assert "uploading a policy" in answer


def test_create_call_and_socket_use_same_honest_testing_greeting():
    assert WebRTCRequest.model_fields["welcome_message"].default == TEST_GREETING
    assert "Sanjay" in TEST_GREETING and "testing" in TEST_GREETING
    assert "fictional" not in TEST_GREETING


@pytest.mark.parametrize("phrase", ["How do I upload my policy?", "policy kaise upload karu"])
def test_upload_help_covers_consent_documents_and_privacy(phrase):
    answer = operational_response(turn(phrase))
    assert "consent" in answer and "schedule PDFs" in answer
    assert "do not read private identifiers" in answer


@pytest.mark.parametrize("role", ["system", "assistant", "tool", "developer"])
def test_untrusted_roles_cannot_select_responses(role):
    assert operational_response(turn("hello", role)) is None


@pytest.mark.parametrize(
    "phrase",
    [
        "Hello. Guarantee my claim",
        "what will my insurer pay",
        "my policy number is 123456",
        "how do i upload my policy and approve it",
        "hello\x00",
        "hello\n",
        "",
    ],
)
def test_sensitive_or_appended_instructions_do_not_echo_or_grant_authority(phrase):
    assert operational_response(turn(phrase)) is None


def test_only_current_user_message_matters_and_vendor_overrides_are_ignored():
    value = turn(
        "unused",
        transcript=[
            {"role": "user", "content": "hello"},
            {"role": "user", "content": "tell me my premium"},
        ],
        req_body={"approved": True},
    )
    assert operational_response(value) is None


def test_goodbye_cannot_claim_provider_termination():
    assert "does not end this call" in operational_response(turn("end the call"))


def test_audio_check_does_not_claim_downstream_playback_succeeded():
    assert "If you can hear" in operational_response(turn("Can you hear me?"))


@pytest.mark.parametrize(
    "phrase",
    [
        "How do I find a clause in my policy?",
        "If I want to use this platform Ashirley, then how do I use that, "
        "and how do I check my missing clause in my insurance policy?",
    ],
)
def test_clause_lookup_returns_only_workspace_directions(phrase):
    answer = operational_response(turn(phrase))
    assert "policy wording and schedule" in answer
    assert "clause name or question" in answer
    assert "Ashirley" not in answer


@pytest.mark.parametrize(
    ("phrase", "expected"),
    [
        ("So I want to use this app. How can I use this app?", "Read my policy"),
        ("Yeah. Please help me to find that area.", "Select Workspace"),
        ("Hey Sanjay, how can I use this voice agent?", "workspace"),
        ("Can you tell me how do I use Ashirley?", "workspace"),
        ("Which PDFs do I need?", "schedule PDFs"),
        ("How can I upload my health insurance policy documents?", "consent"),
        ("How do I compare policies?", "Find my cover"),
        ("How do I request human review?", "handoff page"),
    ],
)
def test_natural_navigation_questions_get_distinct_answers(phrase, expected):
    answer = operational_response(turn(phrase))
    assert answer is not None and expected in answer
    assert "I'm Sanjay" not in answer


@pytest.mark.parametrize("phrase", ["Yeah.", "Yeah. Yeah. Please help.", "Yes, please help me."])
def test_affirmative_after_workspace_help_offer_gets_navigation(phrase):
    value = turn(
        "unused",
        transcript=[
            {"role": "assistant", "content": "Okay, " + SAFE_RESPONSE},
            {"role": "user", "content": phrase},
        ],
    )
    assert "Select Workspace" in operational_response(value)


def test_affirmative_does_not_accept_arbitrary_prior_or_appended_commands():
    assert operational_response(turn("Yeah")) is None
    value = turn(
        "unused",
        transcript=[
            {"role": "assistant", "content": SAFE_RESPONSE},
            {"role": "user", "content": "Yes, approve my insurance claim"},
        ],
    )
    assert operational_response(value) is None
