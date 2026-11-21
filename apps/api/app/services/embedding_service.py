"""
Embedding service – wraps Gemini embeddings for memory facts.

Never log claim text or embedding vectors at INFO level.
"""

from __future__ import annotations

import logging
from typing import Any

logger = logging.getLogger(__name__)


async def embed_memory(memory_doc: dict, settings: Any) -> list[float] | None:
    """Generate an embedding for *memory_doc*'s claim text.

    Returns ``None`` when the Gemini key is missing (graceful degradation).
    """
    if not settings.gemini_api_key:
        logger.debug("Skipping embedding – GEMINI_API_KEY not configured.")
        return None

    from .gemini_service import generate_embedding

    claim = memory_doc.get("claim", "")
    if not claim:
        return None

    try:
        return await generate_embedding(claim, settings)
    except Exception:
        logger.exception("Embedding generation failed for memory %s", memory_doc.get("id"))
        return None


async def update_memory_embedding(
    memory_id: str,
    store: Any,
    settings: Any,
) -> None:
    """Re-generate the embedding for an existing memory and persist it."""
    rows = await store.all_docs("memories")
    memory = next((m for m in rows if m.get("id") == memory_id), None)
    if not memory:
        return

    vector = await embed_memory(memory, settings)
    if vector is not None:
        memory["embedding"] = vector
        memory["updated_at"] = store.utc_now()
        await store.save_doc("memories", memory)
