const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:8000';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type Person = {
  id: string;
  display_name: string;
  relationship: string;
  preferred_language: string;
  notes: string;
  consent: { status: string; granted_at: string | null };
  face_templates: { model_id: string; model_version: string; descriptor?: number[]; descriptors?: number[][]; created_at: string }[];
  has_face_templates?: boolean;
  created_at: string;
  updated_at: string;
  demo_data?: boolean;
};

export type Memory = {
  id: string;
  claim: string;
  person_id: string | null;
  speaker_id?: string | null;
  person_name?: string | null;
  person_name_mentioned?: string | null;
  category: string;
  evidence_quote: string | null;
  source_type: string;
  status: 'proposed' | 'approved' | 'rejected';
  session_id: string | null;
  sensitivity: string;
  conflict_status?: 'none' | 'potential' | 'confirmed' | 'resolved';
  conflict_type?: 'contradiction' | 'supersedes' | 'temporary_event' | 'complementary' | 'uncertain' | null;
  conflicting_memory_ids?: string[];
  supersedes_memory_id?: string | null;
  superseded_by_memory_id?: string | null;
  created_at: string;
  updated_at: string;
  demo_data?: boolean;
};

export type ConflictItem = {
  existing_memory_id: string;
  existing_claim: string;
  existing_category: string;
  existing_date: string;
  relationship: 'contradiction' | 'supersedes' | 'temporary_event' | 'complementary' | 'uncertain';
  confidence: number;
  explanation: string;
};

export type ConflictCheckResponse = {
  has_conflicts: boolean;
  conflict_type: string | null;
  conflicts: ConflictItem[];
};

export type ConflictResolutionResponse = {
  resolved: boolean;
  action: 'replace_existing' | 'keep_both' | 'reject_new' | 'defer_review';
  memory: Memory;
  superseded_memory?: Memory;
};

export type TranscriptSegment = {
  id?: string;
  session_id?: string;
  text: string;
  speaker_id?: string;
  speaker_label?: string;
  start_ms?: number;
  end_ms?: number;
  index?: number;
};

export type Session = {
  id: string;
  participant_person_ids: string[];
  status: string;
  started_at: string;
  ended_at: string | null;
  summary: string | null;
  summary_status: string;
  transcript_saved: boolean;
  audio_saved: boolean;
  speakers?: string[];
  speaker_mappings?: Record<string, string | null>;
  participant_names?: string[];
  memory_count?: number;
  transcript_segment_count?: number;
  transcript_segments?: TranscriptSegment[];
  memories?: Memory[];
  participants?: { id: string; display_name: string; relationship?: string }[];
};

export type Health = {
  status: string;
  database: string;
  gemini: string;
  live_transcription: string;
  search: string;
  demo_mode: boolean;
};

export type WorkspaceSettings = {
  face_match_threshold: number;
  face_ambiguity_margin: number;
  face_stable_match_frames: number;
  face_match_cooldown_ms: number;
  live_session_max_minutes: number;
  max_audio_upload_mb: number;
  save_full_transcript_by_default: boolean;
  preferred_language: string;
  gemini_configured: boolean;
  demo_mode: boolean;
};

export type AuditEvent = {
  id: string;
  action: string;
  entity_type: string;
  entity_id: string;
  timestamp: string;
  metadata?: Record<string, unknown>;
};

export type SearchSessionResult = {
  id: string;
  summary: string;
  started_at: string;
  participant_names: string[];
  match_method: string;
};

export type MemorySearchResult = {
  mode: string;
  results: Memory[];
  session_results?: SearchSessionResult[];
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function handleResponse<T>(response: Response): Promise<T> {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && typeof window !== 'undefined') {
      setAuthToken(null);
    }
    const message =
      typeof data.detail === 'string'
        ? data.detail
        : data.detail?.message ?? `Request failed (${response.status})`;
    throw new Error(message);
  }
  return data as T;
}

const TOKEN_STORAGE_KEY = 'recallbridge_auth_token';
const USER_CACHE_KEY = 'recallbridge_auth_user';

export function getAuthToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setAuthToken(token: string | null) {
  if (typeof window === 'undefined') return;
  if (token) {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    localStorage.removeItem(USER_CACHE_KEY);
  }
}

export function getCachedUser(): AuthUser | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(USER_CACHE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function setCachedUser(user: AuthUser | null) {
  if (typeof window === 'undefined') return;
  if (user) {
    localStorage.setItem(USER_CACHE_KEY, JSON.stringify(user));
  } else {
    localStorage.removeItem(USER_CACHE_KEY);
  }
}

export function getAuthHeaders(): Record<string, string> {
  const token = getAuthToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function jsonRequest<T>(
  path: string,
  method: string,
  body?: unknown,
): Promise<T> {
  const headers: Record<string, string> = {
    ...getAuthHeaders(),
  };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return handleResponse<T>(response);
}

// ---------------------------------------------------------------------------
// Health
// ---------------------------------------------------------------------------

export type AuthUser = {
  id: string;
  email: string;
  name: string;
  avatar_url?: string;
  role: 'primary_user' | 'caregiver';
  workspace_id: string;
  created_at: string;
  updated_at: string;
};

export type AuthResponse = {
  access_token: string;
  token_type: string;
  user: AuthUser;
};

export async function loginWithGoogle(idToken: string, role: string = 'primary_user'): Promise<AuthResponse> {
  const resp = await jsonRequest<AuthResponse>('/api/auth/google', 'POST', { id_token: idToken, role });
  setAuthToken(resp.access_token);
  setCachedUser(resp.user);
  return resp;
}

export async function loginWithDemo(role: 'primary_user' | 'caregiver' = 'primary_user', name = 'Demo User', email = 'demo@recallbridge.local'): Promise<AuthResponse> {
  const resp = await jsonRequest<AuthResponse>('/api/auth/demo', 'POST', { name, email, role });
  setAuthToken(resp.access_token);
  setCachedUser(resp.user);
  return resp;
}

export async function fetchCurrentUser(): Promise<AuthUser> {
  const u = await jsonRequest<AuthUser>('/api/auth/me', 'GET');
  setCachedUser(u);
  return u;
}

export async function switchUserRole(role: 'primary_user' | 'caregiver'): Promise<AuthResponse> {
  const resp = await jsonRequest<AuthResponse>('/api/auth/role', 'PATCH', { role });
  setAuthToken(resp.access_token);
  setCachedUser(resp.user);
  return resp;
}

export function logout(): void {
  setAuthToken(null);
  setCachedUser(null);
}

export async function fetchHealth(): Promise<Health> {
  return jsonRequest<Health>('/api/health', 'GET');
}

// ---------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------

export async function fetchPeople(): Promise<Person[]> {
  return jsonRequest<Person[]>('/api/people', 'GET');
}

export async function fetchPerson(id: string): Promise<Person> {
  return jsonRequest<Person>(`/api/people/${id}`, 'GET');
}

export async function createPerson(data: {
  display_name: string;
  relationship?: string;
  preferred_language?: string;
  notes?: string;
  consent_granted?: boolean;
}): Promise<Person> {
  return jsonRequest<Person>('/api/people', 'POST', data);
}

export async function updatePerson(
  id: string,
  data: Partial<Pick<Person, 'display_name' | 'relationship' | 'preferred_language' | 'notes'>>,
): Promise<Person> {
  return jsonRequest<Person>(`/api/people/${id}`, 'PATCH', data);
}

export async function deletePerson(id: string): Promise<void> {
  const response = await fetch(`${API_BASE}/api/people/${id}`, {
    method: 'DELETE',
    headers: getAuthHeaders(),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.detail?.message ?? 'Could not delete this person.');
  }
}

export type BulkDeleteResult = {
  success: boolean;
  deleted_people_count?: number;
  deleted_memories_count?: number;
  deleted_sessions_count?: number;
  deleted_segments_count?: number;
  redacted_sessions_count?: number;
  deleted_count?: number;
  failed_ids?: string[];
};

export async function bulkDeletePeople(data: {
  person_ids?: string[];
  delete_all?: boolean;
  confirm?: boolean;
}): Promise<BulkDeleteResult> {
  return jsonRequest<BulkDeleteResult>('/api/people/bulk-delete', 'POST', data);
}

export async function bulkDeleteMemories(data: {
  memory_ids?: string[];
  delete_all?: boolean;
  status?: string;
  confirm?: boolean;
}): Promise<BulkDeleteResult> {
  return jsonRequest<BulkDeleteResult>('/api/memories/bulk-delete', 'POST', data);
}

export async function bulkDeleteSessions(data: {
  session_ids?: string[];
  delete_all?: boolean;
  confirm?: boolean;
}): Promise<BulkDeleteResult> {
  return jsonRequest<BulkDeleteResult>('/api/sessions/bulk-delete', 'POST', data);
}

export async function revokeConsent(id: string): Promise<void> {
  await jsonRequest<unknown>(`/api/people/${id}/revoke-consent`, 'POST', {});
}

// ---------------------------------------------------------------------------
// Face templates
// ---------------------------------------------------------------------------

export async function saveFaceTemplates(
  personId: string,
  data: { model_id: string; model_version: string; descriptors: number[][] },
): Promise<void> {
  await jsonRequest<unknown>(`/api/people/${personId}/face-templates`, 'POST', data);
}

export async function deleteFaceTemplates(personId: string): Promise<void> {
  const response = await fetch(`${API_BASE}/api/people/${personId}/face-templates`, {
    method: 'DELETE',
    headers: getAuthHeaders(),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.detail?.message ?? 'Could not delete face templates.');
  }
}

export async function fetchFaceTemplates(): Promise<{
  templates: {
    person_id: string;
    display_name?: string;
    model_id: string;
    model_version: string;
    descriptors?: number[][];
    descriptor?: number[];
  }[];
}> {
  return jsonRequest('/api/face-templates', 'GET');
}

// ---------------------------------------------------------------------------
// Memories (person context)
// ---------------------------------------------------------------------------

export async function fetchPersonContext(personId: string): Promise<{
  person_id: string;
  display_name: string;
  relationship?: string;
  facts: Memory[];
  superseded_facts?: Memory[];
  recent_sessions: {
    id: string;
    started_at: string;
    summary: string | null;
    summary_status: string;
  }[];
}> {
  return jsonRequest(`/api/people/${personId}/context`, 'GET');
}

// ---------------------------------------------------------------------------
// Memories
// ---------------------------------------------------------------------------

export async function fetchMemories(
  status?: string,
  personId?: string,
  category?: string,
): Promise<Memory[]> {
  const params = new URLSearchParams();
  if (status) params.set('status', status);
  if (personId) params.set('person_id', personId);
  if (category) params.set('category', category);
  const qs = params.toString();
  return jsonRequest<Memory[]>(`/api/memories${qs ? `?${qs}` : ''}`, 'GET');
}

export async function fetchMemory(id: string): Promise<Memory> {
  return jsonRequest<Memory>(`/api/memories/${id}`, 'GET');
}

export async function createMemory(data: {
  claim: string;
  person_id?: string | null;
  category?: string;
  source_type?: string;
  status?: string;
}): Promise<Memory> {
  return jsonRequest<Memory>('/api/memories', 'POST', data);
}

export async function updateMemory(
  id: string,
  data: { status?: string; claim?: string; category?: string; person_id?: string | null },
): Promise<Memory> {
  return jsonRequest<Memory>(`/api/memories/${id}`, 'PATCH', data);
}

export async function checkMemoryConflict(data: {
  proposed_memory_id?: string;
  claim?: string;
  category?: string;
  person_id?: string | null;
}): Promise<ConflictCheckResponse> {
  return jsonRequest<ConflictCheckResponse>('/api/memories/check-conflict', 'POST', data);
}

export async function resolveMemoryConflict(
  memoryId: string,
  action: 'replace_existing' | 'keep_both' | 'reject_new' | 'defer_review',
  existingMemoryId?: string,
  personId?: string | null,
): Promise<ConflictResolutionResponse> {
  return jsonRequest<ConflictResolutionResponse>(`/api/memories/${memoryId}/resolve-conflict`, 'POST', {
    action,
    existing_memory_id: existingMemoryId,
    person_id: personId,
  });
}

export async function deleteMemory(id: string): Promise<void> {
  const response = await fetch(`${API_BASE}/api/memories/${id}`, {
    method: 'DELETE',
    headers: getAuthHeaders(),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.detail?.message ?? 'Could not delete this memory.');
  }
}

export async function searchMemories(
  query: string,
  personId?: string,
  category?: string,
): Promise<MemorySearchResult> {
  const body: Record<string, string> = { query };
  if (personId) body.person_id = personId;
  if (category) body.category = category;
  return jsonRequest<MemorySearchResult>('/api/memories/search', 'POST', body);
}

// ---------------------------------------------------------------------------
// Sessions
// ---------------------------------------------------------------------------

export async function fetchSessions(): Promise<Session[]> {
  return jsonRequest<Session[]>('/api/sessions', 'GET');
}

export async function fetchSession(id: string): Promise<Session> {
  return jsonRequest<Session>(`/api/sessions/${id}`, 'GET');
}

export async function createSession(data: {
  participant_person_ids?: string[];
  recording_consent?: boolean;
  transcript_saved?: boolean;
}): Promise<Session> {
  return jsonRequest<Session>('/api/sessions', 'POST', data);
}

export async function stopSession(id: string): Promise<void> {
  await jsonRequest<unknown>(`/api/sessions/${id}/stop`, 'POST');
}

export async function finalizeSession(
  id: string,
  data: {
    transcript_segments: { text: string; speaker_id?: string; speaker_label?: string; start_ms?: number; end_ms?: number }[];
    participant_person_ids?: string[];
    save_transcript?: boolean;
    speaker_mappings?: Record<string, string | null>;
  },
): Promise<{
  session_id: string;
  summary: string;
  speakers?: string[];
  speaker_mappings?: Record<string, string | null>;
  proposed_memories: Memory[];
  transcript_segments?: TranscriptSegment[];
  transcript_saved: boolean;
  verified_count: number;
  skipped_count: number;
}> {
  return jsonRequest(`/api/sessions/${id}/finalize`, 'POST', data);
}

export async function updateSessionSpeakerMappings(
  sessionId: string,
  speakerMappings: Record<string, string | null>
): Promise<{
  session_id: string;
  speaker_mappings: Record<string, string | null>;
  participant_person_ids: string[];
  updated_memories?: Memory[];
}> {
  return jsonRequest(`/api/sessions/${sessionId}/speaker-mappings`, 'PATCH', {
    speaker_mappings: speakerMappings,
  });
}

export async function deleteSession(id: string): Promise<void> {
  const response = await fetch(`${API_BASE}/api/sessions/${id}`, {
    method: 'DELETE',
    headers: getAuthHeaders(),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.detail?.message ?? 'Could not delete this session.');
  }
}

// ---------------------------------------------------------------------------
// Search status
// ---------------------------------------------------------------------------

export async function fetchSearchStatus(): Promise<{ mode: string }> {
  return jsonRequest('/api/search/status', 'GET');
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export async function fetchSettings(): Promise<WorkspaceSettings> {
  return jsonRequest<WorkspaceSettings>('/api/settings', 'GET');
}

export async function updateSettings(data: Partial<WorkspaceSettings>): Promise<WorkspaceSettings> {
  return jsonRequest<WorkspaceSettings>('/api/settings', 'PATCH', data);
}

// ---------------------------------------------------------------------------
// Privacy & Audit
// ---------------------------------------------------------------------------

export async function exportPrivacyData(): Promise<{
  exported_at: string;
  workspace_id: string;
  counts: Record<string, number>;
  people: unknown[];
  memories: unknown[];
  sessions: unknown[];
  transcript_segments: unknown[];
  audit_events: unknown[];
  workspace_settings: unknown[];
}> {
  return jsonRequest('/api/privacy/export', 'GET');
}

export async function fetchAuditEvents(limit = 50): Promise<AuditEvent[]> {
  return jsonRequest<AuditEvent[]>(`/api/audit-events?limit=${limit}`, 'GET');
}

export async function purgeAllMemories(): Promise<{ deleted: boolean }> {
  return jsonRequest<{ deleted: boolean }>('/api/privacy/memories', 'DELETE', { confirm: true });
}
