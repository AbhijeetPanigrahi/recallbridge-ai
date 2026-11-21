"""
Diarization service for RecallBridge AI.

Performs post-session conversational speaker diarization on transcript segments.
Preserves exact timestamps, assigns consistent speaker IDs (e.g. Speaker 1, Speaker 2),
and provides deterministic fallback when the LLM provider is unavailable.

Never logs transcripts or sensitive audio data.
"""

from __future__ import annotations

import json
import logging
from typing import Any

logger = logging.getLogger(__name__)

DIARIZATION_SYSTEM_PROMPT = """\
You are an expert conversational speaker diarization engine.
Your task is to analyze an ordered sequence of transcript utterances from a multi-person conversation and determine which speaker produced each utterance.

Rules:
1. Assign a generic speaker identifier to each utterance index: "Speaker 1", "Speaker 2", "Speaker 3", etc.
2. Maintain speaker consistency throughout the entire dialogue based on:
   - Conversational turn-taking (e.g., questions and responses, greetings, topic exchanges).
   - Conversational markers (e.g., "I", "you", "as you mentioned", "thanks").
   - Discourse flow and perspective consistency.
3. NEVER guess or invent personal names (e.g., do NOT output "Rahul" or "Priya"). Only use "Speaker 1", "Speaker 2", etc.
4. If an utterance is single-speaker, all segments should belong to "Speaker 1".
5. For each utterance, return its 0-based index and the assigned "speaker_id".

Return your answer as valid JSON matching this exact structure:
{
  "speakers": ["Speaker 1", "Speaker 2"],
  "assignments": [
    {"index": 0, "speaker_id": "Speaker 1"},
    {"index": 1, "speaker_id": "Speaker 2"}
  ]
}
"""

DIARIZATION_USER_PROMPT_TEMPLATE = """\
Analyze this sequence of conversation segments and assign speaker IDs:

{formatted_segments}

Return the JSON assignments:
"""


def fallback_turn_diarizer(segments: list[dict[str, Any]]) -> dict[str, Any]:
    """Deterministic conversational turn segmentation fallback.
    
    Uses pause intervals, question-response transitions, and conversational markers
    to separate speakers into Speaker 1, Speaker 2, etc.
    """
    if not segments:
        return {"segments": [], "speakers": ["Speaker 1"], "method": "fallback_empty"}

    if len(segments) == 1:
        seg = dict(segments[0])
        seg["speaker_id"] = "Speaker 1"
        seg["speaker_label"] = "Speaker 1"
        return {"segments": [seg], "speakers": ["Speaker 1"], "method": "fallback_single"}

    current_speaker = 1
    speakers_set = {"Speaker 1"}
    diarized: list[dict[str, Any]] = []

    for i, seg in enumerate(segments):
        copied = dict(seg)
        copied["index"] = i

        if i > 0:
            prev_seg = segments[i - 1]
            prev_text = prev_seg.get("text", "").strip()
            curr_text = seg.get("text", "").strip()

            # Time gap between previous end and current start
            prev_end = prev_seg.get("end_ms", 0)
            curr_start = seg.get("start_ms", 0)
            gap_ms = curr_start - prev_end if curr_start >= prev_end else 0

            # Turn-shift signals:
            # 1. Significant pause (> 1500 ms)
            # 2. Previous segment ended with question mark '?'
            # 3. Conversational response markers at start of utterance
            is_turn_boundary = (
                gap_ms >= 1500
                or prev_text.endswith("?")
                or curr_text.lower().startswith(("yes", "no", "yeah", "sure", "well,", "oh,", "actually,"))
            )

            if is_turn_boundary:
                current_speaker = 2 if current_speaker == 1 else 1

        speaker_id = f"Speaker {current_speaker}"
        speakers_set.add(speaker_id)
        copied["speaker_id"] = speaker_id
        copied["speaker_label"] = copied.get("speaker_label") or speaker_id
        diarized.append(copied)

    sorted_speakers = sorted(list(speakers_set))
    return {
        "segments": diarized,
        "speakers": sorted_speakers,
        "method": "fallback_turn_gap",
    }


async def diarize_transcript(
    segments: list[dict[str, Any]],
    settings: Any,
) -> dict[str, Any]:
    """Perform post-session speaker diarization on transcript segments.
    
    Preserves all timestamps and text, adding `speaker_id` to each segment.
    Uses Gemini when configured, otherwise cleanly falls back to rule-based segmentation.
    """
    if not segments:
        return {"segments": [], "speakers": ["Speaker 1"], "method": "empty"}

    if len(segments) == 1:
        seg = dict(segments[0])
        seg["speaker_id"] = "Speaker 1"
        seg["speaker_label"] = seg.get("speaker_label") or "Speaker 1"
        return {"segments": [seg], "speakers": ["Speaker 1"], "method": "single_segment"}

    if not getattr(settings, "gemini_api_key", None):
        logger.info("GEMINI_API_KEY not configured; using deterministic turn diarization fallback.")
        return fallback_turn_diarizer(segments)

    try:
        from google import genai

        client = genai.Client(api_key=settings.gemini_api_key)

        formatted_lines = []
        for i, s in enumerate(segments):
            start = s.get("start_ms", 0)
            end = s.get("end_ms", 0)
            text = s.get("text", "")
            formatted_lines.append(f"[{i}] ({start}ms - {end}ms): {text}")

        user_prompt = DIARIZATION_USER_PROMPT_TEMPLATE.format(
            formatted_segments="\n".join(formatted_lines)
        )

        response = await client.aio.models.generate_content(
            model=settings.gemini_text_model,
            contents=[
                {"role": "user", "parts": [{"text": user_prompt}]},
            ],
            config={
                "system_instruction": DIARIZATION_SYSTEM_PROMPT,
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
        assignments = {item["index"]: item["speaker_id"] for item in data.get("assignments", []) if "index" in item and "speaker_id" in item}

        diarized_segments = []
        speakers_set = set(data.get("speakers", []))

        for i, seg in enumerate(segments):
            c = dict(seg)
            c["index"] = i
            spk = assignments.get(i, "Speaker 1")
            c["speaker_id"] = spk
            c["speaker_label"] = c.get("speaker_label") or spk
            speakers_set.add(spk)
            diarized_segments.append(c)

        sorted_speakers = sorted(list(speakers_set)) or ["Speaker 1"]
        return {
            "segments": diarized_segments,
            "speakers": sorted_speakers,
            "method": "gemini_conversational_diarization",
        }

    except Exception as exc:
        logger.warning("Gemini diarization failed (%s), falling back to rule-based diarization.", type(exc).__name__)
        return fallback_turn_diarizer(segments)
