from contextlib import asynccontextmanager
# RecallBridge AI API Main Router
import asyncio
import base64
import json
import logging
import re
from uuid import uuid4

from fastapi import FastAPI, HTTPException, Request, WebSocket, Depends, Header
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from .config import get_settings
from . import store
from .auth import (
    create_access_token,
    verify_google_id_token,
    get_or_create_user,
    get_current_user,
    require_role
)
from .services.memory_conflict_service import check_memory_conflicts
from .services.gemini_service import generate_embedding

logger = logging.getLogger(__name__)
settings = get_settings()


@asynccontextmanager
async def lifespan(_: FastAPI):
    await store.connect()
    yield
    await store.close()


app = FastAPI(title="RecallBridge AI API", version="0.1.0", lifespan=lifespan)

cors_origins = [o.strip() for o in settings.web_origin.split(",") if o.strip()]
for default_origin in ["http://localhost:3000", "http://127.0.0.1:3000"]:
    if default_origin not in cors_origins:
        cors_origins.append(default_origin)

app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_origin_regex=r"^https://.*\.vercel\.app$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------------------------------------------------------------------------
# Pydantic schemas
# ---------------------------------------------------------------------------

class PersonInput(BaseModel):
    display_name: str = Field(min_length=1, max_length=80)
    relationship: str = Field(default="", max_length=80)
    preferred_language: str = "auto"
    notes: str = Field(default="", max_length=1000)
    consent_granted: bool


class PersonUpdateInput(BaseModel):
    display_name: str | None = Field(default=None, min_length=1, max_length=80)
    relationship: str | None = Field(default=None, max_length=80)
    preferred_language: str | None = None
    notes: str | None = Field(default=None, max_length=1000)


class FaceTemplateInput(BaseModel):
    model_id: str = Field(min_length=1, max_length=120)
    model_version: str = Field(min_length=1, max_length=40)
    descriptors: list[list[float]] = Field(min_length=1)


class MemoryInput(BaseModel):
    claim: str = Field(min_length=1, max_length=500)
    person_id: str | None = None
    category: str = "other"
    evidence_quote: str | None = Field(default=None, max_length=1200)
    source_type: str = "user_entered"
    status: str = "approved"


class ReviewInput(BaseModel):
    claim: str | None = Field(default=None, max_length=500)
    status: str | None = None
    category: str | None = Field(default=None, max_length=80)
    person_id: str | None = None


class ConflictCheckInput(BaseModel):
    proposed_memory_id: str | None = None
    claim: str | None = None
    category: str | None = None
    person_id: str | None = None


class ConflictResolutionInput(BaseModel):
    action: str  # "replace_existing" | "keep_both" | "reject_new" | "defer_review"
    existing_memory_id: str | None = None
    person_id: str | None = None


class SessionInput(BaseModel):
    participant_person_ids: list[str] = Field(default_factory=list)
    recording_consent: bool
    transcript_saved: bool = False


class TranscriptSegment(BaseModel):
    text: str
    speaker_id: str = "Speaker 1"
    speaker_label: str = ""
    start_ms: int = 0
    end_ms: int = 0


class FinalizeInput(BaseModel):
    transcript_segments: list[TranscriptSegment] = Field(min_length=1)
    participant_person_ids: list[str] = Field(default_factory=list)
    save_transcript: bool | None = None
    speaker_mappings: dict[str, str | None] = Field(default_factory=dict)


class SpeakerMappingInput(BaseModel):
    speaker_mappings: dict[str, str | None] = Field(default_factory=dict)


class SettingsInput(BaseModel):
    face_match_threshold: float | None = None
    face_ambiguity_margin: float | None = None
    face_stable_match_frames: int | None = None
    face_match_cooldown_ms: int | None = None
    live_session_max_minutes: int | None = None
    max_audio_upload_mb: int | None = None
    save_full_transcript_by_default: bool | None = None
    preferred_language: str | None = None


class PrivacyDeleteInput(BaseModel):
    confirm: bool = False


class BulkDeletePeopleInput(BaseModel):
    person_ids: list[str] = Field(default_factory=list)
    delete_all: bool = False
    confirm: bool = False


class BulkDeleteMemoriesInput(BaseModel):
    memory_ids: list[str] = Field(default_factory=list)
    delete_all: bool = False
    status: str | None = None
    confirm: bool = False


class BulkDeleteSessionsInput(BaseModel):
    session_ids: list[str] = Field(default_factory=list)
    delete_all: bool = False
    confirm: bool = False


def _error(code: str, message: str, status: int = 400) -> HTTPException:
    """Create an HTTPException with the standard error envelope."""
    return HTTPException(status_code=status, detail={"code": code, "message": message})


@app.middleware("http")
async def request_id(request: Request, call_next):
    rid = str(uuid4())
    response = await call_next(request)
    response.headers["X-Request-ID"] = rid
    return response


class GoogleAuthInput(BaseModel):
    id_token: str
    role: str = "primary_user"  # 'primary_user' or 'caregiver'


class DemoLoginInput(BaseModel):
    name: str = "Demo User"
    email: str = "demo@recallbridge.local"
    role: str = "primary_user"


@app.post("/api/auth/google")
async def auth_google(body: GoogleAuthInput):
    """Authenticate with Google OAuth ID token, verify token cryptographically, and issue JWT."""
    id_info = verify_google_id_token(body.id_token)
    email = id_info.get("email")
    if not email:
        raise HTTPException(400, "Google profile has no email address")

    name = id_info.get("name", email.split("@")[0])
    avatar_url = id_info.get("picture", "")

    user = await get_or_create_user(
        email=email,
        name=name,
        avatar_url=avatar_url,
        role=body.role if body.role in ("primary_user", "caregiver") else "primary_user"
    )

    token = create_access_token({
        "sub": user["id"],
        "email": user["email"],
        "name": user["name"],
        "avatar_url": user.get("avatar_url", ""),
        "role": user.get("role", "primary_user"),
        "workspace_id": user.get("workspace_id", "local-dev")
    })

    return {
        "access_token": token,
        "token_type": "bearer",
        "user": user
    }


@app.post("/api/auth/demo")
async def auth_demo(body: DemoLoginInput):
    """One-click instant login for local evaluation, reviewers, and offline tests."""
    user = await get_or_create_user(
        email=body.email,
        name=body.name,
        avatar_url="",
        role=body.role if body.role in ("primary_user", "caregiver") else "primary_user",
        workspace_id="ws_demo_evaluation"
    )

    token = create_access_token({
        "sub": user["id"],
        "email": user["email"],
        "name": user["name"],
        "avatar_url": user.get("avatar_url", ""),
        "role": user.get("role", "primary_user"),
        "workspace_id": user.get("workspace_id", "ws_demo_evaluation")
    })

    return {
        "access_token": token,
        "token_type": "bearer",
        "user": user
    }


@app.get("/api/auth/me")
async def auth_me(current_user: dict = Depends(get_current_user)):
    """Return the authenticated user profile and active workspace."""
    return current_user


@app.patch("/api/auth/role")
async def update_my_role(body: dict, current_user: dict = Depends(get_current_user)):
    """Allow user to switch active perspective between Primary User and Caregiver."""
    new_role = body.get("role")
    if new_role not in ("primary_user", "caregiver"):
        raise HTTPException(400, "Role must be 'primary_user' or 'caregiver'")
    
    current_user["role"] = new_role
    await store.save_doc("users", current_user)
    
    # Re-issue token with updated role
    token = create_access_token({
        "sub": current_user["id"],
        "email": current_user["email"],
        "name": current_user["name"],
        "avatar_url": current_user.get("avatar_url", ""),
        "role": new_role,
        "workspace_id": current_user.get("workspace_id", "local-dev")
    })
    
    return {"access_token": token, "token_type": "bearer", "user": current_user}


@app.get("/api/health")
async def health():
    is_vector_ready = store._mongo is not None and bool(settings.gemini_api_key)
    return {
        "status": "ok",
        "database": "mongodb" if store._mongo is not None else "local_demo_json",
        "gemini": "configured" if settings.gemini_api_key else "not_configured",
        "live_transcription": "configured" if settings.gemini_api_key else "not_configured",
        "search": "vector" if is_vector_ready else "keyword_fallback",
        "demo_mode": settings.demo_mode,
    }


@app.get("/api/people")
async def people_list(current_user: dict = Depends(get_current_user)):
    ws_id = current_user.get("workspace_id", "local-dev")
    docs = await store.all_docs("people")
    return [p for p in docs if not p.get("deleted_at") and p.get("workspace_id", "local-dev") == ws_id]


@app.post("/api/people")
async def people_create(body: PersonInput, current_user: dict = Depends(get_current_user)):
    # Caregivers can view people, but only Primary User / Owner can enroll new people
    if current_user.get("role") == "caregiver":
        raise HTTPException(status_code=403, detail="Caregiver role has read-only access to people profiles. Primary User permission required.")

    if not body.consent_granted:
        raise HTTPException(400, detail={"code": "CONSENT_REQUIRED", "message": "Explicit consent is required before creating an enrolled profile."})
    now = store.utc_now()
    ws_id = current_user.get("workspace_id", "local-dev")
    person = body.model_dump(exclude={"consent_granted"})
    person.update(
        id=str(uuid4()),
        workspace_id=ws_id,
        consent={"status": "granted", "granted_at": now, "purpose_version": "2026-10"},
        face_templates=[],
        created_at=now,
        updated_at=now,
        deleted_at=None
    )
    return await store.save_doc("people", person)


async def execute_person_deletion(person_id: str) -> dict | None:
    """Privacy-safe complete person deletion.
    
    1. Removes person profile, biometric face templates, consent records.
    2. Cascade-deletes all memories belonging to this person (approved, proposed, rejected, historical).
    3. Cleans up dangling supersession pointers in other memories.
    4. Handles sessions:
       - Exclusive sessions (only this person was participant, with no other people's memories):
         deletes session & all its transcript segments.
       - Shared sessions (multiple participants or other people's memories):
         preserves session, redacts deleted person from participant list and speaker labels.
    5. Preserves genuinely unassigned notes and other people's data.
    6. Logs audit event.
    """
    person = await store.get_doc("people", person_id)
    if not person:
        return None

    display_name = person.get("display_name", "")
    ws_id = person.get("workspace_id", "local-dev")
    
    # 1. Delete person profile (includes face templates and consent)
    await store.delete_doc("people", person_id)

    # 2. Cascade delete all linked memories in user's workspace
    all_memories = [m for m in await store.all_docs("memories") if m.get("workspace_id", "local-dev") == ws_id]
    deleted_memory_ids = set()
    deleted_memories_count = 0
    for memory in all_memories:
        if memory.get("person_id") == person_id:
            deleted_memory_ids.add(memory["id"])
            await store.delete_doc("memories", memory["id"])
            deleted_memories_count += 1

    # 3. Clean up dangling supersession links in remaining memories
    for memory in all_memories:
        if memory["id"] in deleted_memory_ids:
            continue
        modified = False
        if memory.get("supersedes_memory_id") in deleted_memory_ids:
            memory["supersedes_memory_id"] = None
            modified = True
        if memory.get("superseded_by_memory_id") in deleted_memory_ids:
            memory["superseded_by_memory_id"] = None
            modified = True
        if modified:
            await store.save_doc("memories", memory)

    # 4. Handle sessions and transcript segments in user's workspace
    all_sessions = [s for s in await store.all_docs("sessions") if s.get("workspace_id", "local-dev") == ws_id]
    all_segments = [seg for seg in await store.all_docs("transcript_segments") if seg.get("workspace_id", "local-dev") == ws_id]
    deleted_sessions_count = 0
    deleted_segments_count = 0
    redacted_sessions_count = 0

    for s in all_sessions:
        pids = s.get("participant_person_ids", [])
        if person_id not in pids:
            continue

        remaining_pids = [p for p in pids if p != person_id]
        
        # Check if any remaining memories in this session belong to other enrolled people
        session_other_people_mems = [
            m for m in all_memories
            if m.get("session_id") == s["id"]
            and m.get("person_id")
            and m.get("person_id") != person_id
        ]

        if not remaining_pids and not session_other_people_mems:
            # Exclusive session for this person -> Delete session and its transcript segments
            await store.delete_doc("sessions", s["id"])
            deleted_sessions_count += 1
            for seg in all_segments:
                if seg.get("session_id") == s["id"]:
                    await store.delete_doc("transcript_segments", seg["id"])
                    deleted_segments_count += 1
        else:
            # Shared session or session with other people's memories -> Preserve, redact deleted person
            s["participant_person_ids"] = remaining_pids
            if "participant_names" in s and isinstance(s["participant_names"], list):
                s["participant_names"] = [n for n in s["participant_names"] if n.lower() != display_name.lower()]
            s["updated_at"] = store.utc_now()
            await store.save_doc("sessions", s)
            redacted_sessions_count += 1

            # Redact speaker label in transcripts
            if display_name:
                for seg in all_segments:
                    if seg.get("session_id") == s["id"] and seg.get("speaker_label", "").lower() == display_name.lower():
                        seg["speaker_label"] = "Former Participant"
                        await store.save_doc("transcript_segments", seg)

    # 5. Log audit event (sanitized metadata)
    await store.save_doc("audit_events", {
        "id": str(uuid4()),
        "action": "person_cascade_deleted",
        "entity_type": "person",
        "entity_id": person_id,
        "timestamp": store.utc_now(),
        "metadata": {
            "deleted_memories": deleted_memories_count,
            "deleted_exclusive_sessions": deleted_sessions_count,
            "deleted_segments": deleted_segments_count,
            "redacted_shared_sessions": redacted_sessions_count,
        }
    })

    return {
        "person_id": person_id,
        "display_name": display_name,
        "deleted_memories_count": deleted_memories_count,
        "deleted_sessions_count": deleted_sessions_count,
        "deleted_segments_count": deleted_segments_count,
        "redacted_sessions_count": redacted_sessions_count,
    }


@app.delete("/api/people/{person_id}")
async def people_delete(person_id: str, current_user: dict = Depends(get_current_user)):
    ws_id = current_user.get("workspace_id", "local-dev")
    person = await store.get_doc("people", person_id)
    if not person or person.get("workspace_id", "local-dev") != ws_id:
        raise HTTPException(404, "Person not found")
    result = await execute_person_deletion(person_id)
    if not result:
        raise HTTPException(404, "Person not found")
    return {"deleted": True, **result}


@app.post("/api/people/bulk-delete")
async def people_bulk_delete(body: BulkDeletePeopleInput, current_user: dict = Depends(get_current_user)):
    ws_id = current_user.get("workspace_id", "local-dev")
    target_ids = []
    my_people = [p for p in await store.all_docs("people") if not p.get("deleted_at") and p.get("workspace_id", "local-dev") == ws_id]
    if body.delete_all:
        if not body.confirm:
            raise _error("CONFIRMATION_REQUIRED", "Set confirm=true to delete ALL people", 400)
        target_ids = [p["id"] for p in my_people]
    else:
        valid_ids = {p["id"] for p in my_people}
        target_ids = [pid for pid in set(body.person_ids) if pid in valid_ids]

    if not target_ids:
        return {
            "success": True,
            "deleted_people_count": 0,
            "deleted_memories_count": 0,
            "deleted_sessions_count": 0,
            "deleted_segments_count": 0,
            "redacted_sessions_count": 0,
            "failed_ids": [],
        }

    deleted_people = 0
    deleted_memories = 0
    deleted_sessions = 0
    deleted_segments = 0
    redacted_sessions = 0
    failed_ids = []

    for pid in target_ids:
        res = await execute_person_deletion(pid)
        if res:
            deleted_people += 1
            deleted_memories += res["deleted_memories_count"]
            deleted_sessions += res["deleted_sessions_count"]
            deleted_segments += res["deleted_segments_count"]
            redacted_sessions += res["redacted_sessions_count"]
        else:
            failed_ids.append(pid)

    return {
        "success": True,
        "deleted_people_count": deleted_people,
        "deleted_memories_count": deleted_memories,
        "deleted_sessions_count": deleted_sessions,
        "deleted_segments_count": deleted_segments,
        "redacted_sessions_count": redacted_sessions,
        "failed_ids": failed_ids,
    }


@app.post("/api/people/{person_id}/revoke-consent")
async def revoke_consent(person_id: str, current_user: dict = Depends(get_current_user)):
    ws_id = current_user.get("workspace_id", "local-dev")
    person = next((p for p in await store.all_docs("people") if p.get("id") == person_id and p.get("workspace_id", "local-dev") == ws_id), None)
    if not person:
        raise HTTPException(404, "Person not found")
    person["consent"] = {"status": "revoked", "granted_at": None, "purpose_version": "2026-10"}
    person["face_templates"] = []
    person["updated_at"] = store.utc_now()
    return await store.save_doc("people", person)


@app.get("/api/memories")
async def memories_list(
    status: str | None = None,
    person_id: str | None = None,
    category: str | None = None,
    include_superseded: bool = True,
    current_user: dict = Depends(get_current_user)
):
    ws_id = current_user.get("workspace_id", "local-dev")
    rows = await store.all_docs("memories")
    people = {p.get("id"): p.get("display_name", "Unknown") for p in await store.all_docs("people") if p.get("workspace_id", "local-dev") == ws_id}
    allowed_statuses = {status} if status else {"proposed", "approved", "rejected"}
    filtered = []
    for m in rows:
        if m.get("deleted_at"):
            continue
        if m.get("workspace_id", "local-dev") != ws_id:
            continue
        if m.get("status") not in allowed_statuses:
            continue
        if not include_superseded and m.get("superseded_by_memory_id"):
            continue
        if person_id and m.get("person_id") != person_id:
            continue
        if category and m.get("category") != category:
            continue
        filtered.append({
            **m,
            "person_name": people.get(m.get("person_id")),
        })
    filtered.sort(key=lambda m: m.get("created_at", ""), reverse=True)
    return filtered


@app.get("/api/memories/{memory_id}")
async def memory_detail(memory_id: str, current_user: dict = Depends(get_current_user)):
    ws_id = current_user.get("workspace_id", "local-dev")
    memory = await store.get_doc("memories", memory_id)
    if not memory or memory.get("deleted_at") or memory.get("workspace_id", "local-dev") != ws_id:
        raise _error("NOT_FOUND", "Memory not found", 404)
    if memory.get("person_id"):
        person = await store.get_doc("people", memory["person_id"])
        if person:
            memory["person_name"] = person.get("display_name")
    return memory


@app.post("/api/memories")
async def memories_create(body: MemoryInput, current_user: dict = Depends(get_current_user)):
    ws_id = current_user.get("workspace_id", "local-dev")
    if body.source_type == "transcript":
        raise HTTPException(422, detail={"code": "FINALIZE_REQUIRED", "message": "Transcript candidates can only be created by the verified session finalize workflow, which is not connected yet."})
    if body.status not in {"proposed", "approved", "rejected"}:
        raise HTTPException(422, "Invalid memory status")
    if body.person_id and not any(p.get("id") == body.person_id and p.get("workspace_id", "local-dev") == ws_id for p in await store.all_docs("people")):
        raise HTTPException(404, "Person not found")
    now = store.utc_now()
    doc = body.model_dump()
    doc.update(
        id=str(uuid4()),
        workspace_id=ws_id,
        session_id=None,
        sensitivity="ordinary",
        conflict_status="none",
        conflict_type=None,
        conflicting_memory_ids=[],
        supersedes_memory_id=None,
        superseded_by_memory_id=None,
        created_at=now,
        updated_at=now,
        deleted_at=None,
        reviewed_at=now if body.status != "proposed" else None,
    )
    if doc.get("status") == "approved" and settings.gemini_api_key:
        try:
            doc["embedding"] = await generate_embedding(doc["claim"], settings)
        except Exception as exc:
            logger.warning("Could not compute embedding on memory creation: %s", exc)
    return await store.save_doc("memories", doc)


@app.patch("/api/memories/{memory_id}")
async def memory_review(memory_id: str, body: ReviewInput, current_user: dict = Depends(get_current_user)):
    ws_id = current_user.get("workspace_id", "local-dev")
    memory = await store.get_doc("memories", memory_id)
    if not memory or memory.get("deleted_at") or memory.get("workspace_id", "local-dev") != ws_id:
        raise _error("NOT_FOUND", "Memory not found", 404)
    
    if body.status is not None:
        if body.status not in {"proposed", "approved", "rejected"}:
            raise _error("INVALID_STATUS", "Invalid memory status", 422)
        if memory.get("source_type") == "transcript" and body.status == "approved" and not memory.get("evidence_quote"):
            raise _error("MISSING_EVIDENCE", "Cannot approve transcript memory without evidence", 422)
        memory["status"] = body.status
        memory["reviewed_at"] = store.utc_now()
        
    if body.claim is not None and body.claim.strip():
        memory["claim"] = body.claim.strip()
    if body.category is not None and body.category.strip():
        memory["category"] = body.category.strip()
    if "person_id" in body.model_fields_set:
        if body.person_id:
            person = await store.get_doc("people", body.person_id)
            if not person or person.get("deleted_at"):
                raise _error("NOT_FOUND", "Selected person not found", 404)
            memory["person_id"] = body.person_id
            if memory.get("claim", "").startswith("Unknown "):
                memory["claim"] = memory["claim"].replace("Unknown ", f"{person.get('display_name')} ", 1)

            if memory.get("status") == "proposed":
                all_mems = await store.all_docs("memories")
                conflict_res = await check_memory_conflicts(
                    proposed_memory=memory,
                    person_id=body.person_id,
                    existing_memories=all_mems,
                    person_name=person.get("display_name", ""),
                    settings=settings,
                )
                if conflict_res.get("has_conflicts"):
                    memory["conflict_status"] = "potential"
                    memory["conflict_type"] = conflict_res.get("conflict_type")
                    memory["conflicting_memory_ids"] = [c["existing_memory_id"] for c in conflict_res.get("conflicts", [])]
                else:
                    memory["conflict_status"] = "none"
                    memory["conflict_type"] = None
                    memory["conflicting_memory_ids"] = []
        else:
            memory["person_id"] = None
            memory["conflict_status"] = "none"
            memory["conflict_type"] = None
            memory["conflicting_memory_ids"] = []
        
    if memory.get("status") == "approved" and settings.gemini_api_key and not memory.get("embedding"):
        try:
            memory["embedding"] = await generate_embedding(memory["claim"], settings)
        except Exception as exc:
            logger.warning("Could not compute embedding on memory review: %s", exc)

    memory["updated_at"] = store.utc_now()
    await store.save_doc("memories", memory)
    
    action = body.status or "edited"
    await store.save_doc("audit_events", {
        "id": str(uuid4()),
        "action": action,
        "entity_type": "memory",
        "entity_id": memory_id,
        "timestamp": store.utc_now(),
        "metadata": {"claim": memory.get("claim"), "status": memory.get("status")}
    })
    return memory


@app.post("/api/memories/check-conflict")
async def check_conflict_endpoint(body: ConflictCheckInput, current_user: dict = Depends(get_current_user)):
    """Analyze potential conflicts between a proposed memory and existing memories for a person."""
    ws_id = current_user.get("workspace_id", "local-dev")
    proposed_memory = None
    if body.proposed_memory_id:
        proposed_memory = await store.get_doc("memories", body.proposed_memory_id)
        if not proposed_memory or proposed_memory.get("deleted_at") or proposed_memory.get("workspace_id", "local-dev") != ws_id:
            raise _error("NOT_FOUND", "Proposed memory not found", 404)
    else:
        if not body.claim:
            raise _error("INVALID_INPUT", "claim is required when proposed_memory_id is omitted", 422)
        proposed_memory = {
            "id": "draft",
            "claim": body.claim,
            "category": body.category or "other",
            "person_id": body.person_id,
            "workspace_id": ws_id,
        }

    target_person_id = body.person_id or proposed_memory.get("person_id")
    person_name = ""
    if target_person_id:
        person = await store.get_doc("people", target_person_id)
        if person and person.get("workspace_id", "local-dev") == ws_id:
            person_name = person.get("display_name", "")

    all_mems = [m for m in await store.all_docs("memories") if m.get("workspace_id", "local-dev") == ws_id]
    result = await check_memory_conflicts(
        proposed_memory=proposed_memory,
        person_id=target_person_id,
        existing_memories=all_mems,
        person_name=person_name,
        settings=settings,
    )

    if body.proposed_memory_id and proposed_memory:
        if result.get("has_conflicts"):
            proposed_memory["conflict_status"] = "potential"
            proposed_memory["conflict_type"] = result.get("conflict_type")
            proposed_memory["conflicting_memory_ids"] = [c["existing_memory_id"] for c in result.get("conflicts", [])]
        else:
            proposed_memory["conflict_status"] = "none"
            proposed_memory["conflict_type"] = None
            proposed_memory["conflicting_memory_ids"] = []
        await store.save_doc("memories", proposed_memory)

    return result


@app.post("/api/memories/{memory_id}/resolve-conflict")
async def resolve_conflict_endpoint(memory_id: str, body: ConflictResolutionInput, current_user: dict = Depends(get_current_user)):
    """Explicit user resolution for conflicting memories. Never overwrites automatically."""
    ws_id = current_user.get("workspace_id", "local-dev")
    memory = await store.get_doc("memories", memory_id)
    if not memory or memory.get("deleted_at") or memory.get("workspace_id", "local-dev") != ws_id:
        raise _error("NOT_FOUND", "Memory not found", 404)

    valid_actions = {"replace_existing", "keep_both", "reject_new", "defer_review"}
    if body.action not in valid_actions:
        raise _error("INVALID_ACTION", f"Invalid conflict resolution action '{body.action}'. Must be one of: {list(valid_actions)}", 422)

    now = store.utc_now()

    if body.action == "replace_existing":
        if not body.existing_memory_id:
            raise _error("MISSING_TARGET_MEMORY", "existing_memory_id is required to replace existing memory", 422)
        existing = await store.get_doc("memories", body.existing_memory_id)
        if not existing or existing.get("deleted_at") or existing.get("workspace_id", "local-dev") != ws_id:
            raise _error("NOT_FOUND", "Existing memory to replace was not found", 404)

        # Mark existing memory as superseded (preserved for history, never overwritten or deleted!)
        existing["superseded_by_memory_id"] = memory_id
        existing["updated_at"] = now
        await store.save_doc("memories", existing)

        # Inherit person attribution from existing memory or explicit input
        target_person_id = body.person_id or existing.get("person_id") or memory.get("person_id")
        if target_person_id:
            memory["person_id"] = target_person_id
            person = await store.get_doc("people", target_person_id)
            if person and person.get("workspace_id", "local-dev") == ws_id:
                p_name = person.get("display_name", "")
                if memory.get("claim", "").startswith("Unknown ") and p_name:
                    memory["claim"] = memory["claim"].replace("Unknown ", f"{p_name} ", 1)

        # Mark proposed memory as approved and superseding the existing one
        memory["status"] = "approved"
        memory["supersedes_memory_id"] = body.existing_memory_id
        memory["conflict_status"] = "resolved"
        memory["reviewed_at"] = now
        memory["updated_at"] = now
        if settings.gemini_api_key and not memory.get("embedding"):
            try:
                memory["embedding"] = await generate_embedding(memory["claim"], settings)
            except Exception as exc:
                logger.warning("Could not compute embedding on conflict replace: %s", exc)
        await store.save_doc("memories", memory)

        await store.save_doc("audit_events", {
            "id": str(uuid4()),
            "workspace_id": ws_id,
            "action": "conflict_resolved_replace",
            "entity_type": "memory",
            "entity_id": memory_id,
            "timestamp": now,
            "metadata": {
                "superseded_memory_id": body.existing_memory_id,
                "superseded_claim": existing.get("claim"),
                "new_claim": memory.get("claim"),
            }
        })
        return {
            "resolved": True,
            "action": "replace_existing",
            "memory": memory,
            "superseded_memory": existing,
        }

    elif body.action == "keep_both":
        target_person_id = body.person_id or memory.get("person_id")
        if not target_person_id and body.existing_memory_id:
            existing = await store.get_doc("memories", body.existing_memory_id)
            if existing and existing.get("workspace_id", "local-dev") == ws_id:
                target_person_id = existing.get("person_id")
        if target_person_id:
            memory["person_id"] = target_person_id
            person = await store.get_doc("people", target_person_id)
            if person and person.get("workspace_id", "local-dev") == ws_id:
                p_name = person.get("display_name", "")
                if memory.get("claim", "").startswith("Unknown ") and p_name:
                    memory["claim"] = memory["claim"].replace("Unknown ", f"{p_name} ", 1)

        memory["status"] = "approved"
        memory["conflict_status"] = "resolved"
        memory["reviewed_at"] = now
        memory["updated_at"] = now
        if settings.gemini_api_key and not memory.get("embedding"):
            try:
                memory["embedding"] = await generate_embedding(memory["claim"], settings)
            except Exception as exc:
                logger.warning("Could not compute embedding on conflict keep_both: %s", exc)
        await store.save_doc("memories", memory)

        await store.save_doc("audit_events", {
            "id": str(uuid4()),
            "workspace_id": ws_id,
            "action": "conflict_resolved_keep_both",
            "entity_type": "memory",
            "entity_id": memory_id,
            "timestamp": now,
            "metadata": {"claim": memory.get("claim")}
        })
        return {
            "resolved": True,
            "action": "keep_both",
            "memory": memory,
        }

    elif body.action == "reject_new":
        memory["status"] = "rejected"
        memory["conflict_status"] = "resolved"
        memory["reviewed_at"] = now
        memory["updated_at"] = now
        await store.save_doc("memories", memory)

        await store.save_doc("audit_events", {
            "id": str(uuid4()),
            "workspace_id": ws_id,
            "action": "conflict_resolved_reject",
            "entity_type": "memory",
            "entity_id": memory_id,
            "timestamp": now,
            "metadata": {"claim": memory.get("claim")}
        })
        return {
            "resolved": True,
            "action": "reject_new",
            "memory": memory,
        }

    elif body.action == "defer_review":
        memory["conflict_status"] = "potential"
        memory["updated_at"] = now
        await store.save_doc("memories", memory)

        await store.save_doc("audit_events", {
            "id": str(uuid4()),
            "workspace_id": ws_id,
            "action": "conflict_review_deferred",
            "entity_type": "memory",
            "entity_id": memory_id,
            "timestamp": now,
            "metadata": {"claim": memory.get("claim")}
        })
        return {
            "resolved": True,
            "action": "defer_review",
            "memory": memory,
        }


@app.delete("/api/memories/{memory_id}")
async def memory_delete(memory_id: str, current_user: dict = Depends(get_current_user)):
    ws_id = current_user.get("workspace_id", "local-dev")
    mem = await store.get_doc("memories", memory_id)
    if not mem or mem.get("workspace_id", "local-dev") != ws_id:
        raise HTTPException(404, "Memory not found")
    if not await store.delete_doc("memories", memory_id):
        raise HTTPException(404, "Memory not found")
    # Clean up supersession references in other memories in this workspace
    all_mems = [m for m in await store.all_docs("memories") if m.get("workspace_id", "local-dev") == ws_id]
    for m in all_mems:
        modified = False
        if m.get("supersedes_memory_id") == memory_id:
            m["supersedes_memory_id"] = None
            modified = True
        if m.get("superseded_by_memory_id") == memory_id:
            m["superseded_by_memory_id"] = None
            modified = True
        if modified:
            await store.save_doc("memories", m)
    return {"deleted": True}


@app.post("/api/memories/bulk-delete")
async def memories_bulk_delete(body: BulkDeleteMemoriesInput, current_user: dict = Depends(get_current_user)):
    ws_id = current_user.get("workspace_id", "local-dev")
    target_ids = []
    if body.delete_all:
        if not body.confirm:
            raise _error("CONFIRMATION_REQUIRED", "Set confirm=true to delete all matching memories", 400)
        all_mems = [m for m in await store.all_docs("memories") if m.get("workspace_id", "local-dev") == ws_id]
        if body.status:
            target_ids = [m["id"] for m in all_mems if m.get("status") == body.status and not m.get("deleted_at")]
        else:
            target_ids = [m["id"] for m in all_mems if not m.get("deleted_at")]
    else:
        my_mem_ids = {m["id"] for m in await store.all_docs("memories") if m.get("workspace_id", "local-dev") == ws_id}
        target_ids = [mid for mid in set(body.memory_ids) if mid in my_mem_ids]

    if not target_ids:
        return {"success": True, "deleted_count": 0, "failed_ids": []}

    deleted_count = 0
    failed_ids = []
    target_set = set(target_ids)

    for mid in target_ids:
        if await store.delete_doc("memories", mid):
            deleted_count += 1
        else:
            failed_ids.append(mid)

    # Clean up dangling supersession pointers
    remaining = await store.all_docs("memories")
    for m in remaining:
        modified = False
        if m.get("supersedes_memory_id") in target_set:
            m["supersedes_memory_id"] = None
            modified = True
        if m.get("superseded_by_memory_id") in target_set:
            m["superseded_by_memory_id"] = None
            modified = True
        if modified:
            await store.save_doc("memories", m)

    await store.save_doc("audit_events", {
        "id": str(uuid4()),
        "action": "memories_bulk_deleted",
        "entity_type": "memory",
        "timestamp": store.utc_now(),
        "metadata": {"deleted_count": deleted_count, "filter_status": body.status}
    })

    return {"success": True, "deleted_count": deleted_count, "failed_ids": failed_ids}


@app.post("/api/memories/search")
async def memory_search(body: dict, current_user: dict = Depends(get_current_user)):
    raw_query = str(body.get("query", "")).strip()
    query = raw_query.casefold()
    person_id = body.get("person_id")
    category = body.get("category")
    include_superseded = body.get("include_superseded", False)
    ws_id = current_user.get("workspace_id", "local-dev")
    if not query:
        raise HTTPException(422, "A search query is required")

    people = {p.get("id"): p.get("display_name", "Unknown") for p in await store.all_docs("people") if p.get("workspace_id", "local-dev") == ws_id}
    hits = []
    mode = "keyword_fallback"

    # Attempt MongoDB Atlas Vector Search if MongoDB Atlas and Gemini are active
    if store._mongo is not None and settings.gemini_api_key:
        try:
            query_vec = await generate_embedding(raw_query, settings)
            vector_filter = {
                "workspace_id": {"$eq": ws_id},
                "status": {"$eq": "approved"},
            }
            if person_id:
                vector_filter["person_id"] = {"$eq": person_id}

            pipeline = [
                {
                    "$vectorSearch": {
                        "index": "approved_memory_vector",
                        "path": "embedding",
                        "queryVector": query_vec,
                        "numCandidates": 50,
                        "limit": 10,
                        "filter": vector_filter,
                    }
                },
                {
                    "$project": {
                        "id": "$_id",
                        "workspace_id": 1,
                        "person_id": 1,
                        "session_id": 1,
                        "category": 1,
                        "claim": 1,
                        "evidence_quote": 1,
                        "source_type": 1,
                        "status": 1,
                        "sensitivity": 1,
                        "superseded_by_memory_id": 1,
                        "supersedes_memory_id": 1,
                        "created_at": 1,
                        "updated_at": 1,
                        "score": {"$meta": "vectorSearchScore"},
                    }
                }
            ]
            cursor = await store._mongo[settings.mongodb_database].memories.aggregate(pipeline)
            v_results = await cursor.to_list(length=10)
            if v_results:
                for m in v_results:
                    if not include_superseded and m.get("superseded_by_memory_id"):
                        continue
                    if category and m.get("category") != category:
                        continue
                    hits.append({
                        **m,
                        "id": str(m.get("id")),
                        "person_name": people.get(m.get("person_id")),
                        "match_method": "vector_search",
                        "similarity_score": round(float(m.get("score", 0)), 4),
                    })
                if hits:
                    mode = "vector_search"
        except Exception as exc:
            logger.warning("Atlas vector search failed, falling back to keyword: %s", exc)

    # Keyword fallback if vector search did not yield or is unavailable
    if not hits:
        rows = await store.all_docs("memories")
        for memory in rows:
            if memory.get("workspace_id", "local-dev") != ws_id:
                continue
            if memory.get("status") != "approved" or memory.get("deleted_at"):
                continue
            if not include_superseded and memory.get("superseded_by_memory_id"):
                continue
            if person_id and memory.get("person_id") != person_id:
                continue
            if category and memory.get("category") != category:
                continue
            haystack = f"{memory.get('claim', '')} {memory.get('evidence_quote') or ''} {memory.get('category', '')}".casefold()
            if query in haystack or any(part in haystack for part in query.split() if len(part) > 2):
                hits.append({
                    **memory,
                    "person_name": people.get(memory.get("person_id")),
                    "match_method": "keyword_fallback"
                })

    # Also search saved conversation summaries
    all_sessions = await store.all_docs("sessions")
    session_hits = []
    for s in all_sessions:
        if s.get("workspace_id", "local-dev") != ws_id:
            continue
        summary_text = s.get("summary")
        if not summary_text:
            continue
        if person_id and person_id not in s.get("participant_person_ids", []):
            continue
        s_haystack = summary_text.casefold()
        if query in s_haystack or any(part in s_haystack for part in query.split() if len(part) > 2):
            pnames = [people.get(pid, "Unknown") for pid in s.get("participant_person_ids", []) if pid in people]
            session_hits.append({
                "id": s["id"],
                "summary": summary_text,
                "started_at": s.get("started_at"),
                "participant_names": pnames,
                "match_method": "keyword_fallback"
            })

    session_hits.sort(key=lambda s: s.get("started_at", ""), reverse=True)
    return {
        "mode": mode,
        "results": hits[:10],
        "session_results": session_hits[:5]
    }


@app.get("/api/sessions")
async def sessions_list(current_user: dict = Depends(get_current_user)):
    ws_id = current_user.get("workspace_id", "local-dev")
    sessions = [s for s in await store.all_docs("sessions") if s.get("workspace_id", "local-dev") == ws_id]
    all_people = {p["id"]: p.get("display_name", "Unknown") for p in await store.all_docs("people") if p.get("workspace_id", "local-dev") == ws_id}
    all_memories = [m for m in await store.all_docs("memories") if m.get("workspace_id", "local-dev") == ws_id]
    all_segments = await store.all_docs("transcript_segments")
    
    memory_counts: dict[str, int] = {}
    for m in all_memories:
        sid = m.get("session_id")
        if sid and not m.get("deleted_at"):
            memory_counts[sid] = memory_counts.get(sid, 0) + 1
            
    segment_counts: dict[str, int] = {}
    for s in all_segments:
        sid = s.get("session_id")
        if sid:
            segment_counts[sid] = segment_counts.get(sid, 0) + 1
            
    enriched = []
    for s in sessions:
        pnames = [all_people.get(pid, "Unknown") for pid in s.get("participant_person_ids", []) if pid in all_people]
        enriched.append({
            **s,
            "participant_names": pnames,
            "memory_count": memory_counts.get(s["id"], 0),
            "transcript_segment_count": segment_counts.get(s["id"], 0),
        })
    enriched.sort(key=lambda s: s.get("started_at", ""), reverse=True)
    return enriched


@app.post("/api/sessions")
async def sessions_create(body: SessionInput, current_user: dict = Depends(get_current_user)):
    ws_id = current_user.get("workspace_id", "local-dev")
    if not body.recording_consent:
        raise HTTPException(400, detail={"code": "CONSENT_REQUIRED", "message": "Recording and transcription consent is required before a session."})
    if body.transcript_saved:
        raise HTTPException(501, detail={"code": "TRANSCRIPT_STORAGE_UNAVAILABLE", "message": "Transcript persistence is not implemented. No transcript was saved."})
    valid_people = {p.get("id") for p in await store.all_docs("people") if p.get("consent", {}).get("status") == "granted" and p.get("workspace_id", "local-dev") == ws_id}
    if any(pid not in valid_people for pid in body.participant_person_ids):
        raise HTTPException(422, "Every participant must have current consent")
    now = store.utc_now()
    session = {"id": str(uuid4()), **body.model_dump(), "status": "active", "started_at": now, "ended_at": None, "summary_status": "not_requested", "audio_saved": False, "workspace_id": ws_id}
    return await store.save_doc("sessions", session)


@app.post("/api/sessions/{session_id}/stop")
async def sessions_stop(session_id: str, current_user: dict = Depends(get_current_user)):
    ws_id = current_user.get("workspace_id", "local-dev")
    rows = await store.all_docs("sessions")
    session = next((s for s in rows if s.get("id") == session_id and s.get("workspace_id", "local-dev") == ws_id), None)
    if not session:
        raise HTTPException(404, "Session not found")
    session["status"] = "stopped"
    session["ended_at"] = store.utc_now()
    return await store.save_doc("sessions", session)


# ---------------------------------------------------------------------------
# People — single person detail
# ---------------------------------------------------------------------------

@app.get("/api/people/{person_id}")
async def people_detail(person_id: str, current_user: dict = Depends(get_current_user)):
    ws_id = current_user.get("workspace_id", "local-dev")
    person = await store.get_doc("people", person_id)
    if not person or person.get("deleted_at") or person.get("workspace_id", "local-dev") != ws_id:
        raise _error("NOT_FOUND", "Person not found", 404)
    # Exclude face descriptors (biometric-sensitive)
    safe = {k: v for k, v in person.items() if k != "face_templates"}
    safe["has_face_templates"] = bool(person.get("face_templates"))
    return safe


@app.patch("/api/people/{person_id}")
async def people_update(person_id: str, body: PersonUpdateInput, current_user: dict = Depends(get_current_user)):
    ws_id = current_user.get("workspace_id", "local-dev")
    person = await store.get_doc("people", person_id)
    if not person or person.get("deleted_at") or person.get("workspace_id", "local-dev") != ws_id:
        raise _error("NOT_FOUND", "Person not found", 404)
    updates = body.model_dump(exclude_none=True)
    if not updates:
        raise _error("NO_FIELDS", "At least one field must be provided", 422)
    person.update(updates)
    person["updated_at"] = store.utc_now()
    return await store.save_doc("people", person)


# ---------------------------------------------------------------------------
# Face templates
# ---------------------------------------------------------------------------

@app.post("/api/people/{person_id}/face-templates")
async def face_templates_save(person_id: str, body: FaceTemplateInput, current_user: dict = Depends(get_current_user)):
    ws_id = current_user.get("workspace_id", "local-dev")
    person = await store.get_doc("people", person_id)
    if not person or person.get("deleted_at") or person.get("workspace_id", "local-dev") != ws_id:
        raise _error("NOT_FOUND", "Person not found", 404)
    if person.get("consent", {}).get("status") != "granted":
        raise _error("CONSENT_REQUIRED", "Face templates require active consent", 403)
    person["face_templates"] = [{
        "model_id": body.model_id,
        "model_version": body.model_version,
        "descriptors": body.descriptors,
        "created_at": store.utc_now(),
    }]
    person["updated_at"] = store.utc_now()
    await store.save_doc("people", person)
    return {"saved": True, "descriptor_count": len(body.descriptors)}


@app.delete("/api/people/{person_id}/face-templates")
async def face_templates_delete(person_id: str, current_user: dict = Depends(get_current_user)):
    ws_id = current_user.get("workspace_id", "local-dev")
    person = await store.get_doc("people", person_id)
    if not person or person.get("deleted_at") or person.get("workspace_id", "local-dev") != ws_id:
        raise _error("NOT_FOUND", "Person not found", 404)
    person["face_templates"] = []
    person["updated_at"] = store.utc_now()
    await store.save_doc("people", person)
    return {"deleted": True}


@app.get("/api/people/{person_id}/context")
async def people_context(person_id: str, current_user: dict = Depends(get_current_user)):
    """Return approved, non-deleted memories and recent sessions for a person."""
    ws_id = current_user.get("workspace_id", "local-dev")
    person = await store.get_doc("people", person_id)
    if not person or person.get("deleted_at") or person.get("workspace_id", "local-dev") != ws_id:
        raise _error("NOT_FOUND", "Person not found", 404)
    all_memories = [m for m in await store.all_docs("memories") if m.get("workspace_id", "local-dev") == ws_id]
    facts = [
        {
            "id": m["id"],
            "claim": m.get("claim"),
            "category": m.get("category"),
            "evidence_quote": m.get("evidence_quote"),
            "source_type": m.get("source_type"),
            "created_at": m.get("created_at"),
            "session_id": m.get("session_id"),
        }
        for m in all_memories
        if m.get("person_id") == person_id
        and m.get("status") == "approved"
        and not m.get("deleted_at")
        and not m.get("superseded_by_memory_id")
    ]
    facts.sort(key=lambda f: f.get("created_at", ""), reverse=True)

    superseded_facts = [
        {
            "id": m["id"],
            "claim": m.get("claim"),
            "category": m.get("category"),
            "evidence_quote": m.get("evidence_quote"),
            "source_type": m.get("source_type"),
            "created_at": m.get("created_at"),
            "session_id": m.get("session_id"),
            "superseded_by_memory_id": m.get("superseded_by_memory_id"),
        }
        for m in all_memories
        if m.get("person_id") == person_id
        and m.get("status") == "approved"
        and not m.get("deleted_at")
        and m.get("superseded_by_memory_id")
    ]
    superseded_facts.sort(key=lambda f: f.get("created_at", ""), reverse=True)
    
    # Recent sessions involving this person in this workspace
    all_sessions = [s for s in await store.all_docs("sessions") if s.get("workspace_id", "local-dev") == ws_id]
    person_sessions = [
        {
            "id": s["id"],
            "started_at": s.get("started_at"),
            "summary": s.get("summary"),
            "summary_status": s.get("summary_status"),
        }
        for s in all_sessions
        if person_id in s.get("participant_person_ids", [])
    ]
    person_sessions.sort(key=lambda s: s.get("started_at", ""), reverse=True)
    
    return {
        "person_id": person_id,
        "display_name": person.get("display_name"),
        "relationship": person.get("relationship"),
        "facts": facts[:10],
        "superseded_facts": superseded_facts[:10],
        "recent_sessions": person_sessions[:5],
    }


@app.get("/api/face-templates")
async def face_templates_list(current_user: dict = Depends(get_current_user)):
    """Return descriptors for all consented, active profiles in this workspace."""
    ws_id = current_user.get("workspace_id", "local-dev")
    people = await store.all_docs("people")
    templates = []
    for p in people:
        if p.get("deleted_at") or p.get("workspace_id", "local-dev") != ws_id:
            continue
        if p.get("consent", {}).get("status") != "granted":
            continue
        for tmpl in p.get("face_templates", []):
            templates.append({
                "person_id": p["id"],
                "display_name": p.get("display_name"),
                "model_id": tmpl.get("model_id"),
                "model_version": tmpl.get("model_version"),
                "descriptors": tmpl.get("descriptors"),
            })
    return {"templates": templates}


# ---------------------------------------------------------------------------
# Sessions — detail, finalize, delete
# ---------------------------------------------------------------------------

@app.get("/api/sessions/{session_id}")
async def sessions_detail(session_id: str, current_user: dict = Depends(get_current_user)):
    ws_id = current_user.get("workspace_id", "local-dev")
    session = await store.get_doc("sessions", session_id)
    if not session or session.get("workspace_id", "local-dev") != ws_id:
        raise _error("NOT_FOUND", "Session not found", 404)
        
    all_segments = await store.all_docs("transcript_segments")
    segments = [s for s in all_segments if s.get("session_id") == session_id]
    segments.sort(key=lambda s: (s.get("index", 0), s.get("start_ms", 0)))
    
    all_memories = [m for m in await store.all_docs("memories") if m.get("workspace_id", "local-dev") == ws_id]
    people = {p["id"]: p.get("display_name", "Unknown") for p in await store.all_docs("people") if p.get("workspace_id", "local-dev") == ws_id}
    linked_memories = [
        {**m, "person_name": people.get(m.get("person_id"))}
        for m in all_memories
        if m.get("session_id") == session_id and not m.get("deleted_at")
    ]
    
    all_people = [p for p in await store.all_docs("people") if p.get("workspace_id", "local-dev") == ws_id]
    participants = [
        {"id": p["id"], "display_name": p.get("display_name"), "relationship": p.get("relationship")}
        for p in all_people
        if p["id"] in session.get("participant_person_ids", [])
    ]
    
    return {
        **session,
        "transcript_segments": segments,
        "memories": linked_memories,
        "participants": participants,
        "participant_names": [p["display_name"] for p in participants],
    }


@app.post("/api/sessions/{session_id}/finalize")
async def sessions_finalize(session_id: str, body: FinalizeInput, current_user: dict = Depends(get_current_user)):
    """Generate summary + proposed memories from transcript via Gemini with speaker diarization."""
    import re
    ws_id = current_user.get("workspace_id", "local-dev")
    session = await store.get_doc("sessions", session_id)
    if not session or session.get("workspace_id", "local-dev") != ws_id:
        raise _error("NOT_FOUND", "Session not found", 404)
    if session.get("summary_status") == "completed":
        raise _error("ALREADY_FINALIZED", "Session has already been finalized", 409)

    if not settings.gemini_api_key:
        raise _error("PROVIDER_UNAVAILABLE", "GEMINI_API_KEY is not configured. Cannot finalize session.", 503)

    # Determine transcript persistence opt-in
    # Priority: explicit request parameter -> workspace setting -> default False
    ws_docs = await store.all_docs("workspace_settings")
    ws_settings = next((d for d in ws_docs if d.get("workspace_id", "local-dev") == ws_id), {})
    default_save_pref = ws_settings.get("save_full_transcript_by_default", False)
    should_save_transcript = body.save_transcript if body.save_transcript is not None else default_save_pref

    # Perform conversational speaker diarization
    from .services.diarization_service import diarize_transcript
    raw_segments = [s.model_dump() for s in body.transcript_segments]
    diarization_res = await diarize_transcript(raw_segments, settings)
    diarized_segments = diarization_res.get("segments", [])
    speakers = diarization_res.get("speakers", ["Speaker 1"])

    # Resolve participant names for model guidance
    people_map: dict[str, str] = {}
    for pid in body.participant_person_ids:
        person = await store.get_doc("people", pid)
        if person and not person.get("deleted_at") and person.get("workspace_id", "local-dev") == ws_id:
            people_map[pid] = person.get("display_name", "Unknown")
    
    # Also resolve people in speaker_mappings
    for spk, mapped_pid in body.speaker_mappings.items():
        if mapped_pid and mapped_pid not in people_map:
            person = await store.get_doc("people", mapped_pid)
            if person and not person.get("deleted_at") and person.get("workspace_id", "local-dev") == ws_id:
                people_map[mapped_pid] = person.get("display_name", "Unknown")

    participant_names = list(people_map.values()) or ["Unknown"]

    # Build speaker-labeled transcript text for summarization
    transcript_lines = []
    for seg in diarized_segments:
        spk = seg.get("speaker_id", "Speaker 1")
        mapped_pid = body.speaker_mappings.get(spk)
        if mapped_pid and mapped_pid in people_map:
            seg["speaker_label"] = people_map[mapped_pid]
        elif not seg.get("speaker_label"):
            seg["speaker_label"] = spk
        transcript_lines.append(f"{spk}: {seg.get('text', '')}")

    transcript_text = "\n".join(transcript_lines)
    if not transcript_text.strip():
        raise _error("EMPTY_TRANSCRIPT", "Transcript contains no text", 422)

    # Persist transcript segments ONLY if opted in
    if should_save_transcript:
        for idx, seg in enumerate(diarized_segments):
            seg_doc = {
                "id": str(uuid4()),
                "session_id": session_id,
                "workspace_id": ws_id,
                "index": idx,
                "text": seg.get("text", ""),
                "speaker_id": seg.get("speaker_id", "Speaker 1"),
                "speaker_label": seg.get("speaker_label", seg.get("speaker_id", "Speaker 1")),
                "start_ms": seg.get("start_ms", 0),
                "end_ms": seg.get("end_ms", 0),
            }
            await store.save_doc("transcript_segments", seg_doc)

    # Call Gemini summarization
    from .services.gemini_service import summarize_session

    session["summary_status"] = "processing"
    await store.save_doc("sessions", session)

    try:
        result = await summarize_session(transcript_text, participant_names, settings)
    except Exception as exc:
        logger.warning("Summarization API call failed (%s); generating fallback summary.", type(exc).__name__)
        names_str = ", ".join(participant_names) if participant_names else "participants"
        first_lines = [seg.get("text", "") for seg in diarized_segments[:2] if seg.get("text")]
        preview = " ".join(first_lines)
        result = {
            "summary": f"Discussion with {names_str}. {preview[:120]}".strip(),
            "candidate_memories": [],
        }

    def norm(t: str) -> str:
        cleaned = re.sub(r'[^\w\s]', ' ', t.casefold())
        return " ".join(cleaned.split())

    raw_text_combined = " ".join(seg.get("text", "") for seg in diarized_segments)
    norm_transcript = norm(f"{transcript_text} {raw_text_combined}")

    # SEC-02 & Phase 2.3: Memory attribution using verified speaker mappings.
    # If speaker is mapped to a person, candidate memory is attributed to that person.
    # If speaker is unmapped (or mapped to None), person_id = None (unassigned note).
    all_existing_mems = [m for m in await store.all_docs("memories") if m.get("workspace_id", "local-dev") == ws_id]
    from .services.memory_conflict_service import check_memory_conflicts

    proposed_memories = []
    now = store.utc_now()
    for idx, candidate in enumerate(result.get("candidate_memories", [])):
        evidence_quote = candidate.get("evidence_quote", "")
        if not evidence_quote:
            continue
            
        norm_q = norm(evidence_quote)
        if not norm_q or norm_q not in norm_transcript:
            # SEC-03: Sanitized log statement - never log raw quote text
            logger.warning("Skipping candidate memory due to unverifiable evidence quote match (candidate index %s)", idx)
            continue

        mentioned = candidate.get("person_name_mentioned", "")
        cand_spk = candidate.get("speaker_id") or "Speaker 1"

        target_person_id = body.speaker_mappings.get(cand_spk) if body.speaker_mappings else None
        target_person = await store.get_doc("people", target_person_id) if target_person_id else None
        if target_person and target_person.get("workspace_id", "local-dev") != ws_id:
            target_person = None
            target_person_id = None

        claim_text = candidate.get("claim", "")
        if target_person and claim_text.startswith("Unknown "):
            claim_text = claim_text.replace("Unknown ", f"{target_person.get('display_name')} ", 1)

        memory_doc = {
            "id": str(uuid4()),
            "workspace_id": ws_id,
            "session_id": session_id,
            "claim": claim_text,
            "category": candidate.get("category", "other"),
            "speaker_id": cand_spk,
            "person_id": target_person_id if target_person else None,
            "person_name_mentioned": mentioned or None,
            "evidence_quote": evidence_quote,
            "evidence_segment_index": candidate.get("evidence_segment_index"),
            "source_type": "transcript",
            "status": "proposed",
            "sensitivity": candidate.get("sensitivity", "ordinary"),
            "conflict_status": "none",
            "conflict_type": None,
            "conflicting_memory_ids": [],
            "supersedes_memory_id": None,
            "superseded_by_memory_id": None,
            "created_at": now,
            "updated_at": now,
            "deleted_at": None,
            "reviewed_at": None,
        }

        # If attributed to person, run conflict detection against their approved facts
        if target_person_id and target_person:
            conf_res = await check_memory_conflicts(
                proposed_memory=memory_doc,
                person_id=target_person_id,
                existing_memories=all_existing_mems,
                person_name=target_person.get("display_name", ""),
                settings=settings,
            )
            if conf_res.get("has_conflicts"):
                memory_doc["conflict_status"] = "potential"
                memory_doc["conflict_type"] = conf_res.get("conflict_type")
                memory_doc["conflicting_memory_ids"] = [c["existing_memory_id"] for c in conf_res.get("conflicts", [])]

        saved = await store.save_doc("memories", memory_doc)
        proposed_memories.append(saved)

    # Update session with speakers, speaker_mappings, and participant list
    session["summary"] = result.get("summary", "")
    session["summary_status"] = "completed"
    session["transcript_saved"] = should_save_transcript
    session["speakers"] = speakers
    session["speaker_mappings"] = body.speaker_mappings
    session["updated_at"] = now
    
    # Ensure all mapped people are stored in participant_person_ids
    mapped_pids = [pid for pid in body.speaker_mappings.values() if pid]
    current_pids = set(session.get("participant_person_ids", []))
    session["participant_person_ids"] = list(current_pids.union(mapped_pids))

    await store.save_doc("sessions", session)

    # Record audit event (SEC-03: sanitized metadata, no quotes)
    await store.save_doc("audit_events", {
        "id": str(uuid4()),
        "action": "finalized",
        "entity_type": "session",
        "entity_id": session_id,
        "timestamp": now,
        "metadata": {
            "proposed_count": len(proposed_memories),
            "transcript_saved": should_save_transcript,
            "speakers_count": len(speakers),
        }
    })

    return {
        "session_id": session_id,
        "summary": result.get("summary", ""),
        "speakers": speakers,
        "speaker_mappings": body.speaker_mappings,
        "proposed_memories": proposed_memories,
        "transcript_segments": diarized_segments,
        "transcript_saved": should_save_transcript,
        "verified_count": len(proposed_memories),
        "skipped_count": len(result.get("candidate_memories", [])) - len(proposed_memories),
    }


@app.patch("/api/sessions/{session_id}/speaker-mappings")
async def sessions_update_speaker_mappings(session_id: str, body: SpeakerMappingInput, current_user: dict = Depends(get_current_user)):
    """Update speaker-to-person mappings for a session and re-attribute its candidate memories."""
    ws_id = current_user.get("workspace_id", "local-dev")
    session = await store.get_doc("sessions", session_id)
    if not session or session.get("workspace_id", "local-dev") != ws_id:
        raise _error("NOT_FOUND", "Session not found", 404)

    all_people = [p for p in await store.all_docs("people") if p.get("workspace_id", "local-dev") == ws_id]
    people_dict = {p["id"]: p for p in all_people if not p.get("deleted_at")}

    # Validate mapped person IDs
    for spk, pid in body.speaker_mappings.items():
        if pid and pid not in people_dict:
            raise _error("NOT_FOUND", f"Person '{pid}' mapped to '{spk}' not found", 404)

    session["speaker_mappings"] = body.speaker_mappings

    # Update participant person IDs
    mapped_pids = [pid for pid in body.speaker_mappings.values() if pid and pid in people_dict]
    cur_pids = set(session.get("participant_person_ids", []))
    session["participant_person_ids"] = list(cur_pids.union(mapped_pids))
    session["updated_at"] = store.utc_now()
    await store.save_doc("sessions", session)

    # Update transcript segments
    all_segs = await store.all_docs("transcript_segments")
    for seg in all_segs:
        if seg.get("session_id") == session_id:
            spk = seg.get("speaker_id", "Speaker 1")
            target_pid = body.speaker_mappings.get(spk)
            if target_pid and target_pid in people_dict:
                seg["speaker_label"] = people_dict[target_pid].get("display_name", spk)
            else:
                seg["speaker_label"] = spk
            await store.save_doc("transcript_segments", seg)

    # Update candidate memories
    all_mems = [m for m in await store.all_docs("memories") if m.get("workspace_id", "local-dev") == ws_id]
    from .services.memory_conflict_service import check_memory_conflicts

    updated_memories = []
    for mem in all_mems:
        if mem.get("session_id") == session_id and not mem.get("deleted_at") and mem.get("status") == "proposed":
            spk = mem.get("speaker_id", "Speaker 1")
            target_pid = body.speaker_mappings.get(spk)
            if target_pid and target_pid in people_dict:
                mem["person_id"] = target_pid
                target_p = people_dict[target_pid]
                if mem.get("claim", "").startswith("Unknown "):
                    mem["claim"] = mem["claim"].replace("Unknown ", f"{target_p.get('display_name')} ", 1)

                # Run conflict check
                conf_res = await check_memory_conflicts(
                    proposed_memory=mem,
                    person_id=target_pid,
                    existing_memories=all_mems,
                    person_name=target_p.get("display_name", ""),
                    settings=settings,
                )
                if conf_res.get("has_conflicts"):
                    mem["conflict_status"] = "potential"
                    mem["conflict_type"] = conf_res.get("conflict_type")
                    mem["conflicting_memory_ids"] = [c["existing_memory_id"] for c in conf_res.get("conflicts", [])]
                else:
                    mem["conflict_status"] = "none"
                    mem["conflict_type"] = None
                    mem["conflicting_memory_ids"] = []
            else:
                mem["person_id"] = None
                mem["conflict_status"] = "none"
                mem["conflict_type"] = None
                mem["conflicting_memory_ids"] = []

            mem["updated_at"] = store.utc_now()
            saved_mem = await store.save_doc("memories", mem)
            updated_memories.append(saved_mem)

    # Record audit event
    await store.save_doc("audit_events", {
        "id": str(uuid4()),
        "action": "speaker_mappings_updated",
        "entity_type": "session",
        "entity_id": session_id,
        "workspace_id": ws_id,
        "timestamp": store.utc_now(),
        "metadata": {
            "mapped_speakers_count": len([v for v in body.speaker_mappings.values() if v]),
            "unmapped_speakers_count": len([v for v in body.speaker_mappings.values() if not v]),
        }
    })

    return {
        "session_id": session_id,
        "speaker_mappings": session["speaker_mappings"],
        "participant_person_ids": session["participant_person_ids"],
        "updated_memories": updated_memories,
    }


@app.delete("/api/sessions/{session_id}")
async def sessions_delete(session_id: str, current_user: dict = Depends(get_current_user)):
    ws_id = current_user.get("workspace_id", "local-dev")
    session = await store.get_doc("sessions", session_id)
    if not session or session.get("workspace_id", "local-dev") != ws_id:
        raise _error("NOT_FOUND", "Session not found", 404)
    await store.delete_doc("sessions", session_id)
    # Delete associated transcript segments
    segments = await store.all_docs("transcript_segments")
    for seg in segments:
        if seg.get("session_id") == session_id:
            await store.delete_doc("transcript_segments", seg["id"])
    # Delete associated memories
    memories = [m for m in await store.all_docs("memories") if m.get("workspace_id", "local-dev") == ws_id]
    for m in memories:
        if m.get("session_id") == session_id:
            await store.delete_doc("memories", m["id"])
    return {"deleted": True, "cascade": "transcript segments and session memories"}


@app.post("/api/sessions/bulk-delete")
async def sessions_bulk_delete(body: BulkDeleteSessionsInput, current_user: dict = Depends(get_current_user)):
    ws_id = current_user.get("workspace_id", "local-dev")
    target_ids = []
    my_sessions = [s for s in await store.all_docs("sessions") if s.get("workspace_id", "local-dev") == ws_id]
    if body.delete_all:
        if not body.confirm:
            raise _error("CONFIRMATION_REQUIRED", "Set confirm=true to delete ALL sessions", 400)
        target_ids = [s["id"] for s in my_sessions]
    else:
        valid_ids = {s["id"] for s in my_sessions}
        target_ids = [sid for sid in set(body.session_ids) if sid in valid_ids]

    if not target_ids:
        return {
            "success": True,
            "deleted_sessions_count": 0,
            "deleted_segments_count": 0,
            "deleted_memories_count": 0,
            "failed_ids": [],
        }

    deleted_sessions = 0
    deleted_segments = 0
    deleted_memories = 0
    failed_ids = []

    all_segments = [seg for seg in await store.all_docs("transcript_segments") if seg.get("workspace_id", "local-dev") == ws_id]
    all_memories = [m for m in await store.all_docs("memories") if m.get("workspace_id", "local-dev") == ws_id]

    for sid in target_ids:
        session = await store.get_doc("sessions", sid)
        if not session or session.get("workspace_id", "local-dev") != ws_id:
            failed_ids.append(sid)
            continue

        await store.delete_doc("sessions", sid)
        deleted_sessions += 1

        for seg in all_segments:
            if seg.get("session_id") == sid:
                await store.delete_doc("transcript_segments", seg["id"])
                deleted_segments += 1

        for m in all_memories:
            if m.get("session_id") == sid:
                await store.delete_doc("memories", m["id"])
                deleted_memories += 1

    await store.save_doc("audit_events", {
        "id": str(uuid4()),
        "action": "sessions_bulk_deleted",
        "entity_type": "session",
        "timestamp": store.utc_now(),
        "metadata": {
            "deleted_sessions_count": deleted_sessions,
            "deleted_segments_count": deleted_segments,
            "deleted_memories_count": deleted_memories,
        }
    })

    return {
        "success": True,
        "deleted_sessions_count": deleted_sessions,
        "deleted_segments_count": deleted_segments,
        "deleted_memories_count": deleted_memories,
        "failed_ids": failed_ids,
    }


# ---------------------------------------------------------------------------
# Search status
# ---------------------------------------------------------------------------

@app.get("/api/search/status")
async def search_status():
    if store._mongo is not None and settings.gemini_api_key:
        return {
            "mode": "vector_search",
            "embedding_model": settings.gemini_embedding_model,
            "dimensions": settings.embedding_dimensions,
            "index_name": "approved_memory_vector",
            "note": "MongoDB Atlas Vector Search active with Gemini embeddings"
        }
    if settings.gemini_api_key:
        return {"mode": "keyword_fallback", "embedding_model": settings.gemini_embedding_model, "note": "Local storage in use; keyword fallback active"}
    return {"mode": "keyword_fallback", "embedding_model": None, "note": "GEMINI_API_KEY not configured"}


# ---------------------------------------------------------------------------
# Settings
# ---------------------------------------------------------------------------

@app.get("/api/settings")
async def settings_get(current_user: dict = Depends(get_current_user)):
    ws_id = current_user.get("workspace_id", "local-dev")
    docs = await store.all_docs("workspace_settings")
    ws_settings = next((d for d in docs if d.get("workspace_id", "local-dev") == ws_id), {})
    return {
        "face_match_threshold": ws_settings.get("face_match_threshold", settings.face_match_threshold),
        "face_ambiguity_margin": ws_settings.get("face_ambiguity_margin", settings.face_ambiguity_margin),
        "face_stable_match_frames": ws_settings.get("face_stable_match_frames", settings.face_stable_match_frames),
        "face_match_cooldown_ms": ws_settings.get("face_match_cooldown_ms", settings.face_match_cooldown_ms),
        "live_session_max_minutes": ws_settings.get("live_session_max_minutes", settings.live_session_max_minutes),
        "max_audio_upload_mb": ws_settings.get("max_audio_upload_mb", settings.max_audio_upload_mb),
        "save_full_transcript_by_default": ws_settings.get("save_full_transcript_by_default", False),
        "preferred_language": ws_settings.get("preferred_language", "auto"),
        "gemini_configured": bool(settings.gemini_api_key),
        "demo_mode": settings.demo_mode,
    }


@app.patch("/api/settings")
async def settings_update(body: SettingsInput, current_user: dict = Depends(get_current_user)):
    ws_id = current_user.get("workspace_id", "local-dev")
    updates = body.model_dump(exclude_none=True)
    if not updates:
        raise _error("NO_FIELDS", "At least one setting must be provided", 422)
    docs = await store.all_docs("workspace_settings")
    ws_settings = next((d for d in docs if d.get("workspace_id", "local-dev") == ws_id), None)
    if not ws_settings:
        ws_settings = {"id": str(uuid4()), "workspace_id": ws_id}
    ws_settings.update(updates)
    ws_settings["updated_at"] = store.utc_now()
    await store.save_doc("workspace_settings", ws_settings)
    return await settings_get(current_user=current_user)


# ---------------------------------------------------------------------------
# Privacy & Audit
# ---------------------------------------------------------------------------

@app.get("/api/privacy/export")
async def privacy_export(current_user: dict = Depends(get_current_user)):
    """Export complete non-biometric workspace data for user privacy."""
    ws_id = current_user.get("workspace_id", "local-dev")
    people = [
        {k: v for k, v in p.items() if k != "face_templates"}
        for p in await store.all_docs("people")
        if not p.get("deleted_at") and p.get("workspace_id", "local-dev") == ws_id
    ]
    memories = [m for m in await store.all_docs("memories") if not m.get("deleted_at") and m.get("workspace_id", "local-dev") == ws_id]
    sessions = [s for s in await store.all_docs("sessions") if s.get("workspace_id", "local-dev") == ws_id]
    session_ids = {s["id"] for s in sessions}
    segments = [seg for seg in await store.all_docs("transcript_segments") if seg.get("session_id") in session_ids]
    audit_events = [a for a in await store.all_docs("audit_events") if a.get("workspace_id", "local-dev") == ws_id]
    settings_docs = [s for s in await store.all_docs("workspace_settings") if s.get("workspace_id", "local-dev") == ws_id]
    
    return {
        "exported_at": store.utc_now(),
        "workspace_id": ws_id,
        "counts": {
            "people": len(people),
            "memories": len(memories),
            "sessions": len(sessions),
            "transcript_segments": len(segments),
            "audit_events": len(audit_events),
        },
        "people": people,
        "memories": memories,
        "sessions": sessions,
        "transcript_segments": segments,
        "audit_events": audit_events,
        "workspace_settings": settings_docs,
    }


@app.get("/api/audit-events")
async def audit_events_list(limit: int = 50, current_user: dict = Depends(get_current_user)):
    ws_id = current_user.get("workspace_id", "local-dev")
    events = [e for e in await store.all_docs("audit_events") if e.get("workspace_id", "local-dev") == ws_id]
    events.sort(key=lambda e: e.get("timestamp", ""), reverse=True)
    return events[:limit]


@app.delete("/api/privacy/memories")
async def privacy_delete_all_memories(body: PrivacyDeleteInput, current_user: dict = Depends(get_current_user)):
    if not body.confirm:
        raise _error("CONFIRMATION_REQUIRED", "Set confirm=true to delete ALL memories in this workspace", 400)
    ws_id = current_user.get("workspace_id", "local-dev")
    all_memories = await store.all_docs("memories")
    count = 0
    for m in all_memories:
        if m.get("workspace_id", "local-dev") == ws_id:
            await store.delete_doc("memories", m["id"])
            count += 1
    await store.save_doc("audit_events", {
        "id": str(uuid4()),
        "action": "purged_all",
        "entity_type": "memories",
        "entity_id": "all",
        "workspace_id": ws_id,
        "timestamp": store.utc_now(),
        "metadata": {"deleted_count": count}
    })
    return {"deleted": True, "count": count}


@app.websocket("/ws/transcription")
async def transcription_ws(websocket: WebSocket):
    await websocket.accept()
    origin = (websocket.headers.get("origin") or "").rstrip("/")
    allowed = (
        not origin
        or origin in [o.rstrip("/") for o in cors_origins]
        or origin == settings.web_origin.rstrip("/")
        or bool(re.match(r"^https://.*\.vercel\.app$", origin))
    )
    if not allowed:
        await websocket.send_json({"type": "error", "code": "ORIGIN_NOT_ALLOWED", "message": "This browser origin is not allowed to start transcription."})
        await websocket.close(code=1008)
        return
    if not settings.gemini_api_key:
        await websocket.send_json({"type": "error", "code": "PROVIDER_UNAVAILABLE", "message": "Live transcription needs a GEMINI_API_KEY in the API environment. No audio was processed."})
        await websocket.close(code=1013)
        return
    try:
        start = await asyncio.wait_for(websocket.receive_json(), timeout=10)
        if start.get("type") != "start" or start.get("sample_rate") != 16000 or start.get("encoding") != "pcm_s16le" or start.get("channels") != 1:
            await websocket.send_json({"type": "error", "code": "INVALID_AUDIO_CONFIG", "message": "Use mono 16 kHz PCM audio."})
            await websocket.close(code=1008)
            return
        session_id = str(start.get("session_id", ""))
        session_record = next((row for row in await store.all_docs("sessions") if row.get("id") == session_id), None)
        if not session_record or session_record.get("status") != "active" or not session_record.get("recording_consent"):
            await websocket.send_json({"type": "error", "code": "SESSION_NOT_AUTHORIZED", "message": "An active, consented session is required."})
            await websocket.close(code=1008)
            return

        from google import genai
        from google.genai import types

        client = genai.Client(api_key=settings.gemini_api_key)
        config = types.LiveConnectConfig(
            response_modalities=["TEXT"],
            input_audio_transcription=types.AudioTranscriptionConfig(),
        )
        async with client.aio.live.connect(model=settings.gemini_live_transcription_model, config=config) as provider:
            await websocket.send_json({"type": "status", "status": "listening"})

            async def forward_transcriptions():
                async for response in provider.receive():
                    content = response.server_content
                    if not content:
                        continue
                    
                    # 1. Check input_transcription (Transcription object with text and finished)
                    inp = content.input_transcription
                    if inp and inp.text:
                        if inp.finished:
                            await websocket.send_json({
                                "type": "caption_final",
                                "segment_id": str(uuid4()),
                                "text": inp.text,
                                "received_at": store.utc_now()
                            })
                        else:
                            await websocket.send_json({
                                "type": "caption_interim",
                                "text": inp.text
                            })

                    # 2. Check model_turn (parts with text)
                    if content.model_turn and content.model_turn.parts:
                        for part in content.model_turn.parts:
                            if hasattr(part, "text") and part.text:
                                await websocket.send_json({
                                    "type": "caption_final",
                                    "segment_id": str(uuid4()),
                                    "text": part.text,
                                    "received_at": store.utc_now()
                                })

            receiver = asyncio.create_task(forward_transcriptions())
            started = asyncio.get_running_loop().time()
            last_sequence = -1
            try:
                while True:
                    if asyncio.get_running_loop().time() - started > settings.live_session_max_minutes * 60:
                        await websocket.send_json({"type": "error", "code": "SESSION_LIMIT", "message": "This session reached its configured time limit. Stop and start a new session to continue."})
                        break
                    event = await asyncio.wait_for(websocket.receive_json(), timeout=30)
                    if event.get("type") == "ping":
                        await websocket.send_json({"type": "pong", "timestamp": event.get("timestamp")})
                        continue
                    if event.get("type") == "stop":
                        await provider.send_realtime_input(audio_stream_end=True)
                        try:
                            await asyncio.wait_for(asyncio.shield(receiver), timeout=2)
                        except asyncio.TimeoutError:
                            pass
                        break
                    if event.get("type") != "audio_chunk":
                        await websocket.send_json({"type": "error", "code": "INVALID_EVENT", "message": "Unsupported transcription event."})
                        break
                    sequence = event.get("sequence")
                    if not isinstance(sequence, int) or sequence != last_sequence + 1:
                        await websocket.send_json({"type": "error", "code": "INVALID_SEQUENCE", "message": "Audio chunks must use consecutive sequence numbers."})
                        break
                    last_sequence = sequence
                    encoded = event.get("data_base64", "")
                    if not isinstance(encoded, str) or len(encoded) > 90000:
                        await websocket.send_json({"type": "error", "code": "CHUNK_TOO_LARGE", "message": "Audio chunk exceeds the allowed size."})
                        break
                    try:
                        audio_bytes = base64.b64decode(encoded, validate=True)
                    except (ValueError, base64.binascii.Error):
                        await websocket.send_json({"type": "error", "code": "INVALID_AUDIO", "message": "Audio chunk could not be decoded."})
                        break
                    if len(audio_bytes) > 64000:
                        await websocket.send_json({"type": "error", "code": "CHUNK_TOO_LARGE", "message": "Audio chunk exceeds the allowed size."})
                        break
                    await provider.send_realtime_input(audio=types.Blob(data=audio_bytes, mime_type="audio/pcm;rate=16000"))
            finally:
                receiver.cancel()
                await asyncio.gather(receiver, return_exceptions=True)
                await client.aio.aclose()
        await websocket.send_json({"type": "status", "status": "stopped"})
        await websocket.close()
    except asyncio.TimeoutError:
        await websocket.send_json({"type": "error", "code": "START_TIMEOUT", "message": "No session start event was received."})
        await websocket.close(code=1008)
    except Exception:
        # Do not expose provider internals, transcripts, audio, or keys in logs/messages.
        try:
            await websocket.send_json({"type": "error", "code": "PROVIDER_ERROR", "message": "Gemini could not complete this live transcription session. Final captions already received remain visible."})
            await websocket.close(code=1011)
        except Exception:
            pass
