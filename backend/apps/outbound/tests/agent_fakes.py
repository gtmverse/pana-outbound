"""A scripted stand-in for the OpenAI Responses client, for agent tests."""

from __future__ import annotations

import json
from types import SimpleNamespace


class _Item(SimpleNamespace):
    def model_dump(self, **kw):
        return {k: v for k, v in self.__dict__.items() if v is not None}


def call(name: str, args: dict | None = None, call_id: str | None = None) -> _Item:
    return _Item(type="function_call", name=name, arguments=json.dumps(args or {}), call_id=call_id or f"c_{name}")


def search(query: str) -> _Item:
    return _Item(type="web_search_call", id="ws_1", status="completed", action=SimpleNamespace(query=query))


def message(text: str) -> _Item:
    return _Item(type="message", role="assistant", content=[SimpleNamespace(type="output_text", text=text)])


def turn(*items, tokens_in: int = 1000, tokens_out: int = 200):
    return SimpleNamespace(
        output=list(items),
        usage=SimpleNamespace(
            input_tokens=tokens_in,
            output_tokens=tokens_out,
            input_tokens_details=SimpleNamespace(cached_tokens=0),
        ),
    )


class FakeClient:
    """Plays back one response per call; records what each request sent."""

    def __init__(self, *turns):
        self.turns = list(turns)
        self.requests: list[dict] = []
        self.responses = self

    def create(self, **kwargs):
        # Snapshot: the loop keeps appending to the same input list.
        self.requests.append({**kwargs, "input": list(kwargs.get("input") or [])})
        if not self.turns:
            raise AssertionError("FakeClient ran out of scripted turns")
        return self.turns.pop(0)
