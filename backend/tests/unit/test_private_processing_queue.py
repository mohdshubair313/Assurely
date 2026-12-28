"""Bounded admission protects uploads without mutating documents or leaking permits."""
import asyncio
import uuid

import pytest
from fastapi import HTTPException

from app.api.v1 import customer_policies as api


@pytest.mark.asyncio
async def test_busy_processing_returns_retry_before_opening_database(monkeypatch):
    semaphore = asyncio.Semaphore(2)
    await semaphore.acquire()
    await semaphore.acquire()
    monkeypatch.setattr(api, "processing_slots", semaphore)
    monkeypatch.setattr(api, "PROCESSING_QUEUE_SECONDS", 0.01)

    def unexpected_database():
        pytest.fail("Busy processing must not open document storage")

    monkeypatch.setattr(api, "session_factory", unexpected_database)
    with pytest.raises(HTTPException) as caught:
        await api.process_document(uuid.uuid4(), uuid.uuid4(), uuid.uuid4())
    assert caught.value.status_code == 429
    assert caught.value.headers == {"Retry-After": "3"}
    assert semaphore.locked()
    semaphore.release()
    semaphore.release()
    async with api.processing_slot():
        assert not semaphore.locked()


@pytest.mark.asyncio
async def test_cancelled_waiter_does_not_release_another_holder(monkeypatch):
    semaphore = asyncio.Semaphore(1)
    await semaphore.acquire()
    monkeypatch.setattr(api, "processing_slots", semaphore)
    waiting = asyncio.Event()

    async def waiter():
        waiting.set()
        async with api.processing_slot():
            pytest.fail("A cancelled waiter must not acquire a held permit")

    task = asyncio.create_task(waiter())
    await waiting.wait()
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    assert semaphore.locked()
    semaphore.release()
    async with api.processing_slot():
        assert semaphore.locked()


@pytest.mark.asyncio
async def test_cancelled_holder_releases_slot_for_retry(monkeypatch):
    semaphore = asyncio.Semaphore(1)
    monkeypatch.setattr(api, "processing_slots", semaphore)
    acquired = asyncio.Event()

    async def holder():
        async with api.processing_slot():
            acquired.set()
            await asyncio.Event().wait()

    task = asyncio.create_task(holder())
    await acquired.wait()
    assert semaphore.locked()
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    async with api.processing_slot():
        assert semaphore.locked()
    assert not semaphore.locked()
