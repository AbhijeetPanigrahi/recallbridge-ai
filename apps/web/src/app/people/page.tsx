'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import Icon from '@/components/Icons';
import InfoTooltip from '@/components/InfoTooltip';
import PersonModal from '@/components/PersonModal';
import AuthGate from '@/components/AuthGate';
import { useAuth } from '@/components/AuthProvider';
import {
  fetchPeople,
  fetchMemories,
  revokeConsent,
  deletePerson,
  bulkDeletePeople,
  type Person,
  type Memory,
} from '@/lib/api';

const AVATAR_GRADIENTS = [
  'linear-gradient(135deg, #0d9488 0%, #0284c7 100%)',
  'linear-gradient(135deg, #7c3aed 0%, #a855f7 100%)',
  'linear-gradient(135deg, #ea580c 0%, #f59e0b 100%)',
  'linear-gradient(135deg, #059669 0%, #10b981 100%)',
  'linear-gradient(135deg, #db2777 0%, #f43f5e 100%)',
];

export default function PeoplePage() {
  const { user } = useAuth();
  const [people, setPeople] = useState<Person[]>([]);
  const [memories, setMemories] = useState<Memory[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [filterQuery, setFilterQuery] = useState('');

  // Bulk deletion states
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkConfirmModal, setBulkConfirmModal] = useState<{ open: boolean; isAll: boolean; count: number } | null>(null);
  const [busyDeleting, setBusyDeleting] = useState(false);
  const [confirmText, setConfirmText] = useState('');

  const loadData = useCallback(async () => {
    if (!user) {
      setPeople([]);
      setMemories([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const [p, m] = await Promise.all([fetchPeople(), fetchMemories()]);
      setPeople(p);
      setMemories(m);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load people');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const toggleSelectPerson = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectAll = (filtered: Person[]) => {
    if (selectedIds.size === filtered.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filtered.map((p) => p.id)));
    }
  };

  const handleClearSelection = () => {
    setSelectedIds(new Set());
  };

  const handleRevoke = async (p: Person) => {
    if (!window.confirm(`Revoke consent for ${p.display_name}? This disables face matching and live reminders.`)) {
      return;
    }
    try {
      await revokeConsent(p.id);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not revoke consent');
    }
  };

  const handleDelete = async (p: Person) => {
    if (
      !window.confirm(
        `Permanently delete ${p.display_name}?\n\nThis will cascade-delete their face templates, all linked memories, and exclusive sessions. Shared sessions will be redacted.`
      )
    ) {
      return;
    }
    try {
      await deletePerson(p.id);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(p.id);
        return next;
      });
      setSuccessMsg(`Deleted profile for ${p.display_name} and cascade-removed all associated private data.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete profile');
    }
  };

  const handleExecuteBulkDelete = async () => {
    if (!bulkConfirmModal) return;
    setBusyDeleting(true);
    setError('');
    try {
      const res = await bulkDeletePeople({
        person_ids: bulkConfirmModal.isAll ? undefined : Array.from(selectedIds),
        delete_all: bulkConfirmModal.isAll,
        confirm: true,
      });
      setSelectedIds(new Set());
      setBulkConfirmModal(null);
      setConfirmText('');
      setSuccessMsg(
        `Successfully deleted ${res.deleted_people_count ?? 0} profile(s), ` +
        `${res.deleted_memories_count ?? 0} memory fact(s), ` +
        `and ${res.deleted_sessions_count ?? 0} exclusive session(s).` +
        (res.redacted_sessions_count ? ` Redacted ${res.redacted_sessions_count} shared session(s).` : '')
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bulk deletion failed');
    } finally {
      setBusyDeleting(false);
    }
  };

  const filteredPeople = people.filter((p) => {
    if (!filterQuery.trim()) return true;
    const q = filterQuery.toLowerCase();
    return (
      p.display_name.toLowerCase().includes(q) ||
      (p.relationship && p.relationship.toLowerCase().includes(q))
    );
  });

  const isAllSelected = filteredPeople.length > 0 && selectedIds.size === filteredPeople.length;

  return (
    <AuthGate
      title="People Directory"
      description="Access and manage the trusted contacts, family members, and biometric face profiles enrolled in your private workspace."
      icon="people"
    >
      <div className="page-toolbar">
        <div>
          <h2>Your people</h2>
          <p style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            People you’ve chosen to remember.
            <InfoTooltip content="All profiles require verified, explicit consent. Biometric templates are stored locally in your private workspace and never leave your device." />
          </p>
        </div>
        <button
          type="button"
          className="primary-button"
          onClick={() => setShowModal(true)}
        >
          <Icon name="plus" size={16} /> Add a person
        </button>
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
            padding: '10px 16px',
            marginBottom: 18,
            fontSize: 12.5,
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

      {/* Search & Bulk Control Bar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 20 }}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flex: 1, minWidth: 260, maxWidth: 420 }}>
          <div className="search-input-wrap">
            <Icon name="search" size={16} />
            <input
              value={filterQuery}
              onChange={(e) => setFilterQuery(e.target.value)}
              placeholder="Search people by name or relationship…"
              aria-label="Filter people"
            />
          </div>
          {filterQuery && (
            <button
              type="button"
              onClick={() => setFilterQuery('')}
              style={{ border: 'none', background: 'none', color: 'var(--primary)', fontSize: 12.5, cursor: 'pointer', whiteSpace: 'nowrap', fontWeight: 600 }}
            >
              Clear
            </button>
          )}
        </div>

        {/* Selection / Bulk Actions */}
        {filteredPeople.length > 0 && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              background: 'var(--surface)',
              padding: '7px 14px',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--line)',
              boxShadow: 'var(--shadow-xs)',
              flexWrap: 'wrap',
            }}
          >
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: 'var(--text-primary)', cursor: 'pointer', fontWeight: 600 }}>
              <input
                type="checkbox"
                checked={isAllSelected}
                onChange={() => handleSelectAll(filteredPeople)}
                style={{ width: 15, height: 15, accentColor: 'var(--primary)', cursor: 'pointer' }}
              />
              Select all ({filteredPeople.length})
            </label>

            {selectedIds.size > 0 && (
              <>
                <span style={{ fontSize: 12, color: 'var(--primary)', fontWeight: 700 }}>
                  ({selectedIds.size} selected)
                </span>
                <button
                  type="button"
                  onClick={() => setBulkConfirmModal({ open: true, isAll: false, count: selectedIds.size })}
                  style={{
                    background: 'var(--danger)',
                    color: '#fff',
                    border: 'none',
                    borderRadius: 'var(--radius-sm)',
                    padding: '5px 12px',
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Delete Selected ({selectedIds.size})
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

            {people.length > 0 && selectedIds.size === 0 && (
              <button
                type="button"
                onClick={() => setBulkConfirmModal({ open: true, isAll: true, count: people.length })}
                style={{
                  background: 'none',
                  color: 'var(--text-muted)',
                  border: 'none',
                  padding: '4px 6px',
                  fontSize: 11.5,
                  cursor: 'pointer',
                  textDecoration: 'underline',
                }}
              >
                Delete all profiles…
              </button>
            )}
          </div>
        )}
      </div>

      {loading && (
        <div className="loading-line">
          <span /> Loading enrolled profiles…
        </div>
      )}

      {/* Responsive Cards Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: 16 }}>
        {filteredPeople.map((p, i) => {
          const personMemories = memories.filter(
            (m) => m.person_id === p.id && m.status === 'approved' && !m.superseded_by_memory_id
          );
          const hasFace = Boolean(p.face_templates?.length);
          const isSelected = selectedIds.has(p.id);
          const avatarGradient = AVATAR_GRADIENTS[i % AVATAR_GRADIENTS.length];

          return (
            <article
              key={p.id}
              style={{
                background: isSelected ? 'var(--primary-surface)' : 'var(--surface)',
                border: isSelected ? '1.5px solid var(--primary)' : '1px solid var(--line)',
                borderRadius: 'var(--radius-lg)',
                padding: '18px 20px',
                display: 'flex',
                flexDirection: 'column',
                gap: 14,
                boxShadow: 'var(--shadow-xs)',
                transition: 'all 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
                animation: 'fadeInSlideUp 0.3s ease forwards',
              }}
            >
              {/* Header: Select & Status Badges */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 12, color: 'var(--text-secondary)' }}>
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => toggleSelectPerson(p.id)}
                    style={{ width: 15, height: 15, accentColor: 'var(--primary)', cursor: 'pointer' }}
                    aria-label={`Select ${p.display_name}`}
                  />
                  <span style={{ fontWeight: 500 }}>Select</span>
                </label>

                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span
                    style={{
                      fontSize: 10.5,
                      fontWeight: 700,
                      padding: '2px 8px',
                      borderRadius: 'var(--radius-full)',
                      background: p.consent?.status === 'granted' ? 'var(--success-surface)' : 'var(--warning-surface)',
                      color: p.consent?.status === 'granted' ? 'var(--success)' : 'var(--warning)',
                      border: `1px solid ${p.consent?.status === 'granted' ? 'var(--success-border)' : 'var(--warning-border)'}`,
                      letterSpacing: 0.3,
                    }}
                  >
                    {p.demo_data
                      ? 'DEMO'
                      : p.consent?.status === 'granted'
                      ? 'Consent granted'
                      : 'Consent revoked'}
                  </span>
                  {hasFace && (
                    <span
                      style={{
                        fontSize: 10.5,
                        fontWeight: 700,
                        color: 'var(--primary)',
                        background: 'var(--primary-surface)',
                        border: '1px solid var(--primary-border)',
                        padding: '2px 8px',
                        borderRadius: 'var(--radius-full)',
                        letterSpacing: 0.3,
                      }}
                    >
                      Face active
                    </span>
                  )}
                </div>
              </div>

              {/* Profile Main Info */}
              <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
                <div
                  style={{
                    width: 48,
                    height: 48,
                    borderRadius: 'var(--radius-md)',
                    background: avatarGradient,
                    color: '#ffffff',
                    display: 'grid',
                    placeItems: 'center',
                    fontSize: 18,
                    fontWeight: 700,
                    boxShadow: '0 2px 8px rgba(0,0,0,0.15)',
                    flexShrink: 0,
                  }}
                >
                  {p.display_name.charAt(0).toUpperCase()}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, letterSpacing: -0.2 }}>
                    <Link
                      href={`/people/${p.id}`}
                      style={{ textDecoration: 'none', color: 'var(--text-primary)' }}
                    >
                      {p.display_name}
                    </Link>
                  </h3>
                  <p style={{ margin: '3px 0 0', fontSize: 12.5, color: 'var(--text-muted)' }}>
                    {p.relationship || 'Personal contact'}
                  </p>
                </div>
              </div>

              {/* Memory Count Badge */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'var(--surface-subtle)', padding: '7px 12px', borderRadius: 'var(--radius-sm)' }}>
                <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  Verified memories:
                </span>
                <Link
                  href={`/people/${p.id}`}
                  style={{ color: 'var(--primary)', textDecoration: 'none', fontWeight: 650, fontSize: 12 }}
                >
                  {personMemories.length} {personMemories.length === 1 ? 'fact' : 'facts'} →
                </Link>
              </div>

              {/* Action Buttons */}
              <div style={{ borderTop: '1px solid var(--line)', paddingTop: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <Link
                  href={`/people/${p.id}`}
                  style={{ textDecoration: 'none', color: 'var(--text-primary)', fontSize: 12, fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 5 }}
                >
                  <Icon name="camera" size={13} />
                  <span>{hasFace ? 'Manage face' : 'Enroll face'}</span>
                </Link>

                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  {p.consent?.status === 'granted' && (
                    <button
                      type="button"
                      onClick={() => void handleRevoke(p)}
                      style={{ background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: 12, cursor: 'pointer', padding: 0 }}
                    >
                      Revoke
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleDelete(p)}
                    className="subtle-danger"
                  >
                    Delete
                  </button>
                </div>
              </div>
            </article>
          );
        })}

        {!filteredPeople.length && !loading && (
          <div className="empty-card" style={{ gridColumn: '1 / -1', textAlign: 'center', padding: '36px 20px' }}>
            <div className="empty-icon" style={{ margin: '0 auto 12px' }}>
              <Icon name="people" size={20} />
            </div>
            <strong>{filterQuery ? 'No matching people found.' : 'No profiles enrolled yet.'}</strong>
            <p style={{ margin: '6px auto 14px', maxWidth: 360, fontSize: 12.5, color: 'var(--text-muted)' }}>
              Add close friends, family members, or caregivers to begin private recognition and context reminders.
            </p>
            <button
              type="button"
              className="primary-button"
              onClick={() => setShowModal(true)}
            >
              <Icon name="plus" size={15} /> Add a person
            </button>
          </div>
        )}
      </div>

      {showModal && (
        <PersonModal
          open={showModal}
          onClose={() => setShowModal(false)}
          onCreated={() => {
            setShowModal(false);
            void loadData();
          }}
        />
      )}

      {/* BULK DELETE CONFIRMATION MODAL */}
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
            <div className="modal-mark" style={{ background: 'var(--danger-surface)', color: 'var(--danger)', borderColor: 'var(--danger-border)' }}>
              <Icon name="people" size={18} />
            </div>
            <h2>Confirm {bulkConfirmModal.isAll ? 'All Profiles' : 'Bulk'} Deletion</h2>
            <p className="modal-description" style={{ color: 'var(--text-secondary)' }}>
              You are about to permanently delete <strong>{bulkConfirmModal.count} person profile(s)</strong>.
            </p>

            <div style={{ background: 'var(--danger-surface)', border: '1px solid var(--danger-border)', borderRadius: 'var(--radius-md)', padding: 14, margin: '14px 0', fontSize: 12, color: 'var(--text-secondary)' }}>
              <strong style={{ color: 'var(--danger)', display: 'block', marginBottom: 6 }}>
                Privacy-Safe Deletion Policy:
              </strong>
              <ul style={{ margin: 0, paddingLeft: 16, lineHeight: 1.6 }}>
                <li>Permanently destroys enrolled face recognition templates and biometric embeddings.</li>
                <li>Cascade-deletes all approved, proposed, and historical memories for these people.</li>
                <li>Deletes conversation sessions and transcripts where they were the sole participant.</li>
                <li>Preserves shared sessions with other participants, redacting identifying names/labels.</li>
                <li>Never touches unrelated people’s data.</li>
              </ul>
            </div>

            {bulkConfirmModal.isAll && (
              <div style={{ margin: '14px 0' }}>
                <label style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'block', marginBottom: 4 }}>
                  Type <strong>DELETE</strong> below to confirm deleting all profiles:
                </label>
                <input
                  type="text"
                  value={confirmText}
                  onChange={(e) => setConfirmText(e.target.value)}
                  placeholder="DELETE"
                  style={{ width: '100%', padding: '8px 12px', fontSize: 13, border: '1px solid var(--line)', borderRadius: 'var(--radius-sm)', background: 'var(--surface)', color: 'var(--text-primary)' }}
                />
              </div>
            )}

            <div className="modal-actions" style={{ marginTop: 20 }}>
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
                {busyDeleting ? 'Deleting profiles…' : `Confirm & Delete (${bulkConfirmModal.count})`}
              </button>
            </div>
          </div>
        </div>
      )}
    </AuthGate>
  );
}
