"""Deterministic health learning; acknowledgements never approve policy evidence."""
from __future__ import annotations

import uuid
from typing import Any, Literal

from pydantic import Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.db.policy_review_store import WorkflowError
from app.models.db.customer_policy import CustomerPolicy, CustomerPolicyTurn
from app.models.db.policy_learning import PolicyLearningEvent
from app.policy_assistant import answers, store
from app.policy_assistant.contracts import Command, json_value

LearningTopic = Literal[
    "waiting_period", "expense", "balance", "disclosures", "exclusions",
    "cis_compare", "employer_compare",
]
LearningAction = Literal["pending", "understood", "explain_again", "unsure", "revisit"]
TOPICS = (
    ("waiting_period", "Waiting periods", "Explain the waiting periods for this member."),
    ("expense", "My share of expenses", "Explain the room rent and co-pay conditions."),
    ("balance", "Available cover", "Explain how the remaining cover is calculated."),
    ("disclosures", "Declarations", "Explain the medical history disclosure requirements."),
    ("exclusions", "Exclusions", "Explain the exclusions in my policy."),
    ("cis_compare", "Policy summary", "Compare my CIS with the policy wording."),
    ("employer_compare", "Employer cover", "Compare my employer cover and personal policy."),
)


class LearningCommand(Command):
    request_key: uuid.UUID
    revision: int = Field(ge=1, strict=True)
    member_id: uuid.UUID
    topic: LearningTopic
    action: LearningAction
    turn_id: uuid.UUID | None = None


async def current_answer(
    db: AsyncSession, policy: CustomerPolicy, member_id: uuid.UUID,
    topic: str, turn_id: uuid.UUID | None,
) -> bool:
    if turn_id is None:
        return False
    turn = await db.scalar(select(CustomerPolicyTurn).where(
        CustomerPolicyTurn.id == turn_id,
        CustomerPolicyTurn.policy_id == policy.id,
        CustomerPolicyTurn.owner_id == policy.owner_id,
        CustomerPolicyTurn.member_id == member_id,
        CustomerPolicyTurn.topic == topic,
    ))
    if (turn is None or turn.response.get("simulated") is not False
            or turn.response.get("revision") != policy.revision):
        return False
    response = await answers.evaluate(db, policy, turn)
    return (response.get("status") == "answered" and response.get("delivery_hold") is False
            and response.get("simulated") is False)


async def view(
    db: AsyncSession, policy: CustomerPolicy, member_id: uuid.UUID,
) -> dict[str, Any]:
    if policy.product_kind != "health":
        raise WorkflowError(409, "Guided learning for this product is not available yet.")
    await answers.member_for(db, policy, member_id)
    # One latest event per topic, portable across PostgreSQL and local fixtures.
    scoped = select(PolicyLearningEvent, func.row_number().over(
        partition_by=PolicyLearningEvent.topic,
        order_by=(PolicyLearningEvent.created_at.desc(), PolicyLearningEvent.id.desc()),
    ).label("position")).where(
        PolicyLearningEvent.policy_id == policy.id,
        PolicyLearningEvent.owner_id == policy.owner_id,
        PolicyLearningEvent.member_id == member_id,
        PolicyLearningEvent.revision == policy.revision,
    ).subquery()
    event = aliased(PolicyLearningEvent, scoped)
    rows = await db.scalars(select(event).where(scoped.c.position == 1).limit(len(TOPICS)))
    latest = {row.topic: row for row in rows}
    items = []
    for topic, label, question in TOPICS:
        row = latest.get(topic)
        state = row.action if row else "pending"
        if row and state == "understood" and not await current_answer(
            db, policy, member_id, topic, row.turn_id,
        ):
            state = "pending"
        items.append({"topic": topic, "label": label, "state": state, "question": question})
    return {"revision": policy.revision, "member_id": str(member_id), "items": items}


async def update(
    db: AsyncSession, policy: CustomerPolicy, command: LearningCommand,
) -> dict[str, Any]:
    if policy.product_kind != "health":
        raise WorkflowError(409, "Guided learning for this product is not available yet.")
    await answers.member_for(db, policy, command.member_id)
    if command.revision != policy.revision:
        raise WorkflowError(409, "The policy changed. Refresh the learning checklist.")
    fingerprint = store.digest({"policy_id": str(policy.id), "command": json_value(command)})
    prior = await db.scalar(select(PolicyLearningEvent).where(
        PolicyLearningEvent.owner_id == policy.owner_id,
        PolicyLearningEvent.request_key == command.request_key,
    ))
    if prior:
        if prior.request_digest != fingerprint:
            raise WorkflowError(409, "This learning request key was used for different details.")
        return await view(db, policy, command.member_id)
    if command.action == "understood" and not await current_answer(
        db, policy, command.member_id, command.topic, command.turn_id,
    ):
        raise WorkflowError(409, "Read a current reviewed answer before marking this understood.")
    db.add(PolicyLearningEvent(
        owner_id=policy.owner_id, policy_id=policy.id, member_id=command.member_id,
        revision=policy.revision, topic=command.topic, action=command.action,
        turn_id=command.turn_id if command.action == "understood" else None,
        request_key=command.request_key, request_digest=fingerprint,
    ))
    await db.flush()
    return await view(db, policy, command.member_id)
