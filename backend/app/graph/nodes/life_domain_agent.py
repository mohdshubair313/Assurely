"""Owner-bound life evidence bridge. This node never writes final output."""
from __future__ import annotations

import uuid
from typing import Any

from pydantic import model_validator
from sqlalchemy import select

from app.db.policy_review_store import WorkflowError
from app.graph.state import SessionState
from app.models.db.customer_policy import CustomerPolicyTurn
from app.policy_assistant import answers, store
from app.policy_assistant.contracts import QuestionCommand


def session_factory() -> Any:
    from app.api.v1.customer_policies import session_factory as private_factory

    return private_factory()


class LifeGraphRequest(QuestionCommand):
    policy_id: uuid.UUID

    @model_validator(mode="after")
    def life_only(self) -> LifeGraphRequest:
        if self.life_inputs is None or self.inputs.model_fields_set:
            raise ValueError("Explicit life inputs are required")
        return self


async def fresh_life_answer(state: SessionState) -> dict[str, Any] | None:
    reference = state.get("draft_output", {}).get("private_life_reference")
    if not reference or not state.get("user_id"):
        return None
    try:
        owner = uuid.UUID(str(state.get("user_id")))
        async with session_factory()() as db, db.begin():
            policy = await store.owned(db, owner, uuid.UUID(reference["policy_id"]))
            if policy.product_kind != "life":
                return None
            turn = await db.scalar(select(CustomerPolicyTurn).where(
                CustomerPolicyTurn.id == uuid.UUID(reference["turn_id"]),
                CustomerPolicyTurn.policy_id == policy.id,
                CustomerPolicyTurn.owner_id == owner,
            ))
            return await answers.evaluate(db, policy, turn) if turn is not None else None
    except (ValueError, WorkflowError):
        return None


async def life_domain_agent_node(state: SessionState) -> dict[str, Any]:
    draft: dict[str, Any] = {"private_life_graph": True, "private_life_answer": None}
    request = state.get("life_policy_request")
    if request and state.get("user_id"):
        try:
            command = LifeGraphRequest.model_validate(request)
            owner = uuid.UUID(str(state.get("user_id")))
        except ValueError as exc:
            raise WorkflowError(422, "Supply a valid private life policy question.") from exc
        async with session_factory()() as db, db.begin():
            policy = await store.owned(db, owner, command.policy_id)
            if policy.product_kind != "life":
                raise WorkflowError(422, "Select a private life policy.")
            question = QuestionCommand.model_validate(
                command.model_dump(exclude={"policy_id"}, exclude_unset=True)
            )
            answer = await answers.question(db, policy, question)
            draft["private_life_reference"] = {
                "policy_id": str(policy.id), "turn_id": answer["turn_id"],
            }
            draft["private_life_answer"] = answer
    return {"draft_output": draft, "retrieved_facts": [], "hidden_clauses": [],
            "approved": False, "delivery_hold": True,
            "missing_fields": [] if draft["private_life_answer"] else ["life_policy_request"]}
