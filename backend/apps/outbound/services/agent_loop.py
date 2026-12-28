"""The loop behind the real agents (Quill, Echo, Atlas).

An agent gets a goal (instructions + input), a set of tools and a `finish`
tool whose arguments are its final answer. Each turn the model decides what to
call; we run function tools and feed results back, OpenAI runs web search
itself. The loop ends when the model calls `finish` with a valid answer, or
when it hits its step, cost or time cap, at which point it is told to finish
with what it has.

Every step is written to the AgentRun (steps, cost_usd) and its current
activity shows in the live view. Nothing here sends email or spends credits:
tools do that, each with its own guard.
"""

from __future__ import annotations

import json
import logging
import time
from dataclasses import dataclass, field
from decimal import Decimal
from typing import Any, Callable, Generic, TypeVar

from django.conf import settings
from django.utils import timezone
from pydantic import BaseModel, ValidationError

from apps.outbound.services import agent_runs

logger = logging.getLogger(__name__)

T = TypeVar("T", bound=BaseModel)

FINISH = "finish"
MAX_TOOL_OUTPUT_CHARS = 12_000
MAX_STEPS_RECORDED = 60


class AgentError(Exception):
    """The agent could not produce an answer (AI unavailable, gave up, bad output)."""


@dataclass
class Tool:
    name: str
    description: str
    params: type[BaseModel]
    run: Callable[[BaseModel], Any]
    # One line for the live view and the step log, e.g. 'Reading acme.com/about'.
    describe: Callable[[BaseModel], str] = lambda args: ""

    def spec(self) -> dict:
        from openai.lib._pydantic import to_strict_json_schema

        return {
            "type": "function",
            "name": self.name,
            "description": self.description,
            "parameters": to_strict_json_schema(self.params),
            "strict": True,
        }


@dataclass
class Limits:
    max_steps: int = 8          # model turns
    max_cost_usd: float = 0.05  # AI usage, estimated from tokens and searches
    max_seconds: float = 120.0
    max_web_searches: int = 4


@dataclass
class AgentResult(Generic[T]):
    output: T
    steps: list[dict] = field(default_factory=list)
    cost_usd: float = 0.0
    turns: int = 0
    stopped: str = ""  # "", or why it was made to finish early


def _price(name: str, default: float) -> float:
    try:
        return float(getattr(settings, name, default))
    except (TypeError, ValueError):
        return default


def usage_cost(usage) -> float:
    """Estimated dollars for one response's tokens (prices are settings)."""
    if usage is None:
        return 0.0
    tokens_in = getattr(usage, "input_tokens", 0) or 0
    tokens_out = getattr(usage, "output_tokens", 0) or 0
    details = getattr(usage, "input_tokens_details", None)
    cached = getattr(details, "cached_tokens", 0) or 0
    per_in = _price("OUTBOUND_AI_PRICE_INPUT_PER_M", 1.25)
    per_cached = _price("OUTBOUND_AI_PRICE_CACHED_INPUT_PER_M", 0.125)
    per_out = _price("OUTBOUND_AI_PRICE_OUTPUT_PER_M", 10.0)
    return ((tokens_in - cached) * per_in + cached * per_cached + tokens_out * per_out) / 1_000_000


def _short(value: Any, limit: int = MAX_TOOL_OUTPUT_CHARS) -> str:
    text = value if isinstance(value, str) else json.dumps(value, ensure_ascii=False, default=str)
    return text if len(text) <= limit else text[:limit] + "\n…(truncated)"


def _item_dict(item) -> dict:
    if isinstance(item, dict):
        return item
    return item.model_dump(mode="json", exclude_none=True)


class _Recorder:
    """Keeps the step log and pushes the latest activity to the live view."""

    def __init__(self, handle: agent_runs.RunHandle):
        self.handle = handle
        self.steps: list[dict] = []

    def add(self, kind: str, text: str) -> None:
        text = (text or "").strip()
        if not text:
            return
        if len(self.steps) < MAX_STEPS_RECORDED:
            self.steps.append({"at": timezone.now().isoformat(), "kind": kind, "text": text[:300]})
        self.handle.step(text[:300])

    def save(self, cost: float) -> None:
        run = self.handle.run
        if run is None:
            return
        run.steps = self.steps
        run.cost_usd = Decimal(str(round(cost, 4)))
        agent_runs._save(run, ["steps", "cost_usd", "detail"])


def run_agent(
    *,
    workspace_id,
    agent: str,
    label: str,
    detail: str = "",
    instructions: str,
    input_text: str,
    tools: list[Tool],
    finish: type[T],
    finish_description: str,
    limits: Limits | None = None,
    web_search: bool = False,
    campaign=None,
    effort: str = "low",
    summarize: Callable[[T], str] | None = None,
    client=None,
) -> AgentResult[T]:
    """Run one agent to completion. Raises AgentError if it can't finish."""
    from apps.outbound.services import ai

    limits = limits or Limits()
    if client is None:
        try:
            client = ai._client()
        except ai.AIError as exc:
            raise AgentError(str(exc)) from exc
    by_name = {t.name: t for t in tools}
    finish_tool = Tool(name=FINISH, description=finish_description, params=finish, run=lambda a: a)
    specs = [t.spec() for t in tools] + [finish_tool.spec()]
    if web_search:
        specs.append({"type": "web_search"})

    items: list[Any] = [{"role": "user", "content": input_text}]
    cost = 0.0
    searches = 0
    started = time.monotonic()
    stopped = ""

    with agent_runs.track(workspace_id, agent, label, detail=detail, campaign=campaign) as handle:
        rec = _Recorder(handle)
        try:
            # Two turns past the cap: one forced finish, one retry if its answer was invalid.
            for turn in range(1, limits.max_steps + 3):
                if not stopped:
                    if turn > limits.max_steps:
                        stopped = "step limit"
                    elif cost >= limits.max_cost_usd:
                        stopped = "cost limit"
                    elif time.monotonic() - started >= limits.max_seconds:
                        stopped = "time limit"
                    if stopped:
                        rec.add("limit", f"Reached its {stopped}; finishing with what it has")
                        items.append({
                            "role": "user",
                            "content": f"You have reached your {stopped}. Call {FINISH} now with what you have.",
                        })
                # The tool list stays the same every turn; tool_choice forces the finish.
                choice: Any = {"type": "function", "name": FINISH} if stopped else "required"

                response = _create(client, ai._model(), instructions, items, specs, choice, effort)
                cost += usage_cost(getattr(response, "usage", None))
                output = list(getattr(response, "output", None) or [])
                items.extend(_item_dict(i) for i in output)

                finished = None
                for item in output:
                    kind = getattr(item, "type", "")
                    if kind == "web_search_call":
                        searches += 1
                        cost += _price("OUTBOUND_AI_PRICE_WEB_SEARCH", 0.01)
                        query = getattr(getattr(item, "action", None), "query", "") or ""
                        rec.add("web_search", f"Searched the web: {query}" if query else "Searched the web")
                        if searches == limits.max_web_searches:
                            items.append({"role": "user", "content": "That was your last web search; use your other tools or finish."})
                    elif kind == "function_call":
                        result, done = _call(item, by_name, finish_tool, finish, rec)
                        if done is not None:
                            finished = done
                        else:
                            items.append({"type": "function_call_output", "call_id": item.call_id, "output": result})
                    elif kind == "message":
                        text = "".join(
                            getattr(c, "text", "") for c in (getattr(item, "content", None) or [])
                        ).strip()
                        if text:
                            items.append({"role": "user", "content": f"Use your tools, then call {FINISH}."})
                if finished is not None:
                    rec.save(cost)
                    if summarize:
                        handle.finish(summarize(finished))
                    return AgentResult(output=finished, steps=rec.steps, cost_usd=cost, turns=turn, stopped=stopped)
            raise AgentError(f"{agent} did not finish ({stopped or 'no answer'}).")
        except AgentError:
            rec.save(cost)
            raise
        except ai.AIError as exc:
            rec.save(cost)
            raise AgentError(str(exc)) from exc
        except Exception as exc:
            rec.save(cost)
            logger.exception("Agent %s failed", agent)
            raise AgentError(f"{agent} failed: {exc.__class__.__name__}") from exc


def _create(client, model, instructions, items, tools, tool_choice, effort):
    import openai

    from apps.outbound.services import ai

    try:
        return client.responses.create(
            model=model,
            instructions=instructions,
            input=items,
            tools=tools,
            tool_choice=tool_choice,
            parallel_tool_calls=True,
            reasoning={"effort": effort},
            max_output_tokens=ai._MIN_OUTPUT_TOKENS,
            include=["reasoning.encrypted_content"],
            store=False,
        )
    except openai.RateLimitError as exc:
        raise ai.AIError("AI service is busy, try again shortly.") from exc
    except openai.APIStatusError as exc:
        logger.warning("OpenAI API error %s: %s", exc.status_code, exc.message)
        raise ai.AIError("AI request failed.") from exc
    except openai.APIConnectionError as exc:
        raise ai.AIError("Could not reach the AI service.") from exc


def _call(item, by_name: dict, finish_tool: Tool, finish: type[BaseModel], rec: _Recorder):
    """Run one function call. Returns (output text, finished answer or None)."""
    name = getattr(item, "name", "")
    raw = getattr(item, "arguments", "") or "{}"
    if name == FINISH:
        try:
            answer = finish.model_validate_json(raw)
        except ValidationError as exc:
            return _short(f"Invalid {FINISH} arguments: {exc.errors()[:3]}. Fix them and call {FINISH} again."), None
        return "", answer
    tool = by_name.get(name)
    if tool is None:
        return f"Unknown tool {name!r}.", None
    try:
        args = tool.params.model_validate_json(raw)
    except ValidationError as exc:
        return _short(f"Invalid arguments: {exc.errors()[:3]}"), None
    rec.add(name, tool.describe(args) or name.replace("_", " ").capitalize())
    try:
        return _short(tool.run(args)), None
    except Exception as exc:  # a failed tool is information for the model, not a crash
        logger.info("Tool %s failed: %s", name, exc)
        return f"Tool failed: {str(exc)[:300] or exc.__class__.__name__}", None
