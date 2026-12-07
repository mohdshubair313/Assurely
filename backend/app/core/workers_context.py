"""Request-local bindings; never substitute isolate memory for shared services."""
from contextlib import contextmanager
from contextvars import ContextVar
from typing import Any

_bindings: ContextVar[Any | None] = ContextVar("workers_bindings", default=None)


def workers_bindings() -> Any | None:
    return _bindings.get()


@contextmanager
def workers_scope(env: Any):
    token = _bindings.set(env)
    try:
        yield
    finally:
        _bindings.reset(token)
