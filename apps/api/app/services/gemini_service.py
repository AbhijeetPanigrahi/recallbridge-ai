"""
Gemini service – summarization and embedding via google.genai SDK.

Never log transcripts, audio, or API keys.
"""

from __future__ import annotations

import json
import logging
from typing import Any

logger = logging.getLogger(__name__)


async def summarize_session(
    transcript_text: str,
    participant_names: list[str],
    settings: Any,
) -> dict:
    """Call Gemini text model to extract summary + candidate memories.

    Returns ``{"summary": str, "candidate_memories": [...]}``.
    Raises ``RuntimeError`` when the API key is missing or the model
    returns unparseable output.
    """
    if not settings.gemini_api_key:
        raise RuntimeError(
            "GEMINI_API_KEY is not configured. Cannot summarize session."
        )

    from google import genai
    from ..prompts import (
        SUMMARIZATION_SYSTEM_PROMPT,
        SUMMARIZATION_USER_PROMPT_TEMPLATE,
    )

    client = genai.Client(api_key=settings.gemini_api_key)

    user_prompt = SUMMARIZATION_USER_PROMPT_TEMPLATE.format(
        participant_names=", ".join(participant_names) or "Unknown",
        transcript_text=transcript_text,
    )

    response = await client.aio.models.generate_content(
        model=settings.gemini_text_model,
        contents=[
            {"role": "user", "parts": [{"text": user_prompt}]},
        ],
        config={
            "system_instruction": SUMMARIZATION_SYSTEM_PROMPT,
            "temperature": 0.2,
            "response_mime_type": "application/json",
        },
    )

    raw = response.text.strip()
    # Strip markdown code fences if present
    if raw.startswith("```"):
        raw = raw.split("\n", 1)[-1]
        if raw.endswith("```"):
            raw = raw[: -3].rstrip()

    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError as exc:
        logger.error("Gemini returned non-JSON output for summarization.")
        raise RuntimeError(
            "Gemini returned invalid JSON. Please retry."
        ) from exc

    # Normalise shape
    if "summary" not in parsed:
        parsed["summary"] = ""
    if "candidate_memories" not in parsed:
        parsed["candidate_memories"] = []

    return parsed


async def generate_embedding(text: str, settings: Any) -> list[float]:
    """Generate an embedding vector for *text* using the Gemini embedding model.

    Raises ``RuntimeError`` when the API key is missing.
    """
    if not settings.gemini_api_key:
        raise RuntimeError(
            "GEMINI_API_KEY is not configured. Cannot generate embedding."
        )

    from google import genai

    client = genai.Client(api_key=settings.gemini_api_key)

    config = {}
    if getattr(settings, "embedding_dimensions", None):
        config["output_dimensionality"] = settings.embedding_dimensions

    response = await client.aio.models.embed_content(
        model=settings.gemini_embedding_model,
        contents=text,
        config=config if config else None,
    )

    return list(response.embeddings[0].values)
