"""Private-policy acceptance on an explicitly disposable, empty local PostgreSQL database."""

import asyncio
import base64
import os
import re
import uuid
from datetime import UTC, datetime, timedelta

import httpx
import pytest
import pytest_asyncio
from alembic.config import Config
from fastapi import FastAPI
from sqlalchemy import create_engine, delete, func, inspect, select, text, update
from sqlalchemy.engine import make_url
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from alembic import command
from app.api.v1 import customer_policies as api
from app.api.v1.customer_policy_reviews import router as review_router
from app.core import config
from app.core.consent import CONSENT_VERSION
from app.core.policy_review_auth import require_policy_reviewer
from app.core.security import require_authenticated_user_id
from app.db.policy_review_store import Reviewer, WorkflowError
from app.models.db.consent_record import ConsentRecord
from app.models.db.customer_policy import (
    CustomerDocument,
    CustomerPolicyReview,
    CustomerPolicyReviewEvent,
    CustomerPolicyTurn,
    CustomerQuestionRequest,
)
from app.models.db.policy_terms import PolicyTerms
from app.models.db.user import User
from app.policy_assistant import reviews, store
from app.policy_assistant.documents import extract_pdf
from tests.unit.test_customer_policy_safety import approved_question
from tests.unit.test_customer_policy_safety import (
    test_consent_revocation_blocks_access_but_allows_content_erasure as test_postgres_erasure,
)
from tests.unit.test_customer_policy_uploads import create_policy, pdf_bytes
from tests.unit.test_customer_policy_uploads import (
    test_failed_processing_retry_and_removal as test_postgres_failed_pdf,
)
from tests.unit.test_customer_policy_uploads import (
    test_owned_upload_processing_download_and_second_account as test_postgres_upload_ownership,
)
from tests.unit.test_customer_policy_waiting import (
    member,
    upload,
)
from tests.unit.test_customer_policy_waiting import (
    test_policy_switch_and_foreign_member_or_turn_are_rejected as test_postgres_policy_scope,
)
from tests.unit.test_customer_policy_waiting import (
    test_upload_missing_date_followup_reviewed_cited_answer as test_postgres_waiting_journey,
)

__all__ = [
    "test_postgres_erasure", "test_postgres_failed_pdf", "test_postgres_upload_ownership",
    "test_postgres_policy_scope", "test_postgres_waiting_journey",
]

URL = os.environ.get("PRIVATE_POLICY_TEST_DATABASE_URL", "")
pytestmark = pytest.mark.skipif(
    not URL, reason="Explicit disposable private-policy database required"
)


def isolated_url(value):
    parsed = make_url(value)
    if (
        parsed.drivername != "postgresql+asyncpg"
        or parsed.host not in {"127.0.0.1", "localhost", "::1"}
        or not re.fullmatch(r"assurely_private_policy_test_[a-z0-9_]{1,24}", parsed.database or "")
    ):
        raise RuntimeError("Refusing a non-local or non-disposable private-policy test database")
    return parsed


def migrate(url, operation, revision):
    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(config, "get_settings", lambda: config.Settings(
            _env_file=None, database_url=url.render_as_string(hide_password=False)
        ))
        operation(Config("alembic.ini"), revision)


@pytest.fixture(scope="module")
def postgres_database():
    url = isolated_url(URL)
    engine = create_engine(url.set(drivername="postgresql+psycopg"), hide_parameters=True)
    try:
        with engine.connect() as db:
            if inspect(db).get_table_names():
                raise RuntimeError("Refusing to migrate a non-empty private-policy test database")
        migrate(url, command.upgrade, "017_voice_byol_turns")
        with engine.begin() as db:
            document = db.scalar(text("""
                INSERT INTO policy_documents (insurer, product_name, version_hash)
                VALUES ('SYNTHETIC', 'Migration preservation fixture', repeat('a',64)) RETURNING id
            """))
            db.execute(text("""
                INSERT INTO policy_terms
                    (policy_document_id, version_hash, effective_date, entry_age_min,
                     entry_age_max, waiting_period_days_preexisting)
                VALUES (:document, repeat('b',64), '2025-01-01',18,65,730)
            """), {"document": document})
        migrate(url, command.upgrade, "018_customer_policies")
        migrate(url, command.downgrade, "017_voice_byol_turns")
        migrate(url, command.upgrade, "018_customer_policies")
        with engine.connect() as db:
            assert db.scalar(text("SELECT version_num FROM alembic_version")) == (
                "018_customer_policies"
            )
            assert db.execute(text("""
                SELECT entry_age_min, entry_age_max, waiting_period_days_preexisting
                FROM policy_terms WHERE record_kind='legacy'
            """)).one() == (18, 65, 730)
        migrate(url, command.upgrade, "019_policy_learning")
        with engine.connect() as db:
            assert "policy_learning_events" in inspect(db).get_table_names()
        migrate(url, command.downgrade, "018_customer_policies")
        with engine.connect() as db:
            assert "policy_learning_events" not in inspect(db).get_table_names()
        migrate(url, command.upgrade, "019_policy_learning")
        migrate(url, command.upgrade, "020_life_policy")
        yield url
    finally:
        engine.dispose()


@pytest_asyncio.fixture
async def private_client(postgres_database, monkeypatch):
    engine = create_async_engine(postgres_database, poolclass=NullPool, hide_parameters=True)
    factory = async_sessionmaker(engine, expire_on_commit=False, autoflush=False)
    owners = [uuid.uuid4(), uuid.uuid4(), uuid.uuid4()]
    async with factory() as db, db.begin():
        for owner in owners:
            db.add(User(id=owner, role="customer"))
            await db.flush()
            db.add(ConsentRecord(
                user_id=owner, scope="process_comparison", purpose_version=CONSENT_VERSION,
                granted_at=datetime.now(UTC),
            ))
    app = FastAPI()
    app.include_router(api.router, prefix="/v1")
    app.include_router(review_router, prefix="/v1")
    identity = {"owner": owners[0]}
    app.dependency_overrides[require_authenticated_user_id] = lambda: identity["owner"]
    app.dependency_overrides[require_policy_reviewer] = lambda: Reviewer(
        subject=owners[2], issuer="https://synthetic.invalid"
    )
    monkeypatch.setenv("POLICY_REVIEWER_SUBJECTS", '["' + str(owners[2]) + '"]')
    monkeypatch.setenv("AUTH_ISSUER", "https://synthetic.invalid")
    monkeypatch.setattr(api, "session_factory", lambda: factory)
    monkeypatch.setattr(api, "process_pdf", extract_pdf)
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        yield client, factory, identity, owners, engine
    await engine.dispose()


async def test_postgres_concurrent_upload_processing_question_and_review_receipts(private_client):
    client, factory, _, _, engine = private_client
    creation = {
        "request_key": str(uuid.uuid4()), "name": "Synthetic concurrent policy",
        "document_consent_version": "private-documents-2026-12-02",
    }
    responses = await asyncio.gather(*(
        client.post("/v1/customer-policies", json=creation) for _ in range(5)
    ))
    assert all(response.status_code == 201 for response in responses)
    policy = responses[0].json()["id"]
    assert all(response.json()["id"] == policy for response in responses)
    body = {
        "request_key": str(uuid.uuid4()), "kind": "wording", "filename": "synthetic.pdf",
        "content_base64": base64.b64encode(pdf_bytes(
            "SYNTHETIC FIXTURE\nPED waiting period: 24 calendar months."
        )).decode(),
    }
    responses = await asyncio.gather(*(
        client.post(f"/v1/customer-policies/{policy}/documents", json=body) for _ in range(5)
    ))
    assert all(response.status_code == 201 for response in responses)
    document = responses[0].json()["id"]
    assert all(response.json()["id"] == document for response in responses)
    results = await asyncio.gather(*(
        client.post(f"/v1/customer-policies/{policy}/documents/{document}/process")
        for _ in range(5)
    ))
    assert all(response.status_code == 200 for response in results)
    async with factory() as db:
        stored = await db.get(CustomerDocument, uuid.UUID(document))
        assert stored.state == "ready" and stored.attempts == 1
    await upload(client, policy, "Synthetic schedule for the covered member.", "schedule")
    selected = await member(client, policy)
    question = {
        "request_key": str(uuid.uuid4()), "member_id": selected,
        "question": "When does my waiting period end?",
        "inputs": {"coverage_start": "2025-01-31"},
    }
    responses = await asyncio.gather(*(
        client.post(f"/v1/customer-policies/{policy}/questions", json=question) for _ in range(5)
    ))
    assert all(response.status_code == 200 for response in responses)
    held = responses[0].json()
    assert all(response.json()["turn_id"] == held["turn_id"] for response in responses)
    claim = await client.post(
        f"/v1/customer-policy-reviews/{held['review_reference']}/claim", json={}
    )
    assert claim.status_code == 200, claim.text
    details = claim.json()
    decision = {
        "request_key": str(uuid.uuid4()), "revision": details["revision"], "action": "approve",
        "reason": "Independent synthetic concurrency review",
        "rules": {**details["proposed_rules"], "document_match_confirmed": True},
        "expires_at": (datetime.now(UTC) + timedelta(days=1)).isoformat(),
    }
    responses = await asyncio.gather(*(
        client.post(
            f"/v1/customer-policy-reviews/{details['id']}/decision", json=decision
        ) for _ in range(5)
    ))
    assert all(response.status_code == 200 for response in responses)
    assert all(response.json() == responses[0].json() for response in responses), [
        response.json() for response in responses
    ]
    assert responses[0].json()["state"] == "approved"
    async with factory() as db:
        assert await db.scalar(select(func.count()).select_from(CustomerPolicyTurn).where(
            CustomerPolicyTurn.policy_id == uuid.UUID(policy)
        )) == 1
        assert await db.scalar(select(func.count()).select_from(CustomerQuestionRequest).where(
            CustomerQuestionRequest.request_key == uuid.UUID(question["request_key"])
        )) == 1
        assert await db.scalar(select(func.count()).select_from(CustomerPolicyReviewEvent).where(
            CustomerPolicyReviewEvent.review_id == uuid.UUID(details["id"])
        )) == 1
    await engine.dispose()
    refreshed = await client.get(
        f"/v1/customer-policies/{policy}/questions/{held['turn_id']}"
    )
    assert refreshed.json()["calculations"][0]["result"] == "2027-01-31"


async def test_postgres_only_one_concurrent_reviewer_claim_succeeds(private_client, monkeypatch):
    client, factory, _, owners, _ = private_client
    policy = await create_policy(client)
    await upload(client, policy, "PED waiting period: 24 calendar months.")
    await upload(client, policy, "Synthetic member schedule.", "schedule")
    selected = await member(client, policy)
    held = (await client.post(f"/v1/customer-policies/{policy}/questions", json={
        "request_key": str(uuid.uuid4()), "member_id": selected, "question": "Waiting period?",
    })).json()
    arrived, barrier = 0, asyncio.Event()
    original_owned = store.owned

    async def synchronized_owned(*args, **kwargs):
        nonlocal arrived
        arrived += 1
        if arrived == 2:
            barrier.set()
        await asyncio.wait_for(barrier.wait(), timeout=5)
        return await original_owned(*args, **kwargs)

    monkeypatch.setattr(store, "owned", synchronized_owned)

    async def claim(actor):
        try:
            async with factory() as db, db.begin():
                row, _ = await reviews.assigned(
                    db, actor, uuid.UUID(held["review_reference"]), claim=True
                )
                return row.assigned_reviewer
        except WorkflowError as failure:
            assert failure.status == 403
            return None

    results = await asyncio.gather(*(
        claim(Reviewer(subject=owner, issuer="https://synthetic.invalid")) for owner in owners[1:]
    ))
    assert sum(result is not None for result in results) == 1, results
    async with factory() as db:
        row = await db.get(CustomerPolicyReview, uuid.UUID(held["review_reference"]))
        assert row.assigned_reviewer == next(result for result in results if result is not None)


async def test_postgres_immutable_decisions_terms_and_owner_foreign_key(private_client):
    client, factory, _, owners, _ = private_client
    policy, _, held = await approved_question(client)
    async with factory() as db:
        event = await db.scalar(select(CustomerPolicyReviewEvent.id).where(
            CustomerPolicyReviewEvent.review_id == uuid.UUID(held["review_reference"])
        ))
        terms = await db.scalar(select(PolicyTerms.id).where(
            PolicyTerms.customer_policy_id == uuid.UUID(policy)
        ))
    commands = [
        update(CustomerPolicyReviewEvent).where(CustomerPolicyReviewEvent.id == event).values(
            action="revoke"
        ),
        delete(CustomerPolicyReviewEvent).where(CustomerPolicyReviewEvent.id == event),
        update(PolicyTerms).where(PolicyTerms.id == terms).values(reviewed_facts_json={}),
        delete(PolicyTerms).where(PolicyTerms.id == terms),
        update(CustomerDocument).where(CustomerDocument.policy_id == uuid.UUID(policy)).values(
            owner_id=owners[1]
        ),
    ]
    for statement in commands:
        with pytest.raises(DBAPIError):
            async with factory() as db, db.begin():
                await db.execute(statement)
    assert (await client.get(
        f"/v1/customer-policies/{policy}/questions/{held['turn_id']}"
    )).json()["status"] == "answered"


async def test_postgres_busy_policy_lock_fails_closed_and_can_retry(private_client):
    client, factory, _, owners, _ = private_client
    policy = await create_policy(client)
    async with factory() as first, first.begin():
        await store.owned(first, owners[0], uuid.UUID(policy))
        with pytest.raises(DBAPIError) as failure:
            async with factory() as second, second.begin():
                await store.owned(second, owners[0], uuid.UUID(policy), nowait=True)
        assert failure.value.orig.sqlstate == "55P03"
    async with factory() as db, db.begin():
        assert (await store.owned(db, owners[0], uuid.UUID(policy), nowait=True)).id == (
            uuid.UUID(policy)
        )


async def test_postgres_history_prevents_destructive_downgrade(private_client, postgres_database):
    client, factory, *_ = private_client
    await create_policy(client)
    with pytest.raises(RuntimeError, match="must not be discarded"):
        await asyncio.to_thread(
            migrate, postgres_database, command.downgrade, "017_voice_byol_turns"
        )
    async with factory() as db:
        assert await db.scalar(text("SELECT version_num FROM alembic_version")) == (
            "020_life_policy"
        )
        assert await db.scalar(select(func.count()).select_from(CustomerPolicyReview)) is not None
