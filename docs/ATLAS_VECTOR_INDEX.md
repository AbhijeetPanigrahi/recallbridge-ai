# Atlas Vector Search index

The API currently uses keyword fallback. Vector search is **not yet connected**. This index describes the intended next step for approved-only retrieval.

Create a Search index on the `memories` collection named `approved_memory_vector` using the Atlas JSON editor:

```json
{
  "fields": [
    { "type": "vector", "path": "embedding", "numDimensions": 768, "similarity": "cosine" },
    { "type": "filter", "path": "workspace_id" },
    { "type": "filter", "path": "status" },
    { "type": "filter", "path": "person_id" },
    { "type": "filter", "path": "deleted_at" }
  ]
}
```

`gemini-embedding-001` supports flexible output dimensions; Google recommends 768, 1536, or 3072. Use 768 here and set `EMBEDDING_DIMENSIONS=768`. Do not create embeddings for proposed/rejected memories. Before enabling vector retrieval, pre-filter workspace, approved status, person (when selected), and non-deleted state, then recheck those fields in API code.

Index setup is not enough to activate semantic search: embedding generation, query embedding, and vector aggregation still need implementation.
