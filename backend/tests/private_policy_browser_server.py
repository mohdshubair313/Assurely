"""Opt-in local synthetic fixture with real private-policy routes and isolated storage."""

import asyncio
import base64
import hashlib
import json
import os
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path
from types import SimpleNamespace
from typing import Annotated, Any

if os.environ.get("ASSURELY_PRIVATE_POLICY_BROWSER_TEST") != "1":
    raise RuntimeError("Explicit synthetic fixture flag required")

from app.core.config import Settings

Settings.model_config["env_file"] = None
for name in tuple(os.environ):
    if any(part in name for part in ("API_KEY", "SECRET", "TOKEN", "LANGFUSE")):
        os.environ.pop(name, None)
os.environ.update(
    AUTH_PROVIDER="legacy_oidc",
    AUTH_ISSUER="https://synthetic.invalid",
    AUTH_AUDIENCE="private-policy-browser",
    AUTH_JWKS_URL="https://synthetic.invalid/jwks",
    AUTH_TEST_SUBJECTS="[]",
    DATABASE_URL="postgresql+asyncpg://offline:offline@127.0.0.1:1/offline",
    VOICE_DEVELOPMENT_ENABLED="false",
    VOICE_BILLING_TEST_ENABLED="false",
    VOICE_FUNDED_TEST_ENABLED="false",
    VAANI_CUSTOMER_DISPATCH_ENABLED="false",
)

import jwt
import uvicorn
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi import Depends, FastAPI
from sqlalchemy import event, text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.api.v1 import consent as consent_api
from app.api.v1 import customer_policies as api
from app.api.v1 import identity
from app.api.v1.customer_policy_reviews import router as reviews_router
from app.core import security
from app.core.security import require_authenticated_user_id
from app.models.db.consent_record import ConsentRecord
from app.models.db.customer_policy import (
    CustomerDocument,
    CustomerMember,
    CustomerPolicy,
    CustomerPolicyReview,
    CustomerPolicyReviewEvent,
    CustomerPolicyTurn,
    CustomerQuestionRequest,
)
from app.models.db.policy_learning import PolicyLearningEvent
from app.models.db.policy_terms import PolicyTerms
from app.models.db.user import User
from tests.unit.test_customer_policy_uploads import pdf_bytes

artifacts = Path(__file__).resolve().parents[2] / "artifacts"
artifacts.mkdir(exist_ok=True)
database_file = artifacts / f"private-policy-browser-{uuid.uuid4().hex}.sqlite"
engine = create_async_engine(f"sqlite+aiosqlite:///{database_file.as_posix()}")
factory = async_sessionmaker(engine, expire_on_commit=False, autoflush=False)


@event.listens_for(engine.sync_engine, "connect")
def configure(connection, _record):
    connection.execute("PRAGMA foreign_keys=ON")
    connection.create_function("now", 0, lambda: datetime.now(UTC).isoformat())
    connection.create_function("gen_random_uuid", 0, lambda: uuid.uuid4().hex)


private = rsa.generate_private_key(public_exponent=65537, key_size=2048)
security_mod: Any = security
security_mod._jwks_client = lambda _: SimpleNamespace(
    get_signing_key_from_jwt=lambda _token: SimpleNamespace(key=private.public_key())
)
owners = {
    "owner": uuid.UUID("abcdef01-0000-4000-8000-000000000456"),
    "other": uuid.UUID("abcdef01-0000-4000-8000-000000000457"),
    "reviewer": uuid.UUID("abcdef01-0000-4000-8000-000000000123"),
}
os.environ["POLICY_REVIEWER_SUBJECTS"] = json.dumps([str(owners["reviewer"])])
api.session_factory = lambda: factory
consent_api.AsyncSessionLocal = factory
identity.AsyncSessionLocal = factory
app = FastAPI()
app.include_router(api.router, prefix="/v1")
app.include_router(reviews_router, prefix="/v1")
app.include_router(consent_api.router, prefix="/v1")
app.include_router(identity.router, prefix="/v1")


@app.get("/health")
def health():
    return {"status": "synthetic_private_policy_fixture", "paid_calls": False, "billing": False}


@app.get("/v1/voice/development/availability")
def voice_development_availability(
    _owner: Annotated[uuid.UUID, Depends(require_authenticated_user_id)],
):
    return {"enabled": False, "synthetic": True, "billing_enabled": False}


async def prepare():
    async with engine.begin() as connection:
        await connection.execute(text("CREATE TABLE policy_documents (id CHAR(32) PRIMARY KEY)"))
        await connection.execute(
            text("CREATE TABLE policy_publications (digest VARCHAR(64) PRIMARY KEY)")
        )
        for model in (
            User,
            ConsentRecord,
            CustomerPolicy,
            CustomerDocument,
            CustomerMember,
            PolicyTerms,
            CustomerPolicyTurn,
            CustomerPolicyReview,
            CustomerPolicyReviewEvent,
            CustomerQuestionRequest,
            PolicyLearningEvent,
        ):
            await connection.run_sync(model.__table__.create)
    async with factory() as db, db.begin():
        for owner in owners.values():
            db.add(User(id=owner, role="customer", created_at=datetime.now(UTC)))
    current = datetime.now(UTC)
    tokens = {
        role: jwt.encode(
            {
                "sub": str(owner),
                "iss": "https://synthetic.invalid",
                "aud": "private-policy-browser",
                "iat": current,
                "exp": current + timedelta(hours=2),
            },
            private,
            algorithm="RS256",
        )
        for role, owner in owners.items()
    }
    directory = artifacts / "private-policy-fixtures"
    directory.mkdir(exist_ok=True)
    for name, content in {
        "synthetic-wording.pdf": "SYNTHETIC FIXTURE ONLY\nPED waiting period: 24 calendar months.",
        "synthetic-wording-36.pdf": (
            "SYNTHETIC FIXTURE ONLY\nPED waiting period: 36 calendar months."
        ),
        "synthetic-cis.pdf": "SYNTHETIC FIXTURE ONLY\nPED waiting period: 36 calendar months.",
        "synthetic-schedule-24.pdf": (
            "SYNTHETIC FIXTURE ONLY\nPersonal schedule. "
            "PED waiting period: 24 calendar months."
        ),
        "synthetic-life-wording.pdf": (
            "SYNTHETIC FIXTURE ONLY\n"
            "The selected death benefit is stated in the personal schedule."
        ),
        "synthetic-life-schedule.pdf": (
            "SYNTHETIC FIXTURE ONLY\n"
            "The selected death benefit is stated in the personal schedule."
        ),
        "synthetic-schedule.pdf": (
            "SYNTHETIC FIXTURE ONLY\nPersonal schedule for Synthetic member.\n"
            "Initial coverage date must be confirmed by the customer."
        ),
        "synthetic-expense-wording.pdf": (
            "SYNTHETIC FIXTURE ONLY\nRoom cap INR 5000 per day; proportionate deduction "
            "applies only to surgery. Medicines are fully eligible. Nonmedical charges "
            "are excluded. After room adjustments apply INR 10000 deductible then "
            "10 percent co-payment."
        ),
        "synthetic-expense-schedule.pdf": (
            "SYNTHETIC FIXTURE ONLY\nFamily shared sum insured INR 500000. "
            "Policy year 2026-01-01 to 2026-12-31. No aggregate deductible applies."
        ),
    }.items():
        (directory / name).write_bytes(pdf_bytes(content))
    (directory / "synthetic-unreadable.pdf").write_bytes(b"%PDF-broken")
    (artifacts / "private-policy-browser.json").write_text(
        json.dumps(
            {
                "tokens": tokens,
                "session_secret": base64.b64encode(
                    hashlib.sha256(b"assurely-private-policy-browser-only").digest()
                ).decode(),
                "fixtures": str(directory),
                "database": str(database_file),
            }
        )
    )
    await engine.dispose()


if __name__ == "__main__":
    asyncio.run(prepare())
    uvicorn.run(app, host="127.0.0.1", port=8097, access_log=False)
