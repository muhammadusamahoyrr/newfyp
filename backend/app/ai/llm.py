"""LLM factory with an automatic provider fallback chain.

Order: Groq keys (groq, groq2, groq3, groq4; each module starts on its own,
see `_GROQ_PRIMARY`) → Cerebras (same gpt-oss-120b, own quota) → Gemini →
OpenRouter (paid, last) → friendly error.

A provider is "available" only if BOTH its client library is importable AND its
API key is configured. This means a missing package (e.g. langchain-google-genai
not installed) or an unset key transparently falls through to the next provider
instead of crashing the request.

Set LLM_PROVIDER to prefer Ollama, Gemini, OpenRouter, or Cerebras.
The remaining providers stay in their usual fallback order.

Set LLM_LOCAL_ONLY=true to drop the cloud chain altogether. Use this for
anything that must not spend money — bulk runs, warmup traffic, offline work.
The fallback is a liability there rather than a safety net: a local failure
would otherwise turn into a paid request nobody asked for, and a thousand of
them before anyone noticed. OLLAMA_MODEL selects the local model and must name
one that is actually pulled.
"""
import logging
import time
from dataclasses import dataclass
from typing import Any

from langchain_core.callbacks import BaseCallbackHandler
from langchain_groq import ChatGroq
from langchain_openai import ChatOpenAI

from app.ai import provider_health
from app.core.config import settings

logger = logging.getLogger(__name__)

_OPENROUTER_BASE = "https://openrouter.ai/api/v1"

# The cloud fallback chain, in priority order. groq2 sits directly behind groq:
# it is the same models on a separate daily token budget, so it absorbs a
# rate-limit overflow without changing which model answers. OpenRouter stays
# last — it is a different model family AND it is paid, so falling to it is a
# real degradation, not a lateral move.
# Gemini sits AFTER the four Groq keys (2026-10-13): a free-tier AI Studio key
# added as one more free fallback before the paid OpenRouter, not as a new
# primary that would silently change every module's model.
# Cerebras sits directly after the Groq keys (2026-10-14): it serves the same
# gpt-oss-120b on a separate free quota, so it absorbs Groq 429s -- and Groq's
# structured-output 400s (`tool_use_failed`, a malformed "functions.X" tool
# name) -- without changing which model answers. A lateral move, before the
# different-family fallbacks.
_FALLBACK_ORDER = ["groq", "groq2", "groq3", "groq4", "groq5", "cerebras", "gemini", "openrouter"]

# ── Per-module primary Groq key (2026-10-13) ────────────────────────────────
# Every chain still holds EVERY configured Groq key (and OpenRouter, the paid
# one, last), so no module is stuck when one key hits its per-minute or
# per-day limit. What differs per module is which key it STARTS on, so one
# busy module does not drain the quota the others start from:
#   chat / research -- the heaviest traffic -- starts on groq3, the
#   highest-capacity key (measured 2026-10-13: 250k tokens/min, 500k req/day
#   against 8k/min, 1k/day on the others); intake starts on groq; drafting on
#   groq2; the shared retrieval nodes (query rewrite, grader) and anything
#   unlabelled on groq4. Purposes are per NODE, so a node shared by chat and
#   intake (query expansion, the retrieval grader) has one group.
_GROQ_POOL = ["groq", "groq2", "groq3", "groq4", "groq5"]
_GROQ_PRIMARY = {
    # chat / research
    "answer_generation": "groq3", "direct_chat": "groq3", "gatekeeper": "groq3",
    "intent_classification": "groq3", "triage": "groq3", "fact_gap": "groq3",
    "grounding_judge": "groq3", "answer_reformat": "groq3", "tool_selection": "groq3",
    # intake
    "intake_extraction": "groq", "intake_grounding": "groq", "clarification": "groq",
    "dispute_classification": "groq",
    # drafting -- starts on groq5, a fresh account added 2026-10-14 so the
    # Legal Draft module is not sharing a key the evals had drained; groq2 and
    # the rest stay behind it in the chain.
    "document_drafting": "groq5", "petition_drafting": "groq5", "draft_stream": "groq5",
    "pleading_urdu": "groq5",
    # shared retrieval and the rest
    "query_expansion": "groq4", "retrieval_grader": "groq4", "model_compare": "groq4",
}

# Model per provider for the main (capable) and fast (cheap) tiers.
#
# The Groq entries were llama-3.3-70b-versatile / llama-3.1-8b-instant until
# 2026-09-01, when every Llama id on this account began returning 404
# "does not exist or you do not have access to it" (deepseek-r1-distill-llama-70b
# answers 400 "decommissioned", so this is a provider-side retirement, not a
# key-scope problem). Probed the account directly: of nine candidate ids only
# openai/gpt-oss-120b and openai/gpt-oss-20b answer, in 1.9 s and 1.3 s.
# NOTE: the retrieval and citation numbers in paper/ were measured against
# Llama-3.3-70B. They do not carry over to a different model family unmeasured.
_MODELS = {
    # gemini-2.x answers 404 "no longer available" for this account
    # (2026-10-13). Live probes: 3.5/3.6/3.7/3.8-flash were 503 or timed out
    # under load; 3.5-flash-lite answered in ~1.5 s. As a FALLBACK it is chosen
    # for reliability; GEMINI_MODEL_MAIN / _FAST override it (settings).
    "gemini":     {"main": settings.gemini_model_main,          "fast": settings.gemini_model_fast},
    "groq":       {"main": "openai/gpt-oss-120b",               "fast": "openai/gpt-oss-20b"},
    "groq2":      {"main": "openai/gpt-oss-120b",               "fast": "openai/gpt-oss-20b"},
    "groq3":      {"main": "openai/gpt-oss-120b",               "fast": "openai/gpt-oss-20b"},
    "groq4":      {"main": "openai/gpt-oss-120b",               "fast": "openai/gpt-oss-20b"},
    "groq5":      {"main": "openai/gpt-oss-120b",               "fast": "openai/gpt-oss-20b"},
    # Cerebras model ids per inference-docs.cerebras.ai (checked 2026-10-14):
    # `gpt-oss-120b` on the free tier (65k context). No gpt-oss-20b there.
    "cerebras":   {"main": settings.cerebras_model_main,        "fast": settings.cerebras_model_fast},
    "openrouter": {"main": "meta-llama/llama-3.3-70b-instruct", "fast": "meta-llama/llama-3.1-8b-instruct"},
}


def _ollama_models() -> dict:
    """Ollama model names, from settings rather than hardcoded.

    This used to be pinned to "llama3.1", which is not what is necessarily
    installed. A name that isn't pulled fails at request time, and when a cloud
    key is configured that failure is silent: the chain falls straight through
    to a paid provider and the run costs money it was meant not to.
    """
    main = (settings.ollama_model or "").strip() or "qwen2.5:7b"
    fast = (settings.ollama_fast_model or "").strip() or main
    return {"main": main, "fast": fast}


# Cap on generated tokens per call.
#
# Left unset, an OpenAI-compatible provider bills against the model's full
# context: OpenRouter refused every request with 402 "you requested up to 65536
# tokens, but can only afford 5308" on an account that had credit for hundreds
# of real answers. The ceiling is what is RESERVED, not what is spent, so an
# unset value prices a two-paragraph answer as if it were a novel.
#
# 2000 fits this app's longest real output. Answers are a structured
# Issue/Applicable Law/Analysis block over retrieved statute text, and the
# provenance preview cap is 500 characters; drafting runs long but streams
# through its own path. Raise deliberately if a real answer is ever truncated —
# not as a precaution.
MAX_OUTPUT_TOKENS = 2000


class _ProviderUnavailable(Exception):
    """A provider cannot be built (missing package or unconfigured key)."""


def _key_ok(value) -> bool:
    return bool(value and str(value).strip())


def _build_gemini(model: str):
    if not _key_ok(settings.gemini_api_key):
        raise _ProviderUnavailable("gemini: GEMINI_API_KEY is not configured")
    try:
        from langchain_google_genai import ChatGoogleGenerativeAI
    except ImportError as exc:  # package not installed in this env
        raise _ProviderUnavailable("gemini: langchain-google-genai is not installed") from exc
    return ChatGoogleGenerativeAI(
        model=model,
        google_api_key=settings.gemini_api_key,
        temperature=0.1,
        max_output_tokens=MAX_OUTPUT_TOKENS,
        # A fallback must fail FAST: the library's default of several retries
        # with backoff on a 503 ("high demand") held a call for minutes instead
        # of letting the chain move on. REST avoids a gRPC channel stall.
        max_retries=1,
        timeout=60,
        transport="rest",
    )


def _build_groq(model: str):
    if not _key_ok(settings.groq_api_key):
        raise _ProviderUnavailable("groq: GROQ_API_KEY is not configured")
    return ChatGroq(
        model=model,
        api_key=settings.groq_api_key,
        temperature=0.1,
        max_tokens=MAX_OUTPUT_TOKENS,
        # Fail fast, as the other providers do (2026-12-09): no timeout let a
        # stalled call hold an intake conversion for ever.
        request_timeout=60,
        max_retries=1,
    )


def _build_groq2(model: str):
    """Second Groq account — same models, separate daily token budget.

    Groq's free tier limits tokens per DAY per model (measured: gpt-oss-20b is
    200,000 TPD). The graph spends that budget on the FAST tier — query
    expansion, the retrieval grader and the hallucination judge all call
    get_fast_llm — so the fast tier exhausts while the main tier still has
    headroom. Observed at 199,699/200,000 used, which failed every request with
    a 429.

    That 429 is failover-eligible, so before this entry existed the chain fell
    straight through to OpenRouter, whose balance is empty, and the resulting
    402 killed the graph run mid-node. A second key gives the chain something
    that can actually absorb the overflow.
    """
    if not _key_ok(settings.groq_api_key_2):
        raise _ProviderUnavailable("groq2: GROQ_API_KEY_2 is not configured")
    return ChatGroq(
        model=model,
        api_key=settings.groq_api_key_2,
        temperature=0.1,
        max_tokens=MAX_OUTPUT_TOKENS,
        request_timeout=60,
        max_retries=1,
    )


def _groq_account(setting: str, name: str):
    """A builder for one more Groq account (same models, its own limits)."""
    def build(model: str):
        key = getattr(settings, setting, "")
        if not _key_ok(key):
            raise _ProviderUnavailable(f"{name}: {setting.upper()} is not configured")
        return ChatGroq(model=model, api_key=key, temperature=0.1, max_tokens=MAX_OUTPUT_TOKENS,
                        request_timeout=60, max_retries=1)
    return build


_build_groq3 = _groq_account("groq_api_key_3", "groq3")
_build_groq4 = _groq_account("groq_api_key_4", "groq4")
_build_groq5 = _groq_account("groq_api_key_5", "groq5")


_CEREBRAS_BASE = "https://api.cerebras.ai/v1"


def _build_cerebras(model: str):
    """Cerebras Inference through its OpenAI-compatible endpoint (official
    docs: base URL https://api.cerebras.ai/v1, key CEREBRAS_API_KEY)."""
    if not _key_ok(settings.cerebras_api_key):
        raise _ProviderUnavailable("cerebras: CEREBRAS_API_KEY is not configured")
    return ChatOpenAI(
        model=model,
        openai_api_key=settings.cerebras_api_key,
        openai_api_base=_CEREBRAS_BASE,
        temperature=0.1,
        max_tokens=MAX_OUTPUT_TOKENS,
        # A failover must fail fast rather than retry for minutes.
        max_retries=1,
        timeout=60,
    )


def _build_openrouter(model: str):
    if not _key_ok(settings.openrouter_api_key):
        raise _ProviderUnavailable("openrouter: OPENROUTER_API_KEY is not configured")
    return ChatOpenAI(
        model=model,
        openai_api_key=settings.openrouter_api_key,
        openai_api_base=_OPENROUTER_BASE,
        temperature=0.1,
        max_tokens=MAX_OUTPUT_TOKENS,
        max_retries=1,
        timeout=60,
    )


def _build_ollama(model: str):
    try:
        from langchain_ollama import ChatOllama
    except ImportError as exc:
        raise _ProviderUnavailable("ollama: langchain-ollama is not installed") from exc
    return ChatOllama(
        model=model,
        temperature=0.1,
        num_predict=MAX_OUTPUT_TOKENS,
        base_url=settings.ollama_base_url,
        # The local CPU model is slow, not unbounded (2026-12-09).
        client_kwargs={"timeout": 300},
    )


_BUILDERS = {
    "gemini": _build_gemini,
    "groq": _build_groq,
    "groq2": _build_groq2,
    "groq3": _build_groq3,
    "groq4": _build_groq4,
    "groq5": _build_groq5,
    "cerebras": _build_cerebras,
    "openrouter": _build_openrouter,
    "ollama": _build_ollama,
}


def _provider_order(purpose: str | None = None) -> list[str]:
    """Providers to try, in order.

    LLM_PROVIDER=ollama prepends local Ollama but still falls back to the cloud
    chain, which is the right default for a deployment that wants local when it
    can and service when it can't.

    LLM_LOCAL_ONLY=true removes the cloud entirely. That is not the same
    setting: "prefer local" and "never spend money" differ precisely when
    Ollama fails, and that is the moment the distinction matters. Under
    local-only an Ollama failure surfaces as an error, rather than becoming a
    silent paid request against a balance the operator meant not to touch.
    """
    if settings.llm_local_only:
        return ["ollama"]
    order = list(_FALLBACK_ORDER)
    primary = _GROQ_PRIMARY.get(purpose or "", "groq4" if purpose else None)
    if primary:
        # The module's own key first, then every other Groq key in the usual
        # order; non-Groq providers keep their places (OpenRouter stays last).
        groq = [primary, *[p for p in _GROQ_POOL if p != primary]]
        it = iter(groq)
        order = [next(it) if p in _GROQ_POOL else p for p in order]
    preferred = (settings.llm_provider or "").strip().lower()
    if preferred == "ollama":
        order.insert(0, preferred)
    elif preferred in ("gemini", "openrouter", "cerebras"):
        order.remove(preferred)
        order.insert(0, preferred)
    return order


# ── Runtime failover taxonomy (confirmed via exception-propagation spike) ──────
# LangChain re-raises the raw provider-SDK exceptions (verified: openai.* / groq.*
# propagate unwrapped through .invoke()/.astream()). Fail over ONLY on transient
# provider faults; deterministic errors (bad-request / auth / not-found /
# content-policy) must surface on the primary, not burn every provider.
#   - APITimeoutError ⊂ APIConnectionError  → connection covers timeouts
#   - all 5xx are mapped to InternalServerError by these SDKs
#   - RateLimitError (429) is included by design: hop to a provider with capacity
#   - BadRequestError (400) is included for ONE reason, see below.
#
# AMENDMENT — why 400 is now a failover case, against the rule above.
# The fast tier is an 8B model (groq llama-3.1-8b-instant, openrouter
# llama-3.1-8b-instruct). Asked for a wide structured schema it emits a MALFORMED
# tool call, and the provider answers 400 `tool_use_failed`. That is not a bad
# request — the request is fine; the model was not strong enough to satisfy it,
# and a stronger provider in the chain answers it correctly. Left unhandled it
# propagated out of the node and killed the whole graph run, which is the worst
# possible outcome for what is really "this model is too small".
# The cost of including it: a genuinely malformed request (e.g. context length
# exceeded) now tries the other providers before surfacing. That is a slower
# failure, not a wrong answer.
def _failover_exceptions() -> tuple:
    excs: list = []
    try:
        import openai
        # LengthFinishReasonError (2026-12-02): structured output that ran into
        # the token cap. Same cause as the 400 above -- the 8B model ran away on
        # a Roman Urdu question and the turn died as "temporarily unavailable"
        # although three other providers were configured. A content-filter stop
        # is NOT included: that must surface, not be shopped around.
        #
        # APIStatusError (2026-12-03): every HTTP error status. OpenRouter's 402
        # "would exceed your available credits" has no class of its own, so it
        # was not in this list and a lawyer's research turn ended in a 500 while
        # five Groq keys, Cerebras and Gemini were configured. A LangChain
        # fallback matches by class (an `except` clause), not by status code,
        # so 402 cannot be picked out alone; the base class also covers 401/403
        # (a dead or unauthorised key). For this app that is the right
        # direction too: the next provider has its own key. Cost: a genuinely
        # invalid request tries the other providers before surfacing.
        excs += [openai.APIConnectionError, openai.InternalServerError,
                 openai.RateLimitError, openai.BadRequestError,
                 openai.LengthFinishReasonError, openai.APIStatusError]
    except Exception:
        pass
    try:
        import groq
        excs += [groq.APIConnectionError, groq.InternalServerError,
                 groq.RateLimitError, groq.BadRequestError, groq.APIStatusError]
    except Exception:
        pass
    try:
        # REST transport (Gemini): a stalled or refused HTTP call must fail
        # over, not end the chain (observed: a 60 s ReadTimeout on an
        # overloaded Gemini model).
        import requests
        excs += [requests.exceptions.Timeout, requests.exceptions.ConnectionError]
    except Exception:
        pass
    try:
        # Gemini SDK is optional/absent in this env — best-effort, NOT spike-verified.
        from google.api_core import exceptions as _gexc
        excs += [_gexc.ServiceUnavailable, _gexc.DeadlineExceeded,
                 _gexc.InternalServerError, _gexc.ResourceExhausted]
    except Exception:
        pass
    return tuple(excs)


_FAILOVER_EXCEPTIONS = _failover_exceptions()


@dataclass
class _Candidate:
    """One eligible provider for a tier, keeping the RAW model beside the name.

    Exists so nothing has to reach into a RunnableBinding to recover the model.
    An earlier version used getattr(tracked, "bound", tracked), which depended on
    a private LangChain attribute: if it were ever renamed, structured-output
    calls would have lost their health callback SILENTLY — no error, just
    attribution and cooldowns quietly not happening.
    """
    provider: str
    model: str
    raw: Any


# Built chat models, reused (2026-10-12). Building a Groq client costs ~1.5 s
# (measured), and the chain was rebuilt on EVERY call: ~3 s per call with two
# Groq keys, ~20 s of one intake conversion. Eligibility (cooldowns) is still
# decided per call below; only construction is cached. Keyed by the builder
# too, so a test that swaps `_BUILDERS` never receives a stale model.
_MODEL_CACHE: dict[tuple, Any] = {}


def _built_model(provider: str, model: str):
    builder = _BUILDERS[provider]
    key = (provider, model, builder)
    if key not in _MODEL_CACHE:
        _MODEL_CACHE[key] = builder(model)
    return _MODEL_CACHE[key]


def _candidates(tier: str, purpose: str | None = None) -> list[_Candidate]:
    """Eligible providers for `tier`, in chain order, with raw models attached."""
    built: list[_Candidate] = []
    errors: list[str] = []
    for provider in _provider_order(purpose):
        if provider not in _BUILDERS:
            # Named in the chain but not registered (a stripped-down test
            # registry, or a removed account): unavailable, never a crash.
            errors.append(f"{provider}: not registered")
            continue
        model = (_ollama_models() if provider == "ollama" else _MODELS[provider])[tier]

        # A configured key is NOT proof a provider is usable, and eligibility is
        # asked per MODEL: Groq meters tokens per day per model, so an exhausted
        # fast model must not disable the healthy main model on the same key.
        if not provider_health.is_eligible(provider, model):
            remaining = provider_health.cooldown_remaining(provider, model)
            reason = provider_health.cooldown_reason(provider, model)
            errors.append(f"{provider}/{model}: in cooldown for {remaining:.0f}s ({reason})")
            logger.info("LLM skipped — %s/%s in cooldown %.0fs (%s)",
                        provider, model, remaining, reason)
            continue
        try:
            built.append(_Candidate(provider, model, _built_model(provider, model)))
            logger.info("LLM provider available: %s (%s, %s)", provider, tier, model)
        except _ProviderUnavailable as exc:
            errors.append(str(exc))
            logger.warning("LLM provider skipped — %s", exc)
    if not built:
        _raise_unavailable(errors)
    return built


def _raise_unavailable(errors: list[str]) -> None:
    detail = "; ".join(errors) or "no providers configured"
    fix = (
        "Local-only mode is on, so the cloud chain is disabled. Install "
        "langchain-ollama, start the Ollama server, and pull the model named "
        f"by OLLAMA_MODEL ({_ollama_models()['main']})."
        if settings.llm_local_only else
        "Configure at least one of GROQ_API_KEY, CEREBRAS_API_KEY, "
        "GEMINI_API_KEY, or OPENROUTER_API_KEY."
    )
    raise RuntimeError(f"No language model is available right now. {fix} ({detail})")


def available_models(tier: str, purpose: str = provider_health.PURPOSE_UNKNOWN
                     ) -> list[tuple[str, str, Any]]:
    """[(provider, model_name, tracked_llm), ...] for `tier`, in priority order.

    The failover chain hides which provider served a request; the side-by-side
    comparison endpoint needs to know, so it uses this.
    """
    return [
        (c.provider, c.model,
         _health_tracked(c.raw, c.provider, c.model, tier, purpose, is_fallback=i > 0))
        for i, c in enumerate(_candidates(tier, purpose))
    ]


class _HealthCallback(BaseCallbackHandler):
    """Records outcome, latency and purpose for ONE provider's calls.

    Bound per-provider via .with_config, so attribution is exact even inside a
    fallback chain — with_fallbacks swallows the exception before the caller
    sees it, which is why the failing provider could not previously be
    identified, and therefore could not be put into cooldown.

    Reads nothing from prompts, completions, or provider error bodies.
    """

    def __init__(self, provider: str, model: str, tier: str,
                 purpose: str, is_fallback: bool) -> None:
        self.provider, self.model, self.tier = provider, model, tier
        self.purpose, self.is_fallback = purpose, is_fallback
        self._t0: dict = {}

    def on_llm_start(self, serialized, prompts, *, run_id=None, **kw):  # noqa: D102
        self._t0[run_id] = time.perf_counter()

    on_chat_model_start = on_llm_start

    def _elapsed_ms(self, run_id) -> float:
        t0 = self._t0.pop(run_id, None)
        return (time.perf_counter() - t0) * 1000.0 if t0 else 0.0

    def _call_id(self, run_id) -> str:
        return str(run_id)[:12] if run_id else ""

    def on_llm_end(self, response, *, run_id=None, **kw):  # noqa: D102
        provider_health.record_success(
            self.provider, self.model, self.tier, self._elapsed_ms(run_id),
            purpose=self.purpose, is_fallback=self.is_fallback,
            call_id=self._call_id(run_id))

    def on_llm_error(self, error, *, run_id=None, **kw):  # noqa: D102
        provider_health.record_failure(
            self.provider, self.model, self.tier, error, self._elapsed_ms(run_id),
            purpose=self.purpose, is_fallback=self.is_fallback,
            call_id=self._call_id(run_id))


def _health_tracked(runnable, provider: str, model: str, tier: str,
                    purpose: str, is_fallback: bool = False):
    """Attach the per-provider health callback without changing the type."""
    return runnable.with_config(
        callbacks=[_HealthCallback(provider, model, tier, purpose, is_fallback)])


def _build_available(tier: str, purpose: str = provider_health.PURPOSE_UNKNOWN) -> list:
    """Tracked runnables for `tier`, in priority order."""
    return [llm for _, _, llm in available_models(tier, purpose)]


def _structured_parse_exceptions() -> tuple:
    """Structured output that came back with HTTP 200 but could not be parsed
    (2026-12-12). Groq's gpt-oss sometimes names its tool "functions.GroundingOutput";
    LangChain's tools parser looks the name up and raises KeyError, which was not
    a failover case -- a lawyer research turn died in the grounding judge while
    Cerebras and Gemini were configured. Same cause as the 400 `tool_use_failed`
    amendment: the request is fine, this provider's reply was malformed. Applied
    to STRUCTURED chains only; plain text chains are unchanged."""
    excs: list = [KeyError]
    try:
        from langchain_core.exceptions import OutputParserException
        excs.append(OutputParserException)
    except Exception:
        pass
    try:
        from pydantic import ValidationError
        excs.append(ValidationError)
    except Exception:
        pass
    return tuple(excs)


_STRUCTURED_FAILOVER_EXCEPTIONS = _FAILOVER_EXCEPTIONS + _structured_parse_exceptions()


def _with_failover(runnables: list, exceptions: tuple = _FAILOVER_EXCEPTIONS):
    """Chain [primary, *fallbacks] so a TRANSIENT primary failure fails over.
    A single provider needs no wrapping."""
    primary, fallbacks = runnables[0], runnables[1:]
    if not fallbacks:
        return primary
    return primary.with_fallbacks(fallbacks, exceptions_to_handle=exceptions)


def get_llm(purpose: str = provider_health.PURPOSE_UNKNOWN):
    """Main capable LLM (generation/drafting) with runtime provider failover.

    `purpose` is REQUIRED for correct provenance and must never be inferred from
    tier or call order: the last successful call in a turn is almost always the
    fast grounding judge, not the model that wrote the answer.
    """
    return _with_failover(_build_available("main", purpose))


def get_fast_llm(purpose: str = provider_health.PURPOSE_UNKNOWN):
    """Fast/cheap LLM (classify/grade/judge) with runtime provider failover."""
    return _with_failover(_build_available("fast", purpose))


def _structured_kwargs(provider: str) -> dict:
    """Cerebras: tool calling, the same mechanism ChatGroq uses. Its gpt-oss-120b
    rejects a request carrying BOTH `tools` and `response_format` (Cerebras
    docs), so one mechanism per request, chosen explicitly rather than left to
    the client library's default."""
    return {"method": "function_calling"} if provider == "cerebras" else {}


def get_structured_llm(schema, fast: bool = False,
                       purpose: str = provider_health.PURPOSE_UNKNOWN):
    """LLM constrained to `schema` via .with_structured_output, WITH provider failover.

    Structured output is applied per-provider BEFORE wrapping in fallbacks
    (with_structured_output is a ChatModel method, absent on the fallback runnable),
    so each provider returns a correctly-typed `schema` object and failover happens
    at the structured level. Use instead of `get_llm().with_structured_output(...)`.
    """
    tier = "fast" if fast else "main"
    # Schema first, health callback second: with_structured_output is a ChatModel
    # method and is absent on the config-bound runnable, so tracking has to wrap
    # the structured runnable rather than the other way round. _candidates keeps
    # the RAW model, so nothing has to unwrap a RunnableBinding to get here.
    structured = [
        _health_tracked(c.raw.with_structured_output(schema, **_structured_kwargs(c.provider)),
                        c.provider, c.model, tier, purpose, is_fallback=i > 0)
        for i, c in enumerate(_candidates(tier, purpose))
    ]
    return _with_failover(structured, _STRUCTURED_FAILOVER_EXCEPTIONS)
