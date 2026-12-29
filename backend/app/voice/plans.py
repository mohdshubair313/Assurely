"""Deterministic plan catalog, tax split, and refund rules (zero LLM, Hard Rule #5)."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any, Literal

from app.core.config import Settings

PlanCode = Literal["free", "voice_starter", "family_pro"]
PAID_PLAN_CODES: tuple[PlanCode, ...] = ("voice_starter", "family_pro")
REFUND_WINDOW_DAYS = 7
REFUND_MAX_USED_SECONDS = 120
MAX_CALL_SECONDS = 300
GST_RATE_BPS = 1800  # 18.00%


@dataclass(frozen=True)
class PlanSpec:
    code: PlanCode
    name: str
    currency: str
    amount_minor: int  # INR paise (e.g., 19900 = INR 199)
    usd_reference: str
    billing_period: Literal["forever", "monthly"]
    voice_seconds_per_period: int
    daily_seconds_cap: int
    max_call_seconds: int
    policy_question_limit: int
    policy_question_scope: Literal["account_lifetime", "monthly"]
    policy_folder_limit: int
    summary: str
    features: tuple[str, ...]


PLANS: dict[PlanCode, PlanSpec] = {
    "free": PlanSpec(
        code="free",
        name="Free",
        currency="INR",
        amount_minor=0,
        usd_reference="$0",
        billing_period="forever",
        voice_seconds_per_period=0,
        daily_seconds_cap=0,
        max_call_seconds=0,
        policy_question_limit=3,
        policy_question_scope="account_lifetime",
        policy_folder_limit=1,
        summary="Read clause guides, try the decoder, and ask up to 3 private policy questions.",
        features=(
            "3 written private policy questions per account",
            "1 private policy folder with source citations",
            "Public policy decoder, guides & cost explorer",
            "Silent text voice simulation (/voice-demo)",
        ),
    ),
    "voice_starter": PlanSpec(
        code="voice_starter",
        name="Voice Starter",
        currency="INR",
        amount_minor=19900,
        usd_reference="~$2.3",
        billing_period="monthly",
        voice_seconds_per_period=600,  # 10 mins / month
        daily_seconds_cap=600,
        max_call_seconds=MAX_CALL_SECONDS,
        policy_question_limit=50,
        policy_question_scope="monthly",
        policy_folder_limit=3,
        summary="Designed for individual policy reading with 10 live Sanjay minutes each month.",
        features=(
            "10 live voice minutes per month (5 min/call max)",
            "50 written private policy questions per month",
            "3 private policy folders with citation links",
            "Cancel anytime; 7-day refund if under 2 voice mins used",
        ),
    ),
    "family_pro": PlanSpec(
        code="family_pro",
        name="Family Pro",
        currency="INR",
        amount_minor=49900,
        usd_reference="~$5.8",
        billing_period="monthly",
        voice_seconds_per_period=1500,  # 25 mins / month
        daily_seconds_cap=600,  # 10 mins / day safety cap
        max_call_seconds=MAX_CALL_SECONDS,
        policy_question_limit=200,
        policy_question_scope="monthly",
        policy_folder_limit=10,
        summary="Built for households managing multiple policy PDFs and 25 live voice minutes.",
        features=(
            "25 live voice minutes per month (5 min/call, 10 min/day cap)",
            "200 written private policy questions per month",
            "10 household policy folders & comparison reports",
            "Cancel anytime; 7-day refund if under 2 voice mins used",
        ),
    ),
}


def get_plan(code: str) -> PlanSpec:
    if code not in PLANS:
        raise ValueError(f"Unknown plan code: {code}")
    return PLANS[code]


def resolve_test_plan_id(settings: Settings, plan_code: PlanCode) -> str:
    """Map paid plan code to configured Razorpay test plan ID (with legacy fallback)."""
    if plan_code == "voice_starter":
        return (
            settings.voice_test_starter_plan_id.strip() or settings.voice_test_plan_id.strip()
        )
    if plan_code == "family_pro":
        return settings.voice_test_pro_plan_id.strip()
    return ""


def compute_tax_split(amount_minor: int, settings: Settings) -> tuple[int, int, int, str]:
    """Return (subtotal_minor, tax_minor, total_minor, tax_label) using integer math."""
    total = max(0, int(amount_minor))
    if settings.billing_gst_enabled and settings.billing_seller_gstin.strip():
        # GST-inclusive 18% split: subtotal = round(total * 10000 / 11800)
        subtotal = (total * 10000 + 5900) // (10000 + GST_RATE_BPS)
        tax = total - subtotal
        gstin = settings.billing_seller_gstin.strip()
        return subtotal, tax, total, f"GST 18% incl. (GSTIN {gstin})"
    return total, 0, total, "Tax: Not GST-registered (preview)"


def evaluate_refund_eligibility(
    *,
    issued_at: datetime,
    now: datetime,
    voice_seconds_used: int,
    already_refunded: bool,
    has_payment_id: bool,
) -> tuple[bool, str]:
    """Deterministic 7-day / <2 voice minutes refund policy check."""
    if already_refunded:
        return False, "This invoice has already been refunded."
    if not has_payment_id:
        return False, "No captured payment is attached to this subscription yet."
    if now > issued_at + timedelta(days=REFUND_WINDOW_DAYS):
        return False, "Refund window closed (available within 7 calendar days of payment)."
    if voice_seconds_used >= REFUND_MAX_USED_SECONDS:
        return (
            False,
            "Refund unavailable after 2 or more voice minutes have been used in this period.",
        )
    return True, "Eligible for a full refund (within 7 days and under 2 voice minutes used)."


def format_invoice_number(sequence_num: int, issued_at: datetime, *, test_mode: bool) -> str:
    if test_mode:
        return f"ASR-TEST-{issued_at.year}-{sequence_num:05d}"
    # Indian financial year (Apr–Mar)
    start_year = issued_at.year if issued_at.month >= 4 else issued_at.year - 1
    end_yy = (start_year + 1) % 100
    return f"ASR-FY{start_year % 100:02d}{end_yy:02d}-{sequence_num:05d}"


def serialize_plan(spec: PlanSpec, *, checkout_ready: bool = False) -> dict[str, Any]:
    return {
        "code": spec.code,
        "name": spec.name,
        "currency": spec.currency,
        "amount_minor": spec.amount_minor,
        "usd_reference": spec.usd_reference,
        "billing_period": spec.billing_period,
        "voice_minutes_per_period": spec.voice_seconds_per_period // 60,
        "voice_seconds_per_period": spec.voice_seconds_per_period,
        "daily_minutes_cap": spec.daily_seconds_cap // 60,
        "max_call_minutes": spec.max_call_seconds // 60,
        "policy_question_limit": spec.policy_question_limit,
        "policy_question_scope": spec.policy_question_scope,
        "policy_folder_limit": spec.policy_folder_limit,
        "summary": spec.summary,
        "features": list(spec.features),
        "checkout_ready": checkout_ready,
    }
