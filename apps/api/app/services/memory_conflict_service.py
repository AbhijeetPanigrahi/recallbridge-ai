"""
Memory conflict and supersession detection service for RecallBridge AI.

Identifies potential contradictions, supersessions, temporary events,
and complementary facts between newly proposed memories and existing approved memories.

Never silently overwrites or deletes existing memories.
"""

from __future__ import annotations

import asyncio
import json
import logging
from typing import Any

from .conflict_prompts import (
    CONFLICT_CLASSIFICATION_SYSTEM_PROMPT,
    CONFLICT_CLASSIFICATION_USER_TEMPLATE,
)

logger = logging.getLogger(__name__)

STOPWORDS = {
    "a", "an", "the", "and", "or", "but", "in", "on", "at", "to", "for",
    "of", "with", "by", "is", "are", "was", "were", "be", "been", "has",
    "have", "had", "he", "she", "it", "they", "this", "that", "his", "her"
}


def _extract_keywords(text: str) -> set[str]:
    words = text.casefold().replace(".", " ").replace(",", " ").replace("-", " ").split()
    return {w for w in words if len(w) > 2 and w not in STOPWORDS}


def is_candidate_pair(proposed: dict[str, Any], existing: dict[str, Any]) -> bool:
    """Pre-filter whether an existing memory might conflict with the proposed memory."""
    # Same category is a strong signal
    prop_cat = (proposed.get("category") or "").strip().lower()
    exist_cat = (existing.get("category") or "").strip().lower()
    if prop_cat and exist_cat and prop_cat == exist_cat:
        return True

    # Shared keywords
    prop_words = _extract_keywords(proposed.get("claim") or "")
    exist_words = _extract_keywords(existing.get("claim") or "")
    if prop_words & exist_words:
        return True

    return False


async def classify_memory_pair(
    proposed_claim: str,
    proposed_category: str,
    existing_claim: str,
    existing_category: str,
    existing_date: str,
    person_name: str,
    settings: Any,
) -> dict[str, Any]:
    """Call Gemini to classify the relationship between proposed and existing memory.
    
    Returns:
        dict: {"relationship": str, "confidence": float, "explanation": str}
    """
    if not settings or not getattr(settings, "gemini_api_key", None):
        logger.warning("Gemini API key missing, using fallback heuristic classifier.")
        return fallback_heuristic_classifier(proposed_claim, existing_claim)

    try:
        from google import genai

        client = genai.Client(api_key=settings.gemini_api_key)
        user_prompt = CONFLICT_CLASSIFICATION_USER_TEMPLATE.format(
            person_name=person_name or "Person",
            existing_claim=existing_claim,
            existing_category=existing_category or "general",
            existing_date=existing_date or "Unknown",
            proposed_claim=proposed_claim,
            proposed_category=proposed_category or "general",
        )

        response = await client.aio.models.generate_content(
            model=settings.gemini_text_model,
            contents=[{"role": "user", "parts": [{"text": user_prompt}]}],
            config={
                "system_instruction": CONFLICT_CLASSIFICATION_SYSTEM_PROMPT,
                "temperature": 0.1,
                "response_mime_type": "application/json",
            },
        )

        raw = response.text.strip()
        if raw.startswith("```"):
            raw = raw.split("\n", 1)[-1]
            if raw.endswith("```"):
                raw = raw[:-3].rstrip()

        data = json.loads(raw)
        rel = data.get("relationship", "uncertain").lower()
        if rel not in {"contradiction", "supersedes", "temporary_event", "complementary", "uncertain"}:
            rel = "uncertain"

        return {
            "relationship": rel,
            "confidence": float(data.get("confidence", 0.7)),
            "explanation": data.get("explanation", ""),
        }
    except Exception as exc:
        logger.error("Error in Gemini conflict classification: %s", type(exc).__name__)
        return fallback_heuristic_classifier(proposed_claim, existing_claim)


def fallback_heuristic_classifier(proposed_claim: str, existing_claim: str) -> dict[str, Any]:
    """Rule-based fallback when LLM is unavailable."""
    p_lower = proposed_claim.casefold()
    e_lower = existing_claim.casefold()

    # Temporal / supersede cues
    supersede_cues = [
        "moved to", "relocated to", "now works at", "joined", "left",
        "switched to", "new job", "promoted to", "no longer", "stopped",
        "quit", "changed to", "updated to",
    ]
    if any(cue in p_lower for cue in supersede_cues):
        return {
            "relationship": "supersedes",
            "confidence": 0.85,
            "explanation": "New statement indicates an update or change of status.",
        }

    # Temporary event cues
    temp_cues = ["visiting", "this weekend", "vacation", "trip to", "temporarily", "for a few days", "staying at"]
    if any(cue in p_lower for cue in temp_cues):
        return {
            "relationship": "temporary_event",
            "confidence": 0.85,
            "explanation": "New statement describes a transient trip or temporary action.",
        }

    # Direct negation or contradiction cues (covering opposites)
    opposite_pairs = [
        ("does not", "does"),
        ("doesn't", "does"),
        ("don't", "do"),
        ("hates", "likes"),
        ("hates", "loves"),
        ("dislikes", "likes"),
        ("dislikes", "loves"),
        ("allergic to", "eats"),
        ("allergic to", "loves"),
        ("vegetarian", "eats meat"),
        ("vegan", "eats meat"),
        ("lives in", "lives in"),
        ("works at", "works at"),
    ]
    for a, b in opposite_pairs:
        if ((a in p_lower and b in e_lower) or (b in p_lower and a in e_lower)) and p_lower != e_lower:
            return {
                "relationship": "contradiction",
                "confidence": 0.82,
                "explanation": "Statements make mutually exclusive claims for the same attribute.",
            }

    # If identical or near identical
    if p_lower == e_lower:
        return {
            "relationship": "complementary",
            "confidence": 0.95,
            "explanation": "Statements contain identical information.",
        }

    return {
        "relationship": "uncertain",
        "confidence": 0.5,
        "explanation": "Automated conflict analysis could not determine relationship conclusively. Manual review recommended.",
    }


async def check_memory_conflicts(
    proposed_memory: dict[str, Any],
    person_id: str | None = None,
    existing_memories: list[dict[str, Any]] | None = None,
    person_name: str = "",
    settings: Any = None,
) -> dict[str, Any]:
    """Check whether a proposed memory conflicts with any existing approved memories for the person.
    
    Returns:
        dict: {
            "has_conflicts": bool,
            "conflict_type": str | None,
            "conflicts": [
                {
                    "existing_memory_id": str,
                    "existing_claim": str,
                    "existing_category": str,
                    "existing_date": str,
                    "relationship": str,
                    "confidence": float,
                    "explanation": str
                }
            ]
        }
    """
    target_person_id = person_id or proposed_memory.get("person_id")
    if not target_person_id:
        # Memories without an assigned person cannot conflict with person-specific profiles
        return {
            "has_conflicts": False,
            "conflict_type": None,
            "conflicts": [],
        }

    if not existing_memories:
        return {
            "has_conflicts": False,
            "conflict_type": None,
            "conflicts": [],
        }

    # Candidates: same person, approved, non-deleted, non-superseded, and not the same memory
    active_candidates = [
        m for m in existing_memories
        if m.get("person_id") == target_person_id
        and m.get("status") == "approved"
        and not m.get("deleted_at")
        and not m.get("superseded_by_memory_id")
        and m.get("id") != proposed_memory.get("id")
    ]

    if not active_candidates:
        return {
            "has_conflicts": False,
            "conflict_type": None,
            "conflicts": [],
        }

    # Narrow down to plausible candidates using category and keyword heuristics, or check all if < 10
    filtered_candidates = []
    if len(active_candidates) <= 10:
        filtered_candidates = active_candidates
    else:
        filtered_candidates = [m for m in active_candidates if is_candidate_pair(proposed_memory, m)]
        if not filtered_candidates:
            # Fallback to recent 5 candidates to be safe
            filtered_candidates = active_candidates[:5]

    conflicts = []
    conflict_types = set()

    proposed_claim = proposed_memory.get("claim", "")
    proposed_category = proposed_memory.get("category", "")

    results = await asyncio.gather(
        *[
            classify_memory_pair(
                proposed_claim=proposed_claim,
                proposed_category=proposed_category,
                existing_claim=existing.get("claim", ""),
                existing_category=existing.get("category", ""),
                existing_date=existing.get("created_at", ""),
                person_name=person_name,
                settings=settings,
            )
            for existing in filtered_candidates
        ]
    )

    for existing, result in zip(filtered_candidates, results):
        rel = result.get("relationship")
        # contradiction, supersedes, and uncertain trigger conflict workflow
        if rel in {"contradiction", "supersedes", "uncertain"}:
            conflicts.append({
                "existing_memory_id": existing.get("id"),
                "existing_claim": existing.get("claim"),
                "existing_category": existing.get("category"),
                "existing_date": existing.get("created_at"),
                "relationship": rel,
                "confidence": result.get("confidence", 0.5),
                "explanation": result.get("explanation", ""),
            })
            conflict_types.add(rel)

    priority = {"contradiction": 0, "supersedes": 1, "uncertain": 2}
    conflicts.sort(key=lambda c: (priority.get(c["relationship"], 3), -float(c.get("confidence", 0))))

    has_conflicts = len(conflicts) > 0
    # Determine dominant conflict type: contradiction > supersedes > uncertain
    dominant_type = None
    if "contradiction" in conflict_types:
        dominant_type = "contradiction"
    elif "supersedes" in conflict_types:
        dominant_type = "supersedes"
    elif "uncertain" in conflict_types:
        dominant_type = "uncertain"

    return {
        "has_conflicts": has_conflicts,
        "conflict_type": dominant_type,
        "conflicts": conflicts,
    }
