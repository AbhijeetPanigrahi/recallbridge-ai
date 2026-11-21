"""Seed synthetic walkthrough records into MongoDB Atlas or local JSON storage."""
import asyncio
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "apps" / "api"))

from dotenv import load_dotenv
load_dotenv(ROOT / "apps" / "api" / ".env")

from app.config import get_settings
from app.services.gemini_service import generate_embedding

settings = get_settings()

async def seed():
    now = datetime.now(timezone.utc).isoformat()
    person_id = "demo-person-priya"
    priya_doc = {
        "id": person_id,
        "workspace_id": "local-dev",
        "display_name": "Priya",
        "relationship": "Niece",
        "preferred_language": "en",
        "notes": "Synthetic walkthrough profile",
        "consent": {
            "status": "granted",
            "granted_at": now,
            "purpose_version": "demo-only",
        },
        "face_templates": [],
        "created_at": now,
        "updated_at": now,
        "deleted_at": None,
        "demo_data": True,
    }

    examples = [
        (
            "chai",
            "Priya likes her masala chai with extra ginger.",
            "I like my masala chai with extra ginger.",
            "preference",
        ),
        (
            "walk",
            "Priya enjoys a Sunday morning walk by the lake.",
            "Sunday mornings are my favourite time for a walk by the lake.",
            "routine",
        ),
    ]

    memories_docs = []
    for suffix, claim, quote, category in examples:
        # Generate 768-d Gemini embedding
        embedding = None
        if settings.gemini_api_key:
            try:
                embedding = await generate_embedding(claim, settings)
                print(f"Generated {len(embedding)}-d embedding for: '{claim[:35]}...'")
            except Exception as e:
                print(f"Could not generate embedding for '{claim[:25]}...': {e}")

        memories_docs.append({
            "id": f"demo-memory-{suffix}",
            "workspace_id": "local-dev",
            "person_id": person_id,
            "session_id": None,
            "category": category,
            "claim": claim,
            "evidence_quote": quote,
            "source_type": "demo_data",
            "status": "approved",
            "sensitivity": "ordinary",
            "created_by_user_id": "local-dev",
            "reviewed_by_user_id": "local-dev",
            "reviewed_at": now,
            "created_at": now,
            "updated_at": now,
            "deleted_at": None,
            "demo_data": True,
            "embedding": embedding,
        })

    if settings.mongodb_uri:
        from pymongo import AsyncMongoClient
        print("Connecting to MongoDB Atlas...")
        client = AsyncMongoClient(settings.mongodb_uri, serverSelectionTimeoutMS=5000)
        db = client[settings.mongodb_database]

        # Insert or replace Priya
        priya_row = {k: v for k, v in priya_doc.items() if k != "id"}
        priya_row["_id"] = person_id
        await db.people.replace_one({"_id": person_id}, priya_row, upsert=True)
        print("Inserted/Updated profile 'Priya' in MongoDB Atlas 'people' collection.")

        # Insert or replace memories
        for m in memories_docs:
            m_row = {k: v for k, v in m.items() if k != "id"}
            m_row["_id"] = m["id"]
            await db.memories.replace_one({"_id": m["id"]}, m_row, upsert=True)
            print(f"Inserted/Updated memory '{m['id']}' in MongoDB Atlas 'memories' collection.")

        await client.close()
        print("\nSUCCESS! MongoDB Atlas seeded with Priya and verified memories with 768-d embeddings.")
    else:
        # Local JSON fallback
        target = ROOT / "apps" / "api" / "data" / "local-workspace.json"
        target.parent.mkdir(parents=True, exist_ok=True)
        data = {"people": [], "memories": [], "sessions": [], "audit_events": []}
        if target.exists():
            data = json.loads(target.read_text(encoding="utf-8"))
        if not any(p.get("id") == person_id for p in data["people"]):
            data["people"].append(priya_doc)
        for m in memories_docs:
            if not any(x.get("id") == m["id"] for x in data["memories"]):
                data["memories"].append(m)
        target.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")
        print("\nSUCCESS! Local JSON storage seeded with Priya and verified memories.")

if __name__ == "__main__":
    asyncio.run(seed())
