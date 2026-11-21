'use client';

import { useState } from 'react';
import { createPerson } from '@/lib/api';
import Icon from './Icons';

type Props = {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
};

export default function PersonModal({ open, onClose, onCreated }: Props) {
  const [draft, setDraft] = useState({
    display_name: '',
    relationship: '',
    preferred_language: 'auto',
    notes: '',
    consent_granted: false,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!open) return null;

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await createPerson(draft);
      setDraft({ display_name: '', relationship: '', preferred_language: 'auto', notes: '', consent_granted: false });
      onCreated();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save this person.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="person-modal-title"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <form className="modal" onSubmit={handleSubmit} style={{ maxWidth: 500 }}>
        <button type="button" className="modal-close" aria-label="Close dialog" onClick={onClose}>×</button>
        <div className="modal-mark"><Icon name="people" size={20} /></div>
        <div className="eyebrow">A NEW PROFILE</div>
        <h2 id="person-modal-title">Who would you like to remember?</h2>
        <p className="modal-description">Add only details they&apos;ve agreed to share. You can change or remove a profile at any time.</p>
        {error && (
          <div className="error-banner" role="alert">
            <span>{error}</span>
            <button type="button" onClick={() => setError('')}>Dismiss</button>
          </div>
        )}
        <label htmlFor="person-display-name">
          First name or preferred name *
          <input
            id="person-display-name"
            required
            maxLength={80}
            autoFocus
            value={draft.display_name}
            onChange={(e) => setDraft({ ...draft, display_name: e.target.value })}
            placeholder="e.g. Priya"
          />
        </label>
        <div className="modal-two">
          <label htmlFor="person-relationship">
            Relationship
            <input
              id="person-relationship"
              maxLength={80}
              value={draft.relationship}
              onChange={(e) => setDraft({ ...draft, relationship: e.target.value })}
              placeholder="e.g. Friend, Niece"
            />
          </label>
          <label htmlFor="person-language">
            Preferred language
            <select
              id="person-language"
              value={draft.preferred_language}
              onChange={(e) => setDraft({ ...draft, preferred_language: e.target.value })}
            >
              <option value="auto">Automatic (Auto-detect)</option>
              <option value="en">English</option>
              <option value="hi">Hindi</option>
              <option value="or">Odia</option>
            </select>
          </label>
        </div>
        <label htmlFor="person-notes">
          Personal notes <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>· optional context</span>
          <textarea
            id="person-notes"
            maxLength={1000}
            value={draft.notes}
            onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
            placeholder="A little context in your own words (e.g. likes gardening, prefers tea)…"
            style={{ minHeight: 70 }}
          />
        </label>
        <label
          htmlFor="person-consent-checkbox"
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: 10,
            padding: '12px 14px',
            background: 'var(--surface-subtle)',
            border: '1px solid var(--line)',
            borderRadius: 'var(--radius-md)',
            margin: '14px 0 6px',
            cursor: 'pointer',
          }}
        >
          <input
            id="person-consent-checkbox"
            type="checkbox"
            checked={draft.consent_granted}
            onChange={(e) => setDraft({ ...draft, consent_granted: e.target.checked })}
            style={{ width: 17, height: 17, accentColor: 'var(--primary)', marginTop: 2, flexShrink: 0 }}
          />
          <span style={{ fontSize: 12, color: 'var(--text-primary)', lineHeight: 1.45 }}>
            <strong style={{ display: 'block', color: 'var(--primary)' }}>I have their informed consent.</strong>
            <span style={{ color: 'var(--text-muted)' }}>
              This creates a profile record only. Camera enrollment and live conversation transcription each require separate explicit consent before running.
            </span>
          </span>
        </label>
        <div className="modal-actions">
          <button type="button" className="outline-button" onClick={onClose}>Cancel</button>
          <button disabled={busy || !draft.consent_granted || !draft.display_name.trim()} className="primary-button">
            {busy ? 'Saving profile…' : 'Create profile'}
          </button>
        </div>
      </form>
    </div>
  );
}
