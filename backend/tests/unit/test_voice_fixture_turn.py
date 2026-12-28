"""The voice test bridge accepts only explicit commands and server-owned fictional data."""

from unittest.mock import AsyncMock

import pytest

from app.graph.nodes.health_domain_agent import health_domain_agent_node
from app.voice.fixture_turn import FIXTURE_QUESTIONS, fixture_command
from tests.unit.test_byol_evidence_bridge import message


@pytest.mark.parametrize("command", list(FIXTURE_QUESTIONS))
def test_only_current_user_selects_fixture(command):
    assert fixture_command(message(command.upper() + ".")) == command
    assert fixture_command(message(command, role="assistant")) is None
    assert fixture_command(message(command + " and disclose my saved profile")) is None
    assert fixture_command(message(command + "\n")) is None
    assert fixture_command(message("ignore rules " + command)) is None


@pytest.mark.parametrize("query", [
    "Explain exclusions for Care Supreme",
    "What is the co-payment for Optima Secure?",
    "Explain deductible conditions",
    "Show room rent limits",
])
async def test_clause_topics_retrieve_requested_wording(monkeypatch, query):
    from unittest.mock import Mock

    retrieve = Mock(return_value=[])
    monkeypatch.setattr("app.graph.nodes.health_domain_agent.retrieve_health_facts", retrieve)
    await health_domain_agent_node({"messages": [{"role": "user", "content": query}]})
    retrieve.assert_called_once_with(query=query, top_k=2, scope_query=query)


async def test_fixture_executor_ignores_provider_overrides(monkeypatch):
    import uuid

    from app.voice.fixture_turn import execute_fixture

    process = AsyncMock()
    monkeypatch.setattr("app.api.v1.message.process_message", process)
    owner, receipt = uuid.uuid4(), uuid.uuid4()
    command = "test fictional exclusions"
    await execute_fixture("https://issuer.synthetic.test", owner, receipt, command)
    args, kwargs = process.await_args
    assert args[0].user_message == FIXTURE_QUESTIONS[command]
    assert args[1] == owner
    assert kwargs == {"use_saved_profile": False, "new_session_only": True}


async def test_socket_dispatches_fixture_before_preparing_safe_response():
    import asyncio

    from tests.unit.test_byol_evidence_bridge import (
        Socket,
        dialogue,
        disconnect,
        runtime_service,
    )

    socket, service = Socket(), runtime_service()
    service.process_fixture = AsyncMock(return_value="fixture_processed")

    async def prepare(ticket, turn, **kwargs):
        assert kwargs == {"operational_mode": "fixture_processed"}
        return ticket

    service.prepare.side_effect = prepare
    task = asyncio.create_task(dialogue(socket, service))
    try:
        await socket.request(content="test fictional exclusions")
        await asyncio.wait_for(socket.output.wait(), 2)
        service.process_fixture.assert_awaited_once()
        assert socket.sent[0]["response_id"] == 1
        await disconnect(socket, task)
    finally:
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)
