"""SQLAlchemy ORM models — one file per table, matching LLD § 7.4.

All models inherit from a shared ``Base`` declarative base defined here.
Import this ``Base`` in alembic/env.py for autogenerate support.
"""

from sqlalchemy.orm import DeclarativeBase


class Base(DeclarativeBase):
    """Shared declarative base for all ORM models."""

    pass


# Import all models so they register with Base.metadata.
# This ensures Alembic autogenerate can see all tables.
from app.models.db.advisor_review import AdvisorDecision, AdvisorReport  # noqa: F401, E402
from app.models.db.audit_log import AuditLog  # noqa: F401, E402
from app.models.db.auth_identity import AuthEvent, AuthIdentity  # noqa: F401, E402
from app.models.db.consent_record import ConsentRecord  # noqa: F401, E402
from app.models.db.customer_policy import (  # noqa: F401, E402
    CustomerDocument,
    CustomerMember,
    CustomerPolicy,
    CustomerPolicyReview,
    CustomerPolicyReviewEvent,
    CustomerPolicyTurn,
    CustomerQuestionRequest,
)
from app.models.db.decision_trace import DecisionTrace  # noqa: F401, E402
from app.models.db.escalation import Escalation  # noqa: F401, E402
from app.models.db.human_review import HumanReviewRequest  # noqa: F401, E402
from app.models.db.policy_document import PolicyDocument  # noqa: F401, E402
from app.models.db.policy_learning import PolicyLearningEvent  # noqa: F401, E402
from app.models.db.policy_publication import (  # noqa: F401, E402
    PolicyPublication,
    PolicyPublicationEvent,
)
from app.models.db.policy_review import (  # noqa: F401, E402
    PolicyReviewDraft,
    PolicyReviewEvent,
    PolicyReviewFact,
    PolicySourceBlob,
    PolicyWorkflowReceipt,
)
from app.models.db.policy_terms import PolicyTerms  # noqa: F401, E402
from app.models.db.report_release import (  # noqa: F401, E402
    ReleaseReceipt,
    ReportHead,
    TurnRecoveryReceipt,
)
from app.models.db.scenario_history import (  # noqa: F401, E402
    ScenarioHistoryHead,
    ScenarioMutationReceipt,
    ScenarioSnapshot,
)
from app.models.db.session import Session  # noqa: F401, E402
from app.models.db.user import User  # noqa: F401, E402
from app.models.db.user_profile_memory import UserProfileMemory  # noqa: F401, E402
from app.models.db.voice import VoiceEntitlement, VoiceSession, VoiceUsageLedger  # noqa: F401, E402
from app.models.db.voice_byol_turn import VoiceByolTurn  # noqa: F401, E402
from app.models.db.voice_case_binding import VoiceCaseBinding  # noqa: F401, E402
from app.models.db.voice_lifecycle import (  # noqa: F401, E402
    BillingActionReceipt,
    VoiceBillingReceipt,
    VoiceFundingAllocation,
    VoiceFundingPeriod,
    VoiceInvoice,
    VoiceManagedOperation,
    VoiceRecap,
    VoiceSubscription,
)
from app.models.db.voice_provider import VoiceProviderCall, VoiceProviderEvent  # noqa: F401, E402

__all__ = [
    "AdvisorDecision",
    "AdvisorReport",
    "AuditLog",
    "AuthEvent",
    "AuthIdentity",
    "Base",
    "BillingActionReceipt",
    "ConsentRecord",
    "CustomerDocument",
    "CustomerMember",
    "CustomerPolicy",
    "CustomerPolicyReview",
    "CustomerPolicyReviewEvent",
    "CustomerPolicyTurn",
    "CustomerQuestionRequest",
    "DecisionTrace",
    "Escalation",
    "HumanReviewRequest",
    "PolicyDocument",
    "PolicyLearningEvent",
    "PolicyPublication",
    "PolicyPublicationEvent",
    "PolicyReviewDraft",
    "PolicyReviewEvent",
    "PolicyReviewFact",
    "PolicySourceBlob",
    "PolicyTerms",
    "PolicyWorkflowReceipt",
    "ReleaseReceipt",
    "ReportHead",
    "ScenarioHistoryHead",
    "ScenarioMutationReceipt",
    "ScenarioSnapshot",
    "Session",
    "TurnRecoveryReceipt",
    "User",
    "UserProfileMemory",
    "VoiceBillingReceipt",
    "VoiceByolTurn",
    "VoiceCaseBinding",
    "VoiceEntitlement",
    "VoiceFundingAllocation",
    "VoiceFundingPeriod",
    "VoiceInvoice",
    "VoiceManagedOperation",
    "VoiceProviderCall",
    "VoiceProviderEvent",
    "VoiceRecap",
    "VoiceSession",
    "VoiceSubscription",
    "VoiceUsageLedger",
]
