'use client';

import { use, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import Icon from '@/components/Icons';
import ConflictModal from '@/components/ConflictModal';
import AuthGate from '@/components/AuthGate';
import { useAuth } from '@/components/AuthProvider';
import {
  fetchSession,
  updateMemory,
  deleteSession,
  updateSessionSpeakerMappings,
  fetchPeople,
  checkMemoryConflict,
  resolveMemoryConflict,
  type Session,
  type Memory,
  type Person,
  type ConflictItem,
} from '@/lib/api';
import { useRouter } from 'next/navigation';

export default function SessionDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const router = useRouter();
  const resolvedParams = use(params);
  const sessionId = resolvedParams.id;
  const { user } = useAuth();

  const [session, setSession] = useState<Session | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [speakerMappings, setSpeakerMappings] = useState<Record<string, string | null>>({});
  const [savingMappings, setSavingMappings] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [resolvingConflict, setResolvingConflict] = useState(false);
  const [conflictModal, setConflictModal] = useState<{
    memory: Memory;
    conflicts: ConflictItem[];
  } | null>(null);

  const loadData = useCallback(async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [s, pList] = await Promise.all([
        fetchSession(sessionId),
        fetchPeople().catch(() => [] as Person[]),
      ]);
      setSession(s);
      setPeople(pList);
      setSpeakerMappings(s.speaker_mappings || {});
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load session');
    } finally {
      setLoading(false);
    }
  }, [sessionId, user]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleMappingChange = async (speakerId: string, personId: string | null) => {
    const updated = { ...speakerMappings, [speakerId]: personId };
    setSpeakerMappings(updated);
    setSavingMappings(true);
    try {
      await updateSessionSpeakerMappings(sessionId, updated);
      const personName = personId ? people.find((p) => p.id === personId)?.display_name || 'person' : 'Unidentified';
      setSuccessMsg(`Speaker ${speakerId} mapped to ${personName}. Attributions updated.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update speaker mapping');
    } finally {
      setSavingMappings(false);
    }
  };

  const handleUpdateMemoryStatus = async (m: Memory, status: 'approved' | 'rejected') => {
    try {
      if (status === 'approved' && m.person_id) {
        const conflictInfo = await checkMemoryConflict({
          proposed_memory_id: m.id,
          person_id: m.person_id,
        }).catch(() => null);

        if (conflictInfo?.has_conflicts && conflictInfo.conflicts.length > 0) {
          setConflictModal({ memory: m, conflicts: conflictInfo.conflicts });
          return;
        }
      }
      await updateMemory(m.id, { status });
      setSuccessMsg(status === 'approved' ? 'Fact saved to memories.' : 'Fact declined.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update memory status');
    }
  };

  const handleResolveSessionConflict = async (
    action: 'replace_existing' | 'keep_both' | 'reject_new',
    existingMemoryId?: string,
  ) => {
    if (!conflictModal) return;
    setResolvingConflict(true);
    try {
      await resolveMemoryConflict(
        conflictModal.memory.id,
        action,
        existingMemoryId,
        conflictModal.memory.person_id,
      );
      setConflictModal(null);
      setSuccessMsg(
        action === 'replace_existing'
          ? 'Updated! New memory saved and older fact archived in History.'
          : action === 'keep_both'
          ? 'Both memories saved and active.'
          : 'New memory declined.'
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not resolve conflict');
    } finally {
      setResolvingConflict(false);
    }
  };

  const handleDeleteSession = async () => {
    if (!window.confirm('Delete this session record, along with its stored transcript and linked memories?')) return;
    setDeleting(true);
    try {
      await deleteSession(sessionId);
      router.push('/sessions');
    } catch {
      setError('Could not delete session');
      setDeleting(false);
    }
  };

  return (
    <AuthGate
      title="Session Details"
      description="View conversation transcripts, verified speaker attributions, and facts extracted from this recorded session."
      icon="clock"
    >
      {loading ? (
        <div className="loading-line"><span /> Loading session details…</div>
      ) : !session ? (
        <div className="error-banner">
          <span>Session not found.</span>
          <Link href="/sessions">Back to sessions</Link>
        </div>
      ) : (
        <>
          <div className="page-toolbar">
        <div>
          <Link href="/sessions" style={{ textDecoration: 'none', color: 'var(--primary)', fontSize: 13, fontWeight: 600 }}>
            ← Back to all sessions
          </Link>
          <h2 style={{ marginTop: 8 }}>
            Session on {new Date(session.started_at).toLocaleDateString(undefined, {
              weekday: 'long',
              month: 'long',
              day: 'numeric',
              year: 'numeric',
            })}
          </h2>
          <p>
            Started at {new Date(session.started_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
            {session.ended_at && ` · Ended at ${new Date(session.ended_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`}
          </p>
        </div>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <span className="mode-pill">
            <span className={`status-dot ${session.status === 'active' ? 'ok' : 'muted-dot'}`} />
            {(session.status || (session.ended_at ? 'stopped' : 'active')).toUpperCase()}
          </span>
          <button
            type="button"
            className="subtle-danger"
            style={{ cursor: 'pointer', padding: '8px 14px', borderRadius: 'var(--radius-sm)', fontSize: 13 }}
            disabled={deleting}
            onClick={handleDeleteSession}
          >
            {deleting ? 'Deleting…' : 'Delete session'}
          </button>
        </div>
      </div>

      {error && (
        <div className="error-banner" role="alert">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')}>Dismiss</button>
        </div>
      )}

      {successMsg && (
        <div
          style={{
            background: 'var(--success-surface)',
            border: '1px solid var(--success-border)',
            color: 'var(--success)',
            borderRadius: 'var(--radius-md)',
            padding: '12px 16px',
            marginBottom: 20,
            fontSize: 13,
            fontWeight: 500,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <span>✓ {successMsg}</span>
          <button
            type="button"
            onClick={() => setSuccessMsg('')}
            style={{ border: 'none', background: 'none', color: 'inherit', textDecoration: 'underline', cursor: 'pointer' }}
          >
            Dismiss
          </button>
        </div>
      )}

      <div style={{ display: 'grid', gap: 20 }}>
        {/* Participants */}
        {session.participants && session.participants.length > 0 && (
          <section
            style={{
              background: 'var(--surface)',
              border: '1px solid var(--line)',
              borderRadius: 'var(--radius-lg)',
              padding: '18px 24px',
              boxShadow: 'var(--shadow-xs)',
            }}
          >
            <strong style={{ fontSize: 12, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: 0.6 }}>
              Participants Present
            </strong>
            <div style={{ display: 'flex', gap: 12, marginTop: 12, flexWrap: 'wrap' }}>
              {session.participants.map((p) => (
                <Link
                  key={p.id}
                  href={`/people/${p.id}`}
                  style={{
                    textDecoration: 'none',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    background: 'var(--primary-surface)',
                    border: '1px solid var(--primary-border)',
                    borderRadius: 'var(--radius-md)',
                    padding: '8px 14px',
                    fontSize: 13,
                    color: 'var(--primary)',
                    fontWeight: 600,
                    transition: 'all 0.15s ease',
                  }}
                >
                  <Icon name="people" size={16} />
                  <span>{p.display_name}</span>
                  {p.relationship && <small style={{ color: 'var(--text-muted)', fontWeight: 400 }}>({p.relationship})</small>}
                </Link>
              ))}
            </div>
          </section>
        )}

        {/* Speaker Identification & Voice Mapping Card */}
        <section
          style={{
            background: 'var(--surface)',
            border: '1px solid var(--line)',
            borderRadius: 'var(--radius-lg)',
            padding: 24,
            boxShadow: 'var(--shadow-xs)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
            <div>
              <h3 style={{ margin: 0, fontSize: 16 }}>Speaker Attribution & Voice Mapping</h3>
              <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--text-muted)' }}>
                Associate conversational voices with enrolled people. Mappings automatically update transcript turns and candidate memory attributions.
              </p>
            </div>
            {savingMappings && (
              <span style={{ fontSize: 12, color: 'var(--primary)', fontWeight: 600 }}>Saving changes…</span>
            )}
          </div>

          <div style={{ display: 'grid', gap: 12, marginTop: 16 }}>
            {(session.speakers && session.speakers.length > 0 ? session.speakers : ['Speaker 1']).map((spk) => {
              const mappedPersonId = speakerMappings[spk] ?? session.speaker_mappings?.[spk] ?? null;
              const mappedPerson = people.find((p) => p.id === mappedPersonId);

              return (
                <div
                  key={spk}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    background: 'var(--canvas)',
                    border: '1px solid var(--line)',
                    borderRadius: 'var(--radius-md)',
                    padding: '12px 16px',
                    flexWrap: 'wrap',
                    gap: 12,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <span
                      style={{
                        fontSize: 12,
                        fontWeight: 700,
                        padding: '4px 10px',
                        borderRadius: 'var(--radius-sm)',
                        background: mappedPerson ? 'var(--primary-surface)' : 'var(--line)',
                        color: mappedPerson ? 'var(--primary)' : 'var(--text-secondary)',
                      }}
                    >
                      {spk}
                    </span>
                    <span style={{ fontSize: 14, color: 'var(--text-primary)', fontWeight: mappedPerson ? 600 : 400 }}>
                      {mappedPerson ? `→ ${mappedPerson.display_name}` : '→ Unidentified / Personal'}
                    </span>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <label htmlFor={`map-speaker-${spk}`} style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 500 }}>
                      Assign voice:
                    </label>
                    <select
                      id={`map-speaker-${spk}`}
                      value={mappedPersonId || ''}
                      disabled={savingMappings}
                      onChange={(e) => void handleMappingChange(spk, e.target.value || null)}
                      style={{
                        fontSize: 13,
                        padding: '6px 12px',
                        borderRadius: 'var(--radius-sm)',
                        border: '1px solid var(--line)',
                        background: 'var(--surface)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <option value="">Leave Unidentified / Personal</option>
                      {people.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.display_name} {p.relationship ? `(${p.relationship})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Session Summary Card */}
        <section
          style={{
            background: 'var(--surface)',
            border: '1px solid var(--line)',
            borderRadius: 'var(--radius-lg)',
            padding: 24,
            boxShadow: 'var(--shadow-xs)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
            <h3 style={{ margin: 0, fontSize: 16 }}>Conversation Summary</h3>
            <span
              style={{
                fontSize: 12,
                background: session.summary_status === 'completed' ? 'var(--success-surface)' : 'var(--canvas)',
                color: session.summary_status === 'completed' ? 'var(--success)' : 'var(--text-muted)',
                border: `1px solid ${session.summary_status === 'completed' ? 'var(--success-border)' : 'var(--line)'}`,
                padding: '4px 10px',
                borderRadius: 'var(--radius-full)',
                fontWeight: 650,
              }}
            >
              Status: {session.summary_status}
            </span>
          </div>

          <div
            style={{
              background: session.summary ? 'var(--canvas)' : 'var(--surface)',
              border: '1px solid var(--line)',
              borderRadius: 'var(--radius-md)',
              padding: 18,
              fontSize: 14,
              lineHeight: 1.65,
              color: session.summary ? 'var(--text-primary)' : 'var(--text-muted)',
            }}
          >
            {session.summary || 'No summary was requested or saved for this session.'}
          </div>
        </section>

        {/* Extracted Memories */}
        <section
          style={{
            background: 'var(--surface)',
            border: '1px solid var(--line)',
            borderRadius: 'var(--radius-lg)',
            padding: 24,
            boxShadow: 'var(--shadow-xs)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
            <div>
              <h3 style={{ margin: 0, fontSize: 16 }}>Extracted Candidate Memories</h3>
              <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--text-muted)' }}>
                Facts proposed by Gemini and linked to this conversation session.
              </p>
            </div>
            <span style={{ fontSize: 13, color: 'var(--text-secondary)', fontWeight: 600 }}>
              {session.memories?.length ?? 0} {session.memories?.length === 1 ? 'fact' : 'facts'}
            </span>
          </div>

          <div style={{ display: 'grid', gap: 12 }}>
            {session.memories && session.memories.length > 0 ? (
              session.memories.map((m: Memory) => (
                <div
                  key={m.id}
                  style={{
                    background: 'var(--canvas)',
                    border: '1px solid var(--line)',
                    borderRadius: 'var(--radius-md)',
                    padding: 16,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 8 }}>
                    <div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 6, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', letterSpacing: 0.5, fontWeight: 600 }}>
                        <span>{m.person_name ? `For ${m.person_name}` : 'Personal note'} · {m.category}</span>
                        {m.speaker_id && (
                          <span
                            style={{
                              padding: '2px 8px',
                              borderRadius: 'var(--radius-sm)',
                              background: m.person_id ? 'var(--primary-surface)' : 'var(--line)',
                              color: m.person_id ? 'var(--primary)' : 'var(--text-secondary)',
                              fontWeight: 650,
                            }}
                          >
                            Spoken by: {m.speaker_id}
                          </span>
                        )}
                      </div>
                      <strong style={{ fontSize: 14, color: 'var(--text-primary)', lineHeight: 1.5 }}>{m.claim}</strong>
                    </div>

                    <span
                      style={{
                        fontSize: 11,
                        padding: '3px 10px',
                        borderRadius: 'var(--radius-full)',
                        fontWeight: 700,
                        letterSpacing: 0.4,
                        background:
                          m.status === 'approved'
                            ? 'var(--success-surface)'
                            : m.status === 'rejected'
                            ? 'var(--danger-surface)'
                            : 'var(--butter)',
                        color:
                          m.status === 'approved'
                            ? 'var(--success)'
                            : m.status === 'rejected'
                            ? 'var(--danger)'
                            : 'var(--butter-text)',
                        border: `1px solid ${
                          m.status === 'approved'
                            ? 'var(--success-border)'
                            : m.status === 'rejected'
                            ? 'var(--danger-border)'
                            : 'transparent'
                        }`,
                      }}
                    >
                      {m.status.toUpperCase()}
                    </span>
                  </div>

                  {m.evidence_quote && (
                    <div
                      style={{
                        marginTop: 10,
                        padding: '10px 14px',
                        background: 'var(--surface)',
                        borderLeft: '3px solid var(--primary)',
                        borderRadius: '0 var(--radius-sm) var(--radius-sm) 0',
                        fontSize: 13,
                        color: 'var(--text-secondary)',
                        fontStyle: 'italic',
                      }}
                    >
                      Evidence quote: &ldquo;{m.evidence_quote}&rdquo;
                    </div>
                  )}

                  {m.status === 'proposed' && (
                    <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
                      <button
                        type="button"
                        className="approve-button"
                        style={{ fontSize: 13, padding: '6px 14px' }}
                        onClick={() => void handleUpdateMemoryStatus(m, 'approved')}
                      >
                        <Icon name="check" size={14} /> Approve fact
                      </button>
                      <button
                        type="button"
                        className="reject-button"
                        style={{ fontSize: 13, padding: '6px 14px' }}
                        onClick={() => void handleUpdateMemoryStatus(m, 'rejected')}
                      >
                        Reject
                      </button>
                    </div>
                  )}
                </div>
              ))
            ) : (
              <div className="quiet-empty" style={{ fontSize: 13, textAlign: 'center', padding: 24, color: 'var(--text-muted)' }}>
                No candidate facts were extracted from this session.
              </div>
            )}
          </div>
        </section>

        {/* Spoken Transcript Segments */}
        <section
          style={{
            background: 'var(--surface)',
            border: '1px solid var(--line)',
            borderRadius: 'var(--radius-lg)',
            padding: 24,
            boxShadow: 'var(--shadow-xs)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
            <div>
              <h3 style={{ margin: 0, fontSize: 16 }}>Full Spoken Transcript</h3>
              <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--text-muted)' }}>
                Line-by-line speech captured during the live session.
              </p>
            </div>
            <span style={{ fontSize: 13, color: 'var(--text-secondary)', fontWeight: 600 }}>
              {session.transcript_segments?.length ?? 0} segments
            </span>
          </div>

          <div
            style={{
              maxHeight: 360,
              overflow: 'auto',
              border: '1px solid var(--line)',
              borderRadius: 'var(--radius-md)',
              background: 'var(--canvas)',
              padding: '14px 18px',
            }}
          >
            {session.transcript_segments && session.transcript_segments.length > 0 ? (
              session.transcript_segments.map((seg, idx) => {
                const isMapped = Boolean(seg.speaker_label && seg.speaker_label !== seg.speaker_id);
                return (
                  <div
                    key={seg.id || idx}
                    style={{
                      padding: '10px 0',
                      borderBottom: idx < session.transcript_segments!.length - 1 ? '1px solid var(--line)' : 'none',
                      display: 'flex',
                      gap: 14,
                      fontSize: 13,
                      lineHeight: 1.6,
                      alignItems: 'baseline',
                    }}
                  >
                    <span style={{ color: 'var(--text-muted)', fontSize: 11, minWidth: 28, paddingTop: 1 }}>
                      #{idx + 1}
                    </span>
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 700,
                        padding: '3px 9px',
                        borderRadius: 'var(--radius-sm)',
                        whiteSpace: 'nowrap',
                        background: isMapped ? 'var(--primary-surface)' : 'var(--line)',
                        color: isMapped ? 'var(--primary)' : 'var(--text-secondary)',
                      }}
                    >
                      {seg.speaker_label || seg.speaker_id || 'Speaker 1'}
                    </span>
                    <div style={{ flex: 1, color: 'var(--text-primary)' }}>
                      {seg.text}
                    </div>
                  </div>
                );
              })
            ) : (
              <div style={{ color: 'var(--text-muted)', fontSize: 13, textAlign: 'center', padding: 24 }}>
                {session.transcript_saved
                  ? 'No transcript segments were recorded.'
                  : 'Transcript storage was not requested for this session. Spoken audio was processed in-flight only.'}
              </div>
            )}
          </div>
        </section>

        {/* Privacy & Storage Policy Card */}
        <section className="settings-card">
          <h3>Privacy & Storage Policy</h3>
          <div className="setting-line">
            <div>
              <b>Audio Recording Persistence</b>
              <small>Audio was streamed directly to Gemini Live and never persisted to local storage or cloud databases.</small>
            </div>
            <span className="toggle-off">Never stored</span>
          </div>
          <div className="setting-line">
            <div>
              <b>Transcript Persistence</b>
              <small>Transcripts are persisted only upon user consent and session finalization.</small>
            </div>
            <span className={session.transcript_saved ? 'toggle-on' : 'toggle-off'}>
              {session.transcript_saved ? 'Saved' : 'Discarded'}
            </span>
          </div>
        </section>
      </div>
      </>
      )}

      <ConflictModal
        open={Boolean(conflictModal)}
        personName={
          conflictModal?.memory.person_id
            ? people.find((p) => p.id === conflictModal.memory.person_id)?.display_name || 'this contact'
            : 'this contact'
        }
        newClaim={conflictModal?.memory.claim || ''}
        newCategory={conflictModal?.memory.category || 'other'}
        conflicts={conflictModal?.conflicts || []}
        busy={resolvingConflict}
        onReplaceOld={(existingId) => void handleResolveSessionConflict('replace_existing', existingId)}
        onKeepBoth={() => void handleResolveSessionConflict('keep_both')}
        onRejectOrCancel={() => void handleResolveSessionConflict('reject_new')}
        onClose={() => setConflictModal(null)}
      />
    </AuthGate>
  );
}
