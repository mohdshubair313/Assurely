"""Per-request graph execution; private policy receipts supply durable idempotence."""
from __future__ import annotations

from typing import Any

from sqlalchemy import select

from app.db.policy_review_store import WorkflowError
from app.graph.build_graph import build_graph
from app.graph.state import create_initial_state
from app.models.db.customer_policy import CustomerPolicyTurn, CustomerQuestionRequest
from app.policy_assistant import answers, store
from app.policy_assistant.contracts import QuestionCommand


async def run_life_question(owner: Any, policy_id: Any, command: QuestionCommand) -> dict[str, Any]:
    # A fresh graph/checkpointer per invocation cannot resume another account's state.
    state = create_initial_state(str(command.request_key), user_message=command.question,
                                 user_id=str(owner))
    state["life_policy_request"] = {
        "policy_id": str(policy_id), **command.model_dump(mode="json", exclude_unset=True),
    }
    result = await build_graph().ainvoke(state, config={
        "configurable": {"thread_id": str(command.request_key)},
    })
    if result.get("input_status") != "accepted":
        raise WorkflowError(422, "This life question needs a safe, supported request.")
    from app.api.v1.customer_policies import session_factory

    async with session_factory()() as db, db.begin():
        policy = await store.owned(db, owner, policy_id)
        receipt = await db.scalar(select(CustomerQuestionRequest).where(
            CustomerQuestionRequest.owner_id == owner,
            CustomerQuestionRequest.request_key == command.request_key,
        ))
        turn = await db.get(CustomerPolicyTurn, receipt.turn_id) if receipt else None
        if turn is None or turn.owner_id != owner or turn.policy_id != policy.id:
            raise WorkflowError(409, "Refresh the life policy before retrying this question.")
        # Never deliver the graph snapshot. Recheck consent, version and approval now.
        return await answers.evaluate(db, policy, turn)
