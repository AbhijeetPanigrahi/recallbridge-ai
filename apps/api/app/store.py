import asyncio
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from pymongo import AsyncMongoClient

from .config import get_settings

settings = get_settings()
DATA_DIR = Path(__file__).resolve().parents[1] / "data"
DATA_FILE = DATA_DIR / "local-workspace.json"
LOCK = asyncio.Lock()
_mongo: AsyncMongoClient | None = None

COLLECTIONS = ("people", "memories", "sessions", "audit_events", "transcript_segments", "workspace_settings", "users")


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _blank() -> dict[str, list[dict[str, Any]]]:
    return {collection: [] for collection in COLLECTIONS}


async def connect() -> None:
    global _mongo
    if settings.app_env == "production" and not settings.mongodb_uri:
        raise RuntimeError("MONGODB_URI environment variable is required in production mode.")
    if settings.mongodb_uri:
        try:
            client = AsyncMongoClient(settings.mongodb_uri, serverSelectionTimeoutMS=4000)
            await client.admin.command("ping")
            _mongo = client
            db = _mongo[settings.mongodb_database]
            await db.people.create_index([("workspace_id", 1), ("deleted_at", 1), ("display_name", 1)])
            await db.memories.create_index([("workspace_id", 1), ("status", 1), ("deleted_at", 1), ("person_id", 1), ("created_at", -1)])
            await db.sessions.create_index([("workspace_id", 1), ("started_at", -1)])
            await db.audit_events.create_index([("workspace_id", 1), ("timestamp", -1)])
            return
        except Exception as exc:
            import logging
            logging.getLogger("uvicorn.error").warning(
                f"[MongoDB] Could not establish connection to MongoDB Atlas ({exc}). "
                "Please check Network Access in Atlas (allow IP 0.0.0.0/0). "
                "Falling back safely to local JSON storage."
            )
            _mongo = None

    DATA_DIR.mkdir(parents=True, exist_ok=True)
    if not DATA_FILE.exists():
        DATA_FILE.write_text(json.dumps(_blank(), indent=2), encoding="utf-8")


async def close() -> None:
    if _mongo:
        await _mongo.close()


async def get_doc(collection: str, doc_id: str) -> dict[str, Any] | None:
    """Efficient single-document lookup by id."""
    if collection not in COLLECTIONS:
        raise ValueError("Unknown collection")
    if _mongo:
        row = await _mongo[settings.mongodb_database][collection].find_one(
            {"_id": doc_id, "workspace_id": "local-dev"}
        )
        if row:
            row["id"] = str(row.pop("_id"))
        return row
    async with LOCK:
        data = json.loads(DATA_FILE.read_text(encoding="utf-8"))
        for row in data.get(collection, []):
            if row.get("id") == doc_id:
                return row
    return None


async def all_docs(collection: str) -> list[dict[str, Any]]:
    if collection not in COLLECTIONS:
        raise ValueError("Unknown collection")
    if _mongo:
        rows = await _mongo[settings.mongodb_database][collection].find({"workspace_id": "local-dev"}).to_list(length=1000)
        for row in rows:
            row["id"] = str(row.pop("_id"))
        return rows
    async with LOCK:
        data = json.loads(DATA_FILE.read_text(encoding="utf-8"))
        return data.get(collection, [])


async def save_doc(collection: str, doc: dict[str, Any]) -> dict[str, Any]:
    if collection not in COLLECTIONS:
        raise ValueError("Unknown collection")
    clean = {**doc, "workspace_id": "local-dev"}
    if _mongo:
        row = {k: v for k, v in clean.items() if k != "id"}
        row["_id"] = clean["id"]
        if clean.get("id"):
            await _mongo[settings.mongodb_database][collection].replace_one({"_id": clean["id"], "workspace_id": "local-dev"}, row, upsert=True)
            return clean
        result = await _mongo[settings.mongodb_database][collection].insert_one(row)
        clean["id"] = str(result.inserted_id)
        return clean
    async with LOCK:
        data = json.loads(DATA_FILE.read_text(encoding="utf-8"))
        rows = data.get(collection, [])
        found = False
        for idx, row in enumerate(rows):
            if row.get("id") == clean.get("id") and clean.get("id"):
                rows[idx] = clean
                found = True
                break
        if not found:
            rows.append(clean)
        data[collection] = rows
        DATA_FILE.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")
    return clean


async def delete_doc(collection: str, doc_id: str) -> bool:
    if _mongo:
        result = await _mongo[settings.mongodb_database][collection].delete_one({"_id": doc_id, "workspace_id": "local-dev"})
        return result.deleted_count > 0
    async with LOCK:
        data = json.loads(DATA_FILE.read_text(encoding="utf-8"))
        before = data.get(collection, [])
        data[collection] = [row for row in before if row.get("id") != doc_id]
        DATA_FILE.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")
        return len(before) != len(data[collection])
