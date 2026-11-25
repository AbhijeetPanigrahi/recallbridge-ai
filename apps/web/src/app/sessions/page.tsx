'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import Icon from '@/components/Icons';
import InfoTooltip from '@/components/InfoTooltip';
import AuthGate from '@/components/AuthGate';
import { useAuth } from '@/components/AuthProvider';
import { fetchSessions, deleteSession, bulkDeleteSessions, type Session } from '@/lib/api';

export default function SessionsPage() {
  const { user } = useAuth();
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [filterWithSummary, setFilterWithSummary] = useState(false);

  // Bulk deletion state
  const [selectedSessionIds, setSelectedSessionIds] = useState<Set<string>>(new Set());
  const [bulkConfirmModal, setBulkConfirmModal] = useState<{ open: boolean; isAll: boolean; count: number } | null>(null);
  const [busyDeleting, setBusyDeleting] = useState(false);
  const [confirmText, setConfirmText] = useState('');

  const loadSessions = useCallback(async () => {
    if (!user) {
      setSessions([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const data = await fetchSessions();
      setSessions(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load sessions');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  const toggleSelectSession = (id: string) => {
    setSelectedSessionIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectAll = (list: Session[]) => {
    if (selectedSessionIds.size === list.length) {
      setSelectedSessionIds(new Set());
    } else {
      setSelectedSessionIds(new Set(list.map((s) => s.id)));
    }
  };

  const handleClearSelection = () => {
    setSelectedSessionIds(new Set());
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm('Delete this session record, along with its transcript segments and linked memories?')) return;
    try {
      await deleteSession(id);
      setSelectedSessionIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      setSuccessMsg('Session deleted along with its transcripts and session memories.');
      await loadSessions();
    } catch {
      setError('Could not delete session');
    }
  };

  const handleExecuteBulkDelete = async () => {
    if (!bulkConfirmModal) return;
    setBusyDeleting(true);
    setError('');
    try {
      const res = await bulkDeleteSessions({
        session_ids: bulkConfirmModal.isAll ? undefined : Array.from(selectedSessionIds),
        delete_all: bulkConfirmModal.isAll,
        confirm: true,
      });
      setSelectedSessionIds(new Set());
      setBulkConfirmModal(null);
      setConfirmText('');
      setSuccessMsg(
        `Successfully deleted ${res.deleted_sessions_count ?? 0} session(s), ` +
        `${res.deleted_segments_count ?? 0} transcript segment(s), ` +
        `and ${res.deleted_memories_count ?? 0} candidate memory fact(s).`
      );
      await loadSessions();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bulk session deletion failed');
    } finally {
      setBusyDeleting(false);
    }
  };

  const displayedSessions = filterWithSummary
    ? sessions.filter((s) => Boolean(s.summary))
    : sessions;

  const isAllSelected = displayedSessions.length > 0 && selectedSessionIds.size === displayedSessions.length;

  return (
    <AuthGate
      title="Conversation Sessions"
      description="Browse, review, and manage verified past conversations, transcripts, and speaker mappings in your private space."
      icon="clock"
    >
      <div className="page-toolbar">
        <div>
          <h2>Conversation Sessions</h2>
          <p style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            Past live sessions and extracted memories.
            <InfoTooltip content="Each session captures timeline transcripts, AI summaries, and candidate facts. Transcripts are only stored if you opted in." />
          </p>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <Link href="/assistant" style={{ textDecoration: 'none' }}>
            <button type="button" className="primary-button">
              <Icon name="mic" size={15} /> New live session
            </button>
          </Link>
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
            padding: '10px 14px',
            marginBottom: 16,
            fontSize: 12,
            fontWeight: 500,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            boxShadow: 'var(--shadow-xs)',
          }}
        >
          <span>✓ {successMsg}</span>
          <button
            type="button"
            style={{ border: 'none', background: 'none', color: 'inherit', textDecoration: 'underline', cursor: 'pointer' }}
            onClick={() => setSuccessMsg('')}
          >
            Dismiss
          </button>
        </div>
      )}

      {loading && (
        <div className="loading-line">
          <span /> Loading sessions…
        </div>
      )}

      {/* Filter bar & Bulk Actions */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 14, marginBottom: 20 }}>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: 'var(--text-secondary)', cursor: 'pointer', fontWeight: 500 }}>
            <input
              type="checkbox"
              checked={filterWithSummary}
              onChange={(e) => setFilterWithSummary(e.target.checked)}
              style={{ width: 16, height: 16, accentColor: 'var(--primary)', cursor: 'pointer' }}
            />
            Show only sessions with saved summaries ({sessions.filter((s) => Boolean(s.summary)).length})
          </label>
        </div>

        {displayedSessions.length > 0 && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              background: 'var(--surface)',
              padding: '8px 14px',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--line)',
              boxShadow: 'var(--shadow-xs)',
              flexWrap: 'wrap',
            }}
          >
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: 'var(--text-primary)', cursor: 'pointer', fontWeight: 600 }}>
              <input
                type="checkbox"
                checked={isAllSelected}
                onChange={() => handleSelectAll(displayedSessions)}
                style={{ width: 16, height: 16, accentColor: 'var(--primary)', cursor: 'pointer' }}
              />
              Select all ({displayedSessions.length})
            </label>

            {selectedSessionIds.size > 0 && (
              <>
                <span style={{ fontSize: 12, color: 'var(--primary)', fontWeight: 700 }}>
                  ({selectedSessionIds.size} selected)
                </span>
                <button
                  type="button"
                  onClick={() => setBulkConfirmModal({ open: true, isAll: false, count: selectedSessionIds.size })}
                  style={{
                    background: 'var(--danger)',
                    color: '#fff',
                    border: 'none',
                    borderRadius: 'var(--radius-sm)',
                    padding: '6px 12px',
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Delete Selected ({selectedSessionIds.size})
                </button>
                <button
                  type="button"
                  onClick={handleClearSelection}
                  style={{ border: 'none', background: 'none', color: 'var(--text-muted)', fontSize: 12, cursor: 'pointer', textDecoration: 'underline' }}
                >
                  Clear
                </button>
              </>
            )}

            {sessions.length > 0 && selectedSessionIds.size === 0 && (
              <button
                type="button"
                onClick={() => setBulkConfirmModal({ open: true, isAll: true, count: sessions.length })}
                style={{
                  background: 'none',
                  color: 'var(--danger)',
                  border: '1px solid var(--danger-border)',
                  borderRadius: 'var(--radius-sm)',
                  padding: '5px 10px',
                  fontSize: 11,
                  fontWeight: 500,
                  cursor: 'pointer',
                }}
              >
                Delete all sessions…
              </button>
            )}
          </div>
        )}
      </div>

      <div style={{ display: 'grid', gap: 16 }}>
        {displayedSessions.map((s) => {
          const isSelected = selectedSessionIds.has(s.id);
          return (
            <article
              key={s.id}
              className="session-card-interactive"
              style={{
                background: isSelected ? 'var(--primary-surface)' : 'var(--surface)',
                border: isSelected ? '1.5px solid var(--primary)' : '1px solid var(--line)',
                borderRadius: 'var(--radius-lg)',
                padding: '20px 24px',
                display: 'flex',
                flexDirection: 'column',
                gap: 14,
                boxShadow: 'var(--shadow-xs)',
                transition: 'transform 0.2s cubic-bezier(0.16, 1, 0.3, 1), border-color 0.2s ease, box-shadow 0.2s ease',
                animation: 'fadeInSlideUp 0.35s ease forwards',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => toggleSelectSession(s.id)}
                    style={{ width: 17, height: 17, accentColor: 'var(--primary)', cursor: 'pointer', marginTop: 3 }}
                    aria-label={`Select session on ${new Date(s.started_at).toLocaleDateString()}`}
                  />
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4, flexWrap: 'wrap' }}>
                      <span
                        className={`status-dot ${
                          s.status === 'active' ? 'ok' : 'muted-dot'
                        }`}
                      />
                      <strong style={{ fontSize: 15, color: 'var(--text-primary)' }}>
                        Session on {new Date(s.started_at).toLocaleDateString(undefined, {
                          weekday: 'short',
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                        })}
                      </strong>
                      <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        at {new Date(s.started_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                      <span
                        style={{
                          fontSize: 11,
                          background: s.status === 'active' ? 'var(--success-surface)' : 'var(--surface-subtle)',
                          padding: '2px 8px',
                          borderRadius: 'var(--radius-full)',
                          color: s.status === 'active' ? 'var(--success)' : 'var(--text-secondary)',
                          border: `1px solid ${s.status === 'active' ? 'var(--success-border)' : 'var(--line)'}`,
                          fontWeight: 650,
                        }}
                      >
                        {(s.status || (s.ended_at ? 'stopped' : 'active')).toUpperCase()}
                      </span>
                    </div>

                    {s.participant_names && s.participant_names.length > 0 && (
                      <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                        Participants: <strong style={{ color: 'var(--primary)' }}>{s.participant_names.join(', ')}</strong>
                      </div>
                    )}
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                  <Link
                    href={`/sessions/${s.id}`}
                    className="primary-button"
                    style={{ textDecoration: 'none', fontSize: 12, padding: '0 14px', minHeight: 34 }}
                  >
                    View transcript & facts →
                  </Link>
                  <button
                    type="button"
                    onClick={() => handleDelete(s.id)}
                    className="subtle-danger"
                    style={{ padding: '6px 8px' }}
                  >
                    Delete
                  </button>
                </div>
              </div>

              {/* Summary Preview */}
              <div
                style={{
                  background: s.summary ? 'var(--surface-subtle)' : 'var(--canvas)',
                  border: '1px solid var(--line)',
                  borderRadius: 'var(--radius-md)',
                  padding: '14px 16px',
                  fontSize: 13,
                  lineHeight: 1.6,
                  color: s.summary ? 'var(--text-primary)' : 'var(--text-muted)',
                }}
              >
                {s.summary ? (
                  <div>
                    <div style={{ fontWeight: 700, color: 'var(--primary)', fontSize: 11, marginBottom: 4, letterSpacing: 0.5, textTransform: 'uppercase' }}>
                      ✓ Conversation Summary
                    </div>
                    <div>{s.summary}</div>
                  </div>
                ) : (
                  <em>No AI summary was requested or saved for this session.</em>
                )}
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--text-muted)', flexWrap: 'wrap', gap: 8 }}>
                <span>
                  Linked facts: <b style={{ color: 'var(--text-primary)' }}>{s.memory_count ?? 0}</b> · Spoken segments: <b style={{ color: 'var(--text-primary)' }}>{s.transcript_segment_count ?? 0}</b>
                </span>
                <span>
                  Transcript: <b style={{ color: 'var(--text-primary)' }}>{s.transcript_saved ? 'Saved' : 'Discarded (ephemeral)'}</b> · Audio: <b style={{ color: 'var(--text-primary)' }}>Never saved</b>
                </span>
              </div>
            </article>
          );
        })}

        {!displayedSessions.length && !loading && (
          <div className="empty-card full-empty" style={{ textAlign: 'center', padding: '36px 20px' }}>
            <div className="empty-icon" style={{ margin: '0 auto 12px' }}>
              <Icon name="clock" size={20} />
            </div>
            <strong>No session history found.</strong>
            <p style={{ margin: '6px auto 14px', maxWidth: 360, fontSize: 11, color: '#7a8e89' }}>
              When you conclude a live session with audio transcription, its summary and memory candidates will be stored and organized here.
            </p>
            <Link href="/assistant" style={{ textDecoration: 'none' }}>
              <button type="button" className="primary-button">
                Start your first session
              </button>
            </Link>
          </div>
        )}
      </div>

      {/* BULK DELETE SESSIONS CONFIRMATION MODAL */}
      {bulkConfirmModal && (
        <div className="modal-backdrop">
          <div className="modal" style={{ maxWidth: 480 }}>
            <button
              type="button"
              className="modal-close"
              onClick={() => {
                setBulkConfirmModal(null);
                setConfirmText('');
              }}
            >
              ×
            </button>
            <div className="modal-mark" style={{ background: 'var(--danger-surface)', color: 'var(--danger)' }}>
              <Icon name="clock" size={18} />
            </div>
            <h2>Confirm {bulkConfirmModal.isAll ? 'All Sessions' : 'Bulk'} Deletion</h2>
            <p className="modal-description" style={{ color: 'var(--text-secondary)' }}>
              You are about to permanently delete <strong>{bulkConfirmModal.count} conversation session(s)</strong>.
            </p>

            <div style={{ background: 'var(--danger-surface)', border: '1px solid var(--danger-border)', borderRadius: 8, padding: 12, margin: '14px 0', fontSize: 11, color: 'var(--text-secondary)' }}>
              <strong style={{ color: 'var(--danger)', display: 'block', marginBottom: 4 }}>
                What will be deleted:
              </strong>
              <ul style={{ margin: '4px 0 0', paddingLeft: 16, lineHeight: 1.5 }}>
                <li>Session metadata, audio summaries, and timestamps.</li>
                <li>All persisted spoken transcript segments for these sessions.</li>
                <li>Unapproved candidate memories generated during these sessions.</li>
              </ul>
            </div>

            {bulkConfirmModal.isAll && (
              <div style={{ margin: '14px 0' }}>
                <label style={{ fontSize: 11, color: 'var(--text-secondary)', display: 'block', marginBottom: 4 }}>
                  Type <strong>DELETE</strong> below to confirm deleting all session history:
                </label>
                <input
                  type="text"
                  value={confirmText}
                  onChange={(e) => setConfirmText(e.target.value)}
                  placeholder="DELETE"
                  style={{ width: '100%', padding: '7px 10px', fontSize: 12, border: '1px solid var(--line)', borderRadius: 6, background: 'var(--surface)', color: 'var(--text-primary)' }}
                />
              </div>
            )}

            <div className="modal-actions" style={{ marginTop: 18 }}>
              <button
                type="button"
                className="text-button"
                disabled={busyDeleting}
                onClick={() => {
                  setBulkConfirmModal(null);
                  setConfirmText('');
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                className="primary-button"
                style={{ background: 'var(--danger)', borderColor: 'var(--danger)' }}
                disabled={busyDeleting || (bulkConfirmModal.isAll && confirmText.trim().toUpperCase() !== 'DELETE')}
                onClick={handleExecuteBulkDelete}
              >
                {busyDeleting ? 'Deleting sessions…' : `Confirm & Delete (${bulkConfirmModal.count})`}
              </button>
            </div>
          </div>
        </div>
      )}
    </AuthGate>
  );
}
