from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Integer,
    LargeBinary,
    String,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.models.db import Base


def utcnow() -> datetime:
    return datetime.now(UTC)


class CustomerPolicy(Base):
    __tablename__ = "customer_policies"
    __table_args__ = (
        UniqueConstraint("id", "owner_id"),
        UniqueConstraint("owner_id", "request_key"),
        CheckConstraint("product_kind IN ('health', 'life')", name="ck_customer_policy_kind"),
        CheckConstraint(
            "(product_kind = 'health' AND product_uin IS NULL AND wording_version IS NULL "
            "AND selected_option IS NULL) OR (product_kind = 'life' AND product_uin IS NOT NULL "
            "AND wording_version IS NOT NULL AND selected_option IS NOT NULL AND employer = false)",
            name="ck_customer_policy_product_identity",
        ),
    )
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), index=True)
    request_key: Mapped[uuid.UUID] = mapped_column()
    name: Mapped[str] = mapped_column(String(100))
    employer: Mapped[bool] = mapped_column(Boolean, default=False)
    product_kind: Mapped[str] = mapped_column(String(10), default="health", server_default="health")
    product_uin: Mapped[str | None] = mapped_column(String(80))
    wording_version: Mapped[str | None] = mapped_column(String(100))
    selected_option: Mapped[str | None] = mapped_column(String(150))
    revision: Mapped[int] = mapped_column(Integer, default=1)
    consent_version: Mapped[str] = mapped_column(String(40))
    archived: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class CustomerDocument(Base):
    __tablename__ = "customer_policy_documents"
    __table_args__ = (
        ForeignKeyConstraint(
            ["policy_id", "owner_id"], ["customer_policies.id", "customer_policies.owner_id"]
        ),
        UniqueConstraint("owner_id", "request_key"),
    )
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    policy_id: Mapped[uuid.UUID] = mapped_column(index=True)
    owner_id: Mapped[uuid.UUID] = mapped_column(index=True)
    request_key: Mapped[uuid.UUID] = mapped_column()
    kind: Mapped[str] = mapped_column(String(20))
    filename: Mapped[str] = mapped_column(String(120))
    sha256: Mapped[str] = mapped_column(String(64))
    content: Mapped[bytes] = mapped_column(LargeBinary)
    state: Mapped[str] = mapped_column(String(20), default="uploaded")
    pages: Mapped[list[str]] = mapped_column(JSON, default=list)
    candidates: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    failure: Mapped[str | None] = mapped_column(String(80))
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    processing_started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class CustomerMember(Base):
    __tablename__ = "customer_policy_members"
    __table_args__ = (
        ForeignKeyConstraint(
            ["policy_id", "owner_id"], ["customer_policies.id", "customer_policies.owner_id"]
        ),
        UniqueConstraint("owner_id", "request_key"),
    )
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    policy_id: Mapped[uuid.UUID] = mapped_column(index=True)
    owner_id: Mapped[uuid.UUID] = mapped_column(index=True)
    request_key: Mapped[uuid.UUID] = mapped_column()
    name: Mapped[str] = mapped_column(String(80))
    details: Mapped[dict[str, Any]] = mapped_column(JSON)


class CustomerPolicyTurn(Base):
    __tablename__ = "customer_policy_turns"
    __table_args__ = (
        ForeignKeyConstraint(
            ["policy_id", "owner_id"], ["customer_policies.id", "customer_policies.owner_id"]
        ),
        UniqueConstraint("owner_id", "request_key"),
    )
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    policy_id: Mapped[uuid.UUID] = mapped_column(index=True)
    owner_id: Mapped[uuid.UUID] = mapped_column(index=True)
    member_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("customer_policy_members.id"))
    request_key: Mapped[uuid.UUID] = mapped_column()
    request_digest: Mapped[str] = mapped_column(String(64))
    question: Mapped[str] = mapped_column(String(4000))
    topic: Mapped[str] = mapped_column(String(30))
    inputs: Mapped[dict[str, Any]] = mapped_column(JSON)
    response: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class CustomerPolicyReview(Base):
    __tablename__ = "customer_policy_reviews"
    __table_args__ = (
        UniqueConstraint("policy_id", "revision"),
        ForeignKeyConstraint(
            ["policy_id", "owner_id"], ["customer_policies.id", "customer_policies.owner_id"]
        ),
    )
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    policy_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("customer_policies.id"), index=True)
    owner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    revision: Mapped[int] = mapped_column(Integer)
    state: Mapped[str] = mapped_column(String(20), default="pending")
    assigned_reviewer: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    terms_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("policy_terms.id"))
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class CustomerPolicyReviewEvent(Base):
    __tablename__ = "customer_policy_review_events"
    __table_args__ = (UniqueConstraint("actor_id", "request_key"),)
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    review_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("customer_policy_reviews.id"))
    actor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    request_key: Mapped[uuid.UUID] = mapped_column()
    action: Mapped[str] = mapped_column(String(20))
    request_digest: Mapped[str] = mapped_column(String(64))
    reason_digest: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class CustomerQuestionRequest(Base):
    __tablename__ = "customer_policy_question_requests"
    __table_args__ = (UniqueConstraint("owner_id", "request_key"),)
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    request_key: Mapped[uuid.UUID] = mapped_column()
    turn_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("customer_policy_turns.id"))
    request_digest: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, index=True
    )
