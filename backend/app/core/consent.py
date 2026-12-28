"""Published purpose versions; login never grants insurance consent."""

CONSENT_VERSION = "2026-11-04"
VOICE_CONSENT_VERSION = "voice-2026-11-05"
VOICE_REPORT_SPEECH_CONSENT_VERSION = "voice-report-speech-2026-11-09"
LIFE_POLICY_CONSENT_VERSION = "life-policy-2026-12-25"
SCENARIO_HISTORY_CONSENT_VERSION = "fictional-scenario-history-2026-12-26"


def purpose_version(scope: str) -> str:
    """Report export is a separate purpose; old audio/general receipts keep their versions."""
    if scope == "voice_report_speech":
        return VOICE_REPORT_SPEECH_CONSENT_VERSION
    if scope == "process_life_policy":
        return LIFE_POLICY_CONSENT_VERSION
    if scope == "save_scenario_history":
        return SCENARIO_HISTORY_CONSENT_VERSION
    return VOICE_CONSENT_VERSION if scope.startswith("voice_") else CONSENT_VERSION


CONSENT_PURPOSES = {
    "save_scenario_history": (
        "Save up to ten fictional claim-cost explorer scenarios in your account for up to "
        "90 days after your last update so you can view them across signed-in devices. "
        "Do not enter policy documents, medical details or personal identifiers. "
        "Withdrawing this consent blocks reads and writes and deletes saved account scenarios."
    ),
    "process_life_policy": (
        "Process your uploaded life-policy wording, schedule, endorsements and submitted details "
        "to explain independently reviewed benefits, exclusions, declarations, grace, lapse and "
        "revival terms. This does not authorize sharing with a voice provider "
        "or health comparisons."
    ),
    "voice_demo": (
        "Run the synthetic no-audio demo and store its session and simulated usage records."
    ),
    "process_comparison": (
        "Process the health and family details you submit for a health-cover comparison."
    ),
    "save_profile": (
        "Save your family profile for future signed-in visits until you withdraw consent."
    ),
    "receive_updates": (
        "Use your account to receive service updates when a delivery channel is configured."
    ),
    "voice_microphone": (
        "Allow this browser to use your microphone for an Assurely voice conversation."
    ),
    "voice_vendor_processing": (
        "Allow the voice provider to process audio and speech during the conversation."
    ),
    "voice_report_speech": (
        "Allow Assurely to send the complete independently reviewed report sentences, "
        "their sources and verification dates to the voice provider for speech during "
        "development. This account-level permission applies to future sessions and "
        "their independently reviewed, bound reports until you withdraw it. Use fictional "
        "staging cases only. This may disclose sensitive insurance information. "
        "Microphone or audio consent alone does not authorize this report sharing."
    ),
    "voice_transcription": (
        "Allow the voice provider to create a transcript for this conversation."
    ),
    "voice_summary": (
        "Allow Assurely to retain a minimized, cited call summary after the conversation."
    ),
}
