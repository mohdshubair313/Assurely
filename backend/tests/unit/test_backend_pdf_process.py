"""Backend-local subprocess cleanup remains mandatory after service consolidation."""

from unittest.mock import Mock

import pytest

from app.policy_assistant import documents


def test_backend_parser_runs_real_child_process():
    from tests.unit.test_customer_policy_uploads import pdf_bytes

    result = documents.process_pdf(pdf_bytes("SYNTHETIC searchable policy document text."))
    assert result["state"] == "ready"
    assert len(result["pages"]) == 1
    assert "SYNTHETIC searchable policy document text." in result["pages"][0]


@pytest.mark.parametrize("outcome", ["ready", "timeout", "broken_pipe"])
def test_parser_child_is_bounded_and_cleaned_up(monkeypatch, outcome):
    pages = ["Synthetic first page citation.", "Synthetic second page citation."]
    receiver, sender, child, context = Mock(), Mock(), Mock(), Mock()
    context.Pipe.return_value = receiver, sender
    context.Process.return_value = child
    receiver.poll.return_value = outcome != "timeout"
    receiver.recv.return_value = {"state": "ready", "failure": None, "pages": pages}
    if outcome == "broken_pipe":
        receiver.recv.side_effect = EOFError
    child.is_alive.return_value = outcome != "ready"
    get_context = Mock(return_value=context)
    monkeypatch.setattr(documents.multiprocessing, "get_context", get_context)

    result = documents.process_pdf(b"%PDF-synthetic")
    get_context.assert_called_once_with("spawn")
    receiver.poll.assert_called_once_with(15)
    child.start.assert_called_once()
    sender.close.assert_called_once()
    receiver.close.assert_called_once()
    child.join.assert_called_once_with(timeout=2)
    child.close.assert_called_once()
    if outcome == "ready":
        assert result["pages"] == pages
        child.terminate.assert_not_called()
    else:
        child.terminate.assert_called_once()
        assert result == {"state": "failed", "pages": [], "failure":
                          "processing_timeout" if outcome == "timeout" else "processing_failed"}
