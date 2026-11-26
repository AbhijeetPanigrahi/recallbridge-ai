'use client';

import React, { useState, useEffect } from 'react';
import type { ConflictItem } from '@/lib/api';
import Icon from './Icons';
import InfoTooltip from './InfoTooltip';

type ConflictModalProps = {
  open: boolean;
  personName: string;
  newClaim: string;
  newCategory: string;
  conflicts: ConflictItem[];
  busy?: boolean;
  isManualDraft?: boolean;
  onReplaceOld: (existingMemoryId: string) => void;
  onKeepBoth: () => void;
  onRejectOrCancel: () => void;
  onClose: () => void;
};

export default function ConflictModal({
  open,
  personName,
  newClaim,
  newCategory,
  conflicts,
  busy = false,
  isManualDraft = false,
  onReplaceOld,
  onKeepBoth,
  onRejectOrCancel,
  onClose,
}: ConflictModalProps) {
  const [selectedIndex, setSelectedIndex] = useState(0);

  useEffect(() => {
    setSelectedIndex(0);
  }, [open, newClaim, conflicts.length]);

  if (!open || !conflicts.length) return null;

  const active = conflicts[selectedIndex] || conflicts[0];
  const isContradiction = active.relationship === 'contradiction';
  const isSupersedes = active.relationship === 'supersedes';

  const title = isSupersedes
    ? 'Memory Update Detected'
    : isContradiction
    ? 'Conflicting Memory Found'
    : 'Similar Memory Found';

  const badgeLabel = isSupersedes
    ? 'Updates older fact'
    : isContradiction
    ? 'Contradicts existing fact'
    : 'Needs confirmation';

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" style={{ zIndex: 1100 }}>
      <div className="modal" style={{ maxWidth: 620 }}>
        <button
          type="button"
          className="modal-close"
          onClick={onClose}
          disabled={busy}
          aria-label="Close conflict dialog"
        >
          ×
        </button>

        <div
          className="modal-mark"
          style={{
            background: isContradiction ? 'var(--danger-surface)' : 'var(--butter)',
            color: isContradiction ? 'var(--danger)' : 'var(--butter-text)',
            borderColor: isContradiction ? 'var(--danger-border)' : 'var(--butter-border)',
          }}
        >
          <Icon name={isSupersedes ? 'spark' : 'shield'} size={20} />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <h2 style={{ margin: 0 }}>{title}</h2>
          <span
            style={{
              fontSize: 11,
              fontWeight: 700,
              padding: '3px 10px',
              borderRadius: 'var(--radius-full)',
              background: isContradiction
                ? 'var(--danger-surface)'
                : isSupersedes
                ? 'var(--info-surface)'
                : 'var(--butter)',
              color: isContradiction
                ? 'var(--danger)'
                : isSupersedes
                ? 'var(--info)'
                : 'var(--butter-text)',
              border: `1px solid ${
                isContradiction
                  ? 'var(--danger-border)'
                  : isSupersedes
                  ? 'var(--info-border)'
                  : 'var(--butter-border)'
              }`,
            }}
          >
            {badgeLabel} · {Math.round((active.confidence || 0.7) * 100)}%
          </span>
        </div>

        <p className="modal-description" style={{ marginTop: 6 }}>
          This detail for <strong>{personName || 'this contact'}</strong> may replace or conflict with something already saved.
        </p>

        {conflicts.length > 1 && (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
            <span style={{ fontSize: 12, color: 'var(--text-muted)', alignSelf: 'center' }}>
              Related facts ({conflicts.length}):
            </span>
            {conflicts.map((c, idx) => (
              <button
                key={c.existing_memory_id}
                type="button"
                onClick={() => setSelectedIndex(idx)}
                style={{
                  fontSize: 11.5,
                  padding: '4px 10px',
                  borderRadius: 'var(--radius-full)',
                  border: idx === selectedIndex ? '1.5px solid var(--primary)' : '1px solid var(--line)',
                  background: idx === selectedIndex ? 'var(--primary-surface)' : 'var(--surface)',
                  color: idx === selectedIndex ? 'var(--primary)' : 'var(--text-secondary)',
                  fontWeight: idx === selectedIndex ? 700 : 500,
                  cursor: 'pointer',
                }}
              >
                Fact #{idx + 1}
              </button>
            ))}
          </div>
        )}

        {/* Side-by-side comparison */}
        <div className="conflict-compare-grid">
          <div className="conflict-card old">
            <div className="conflict-card-label">
              <span>Previously Saved</span>
              {active.existing_date && (
                <span>{new Date(active.existing_date).toLocaleDateString()}</span>
              )}
            </div>
            <div className="conflict-card-claim">&ldquo;{active.existing_claim}&rdquo;</div>
            <div className="conflict-card-meta">
              Category: {(active.existing_category || 'other').replace(/_/g, ' ')}
            </div>
          </div>

          <div className="conflict-card new">
            <div className="conflict-card-label">
              <span>New Memory</span>
              <span>Pending</span>
            </div>
            <div className="conflict-card-claim">&ldquo;{newClaim}&rdquo;</div>
            <div className="conflict-card-meta">
              Category: {(newCategory || 'other').replace(/_/g, ' ')}
            </div>
          </div>
        </div>

        {active.explanation && (
          <div
            style={{
              background: 'var(--surface-subtle)',
              border: '1px solid var(--line)',
              borderRadius: 'var(--radius-sm)',
              padding: '10px 14px',
              fontSize: 12.5,
              color: 'var(--text-secondary)',
              lineHeight: 1.5,
              marginTop: 12,
              display: 'flex',
              alignItems: 'flex-start',
              gap: 8,
            }}
          >
            <Icon name="spark" size={15} />
            <span>{active.explanation}</span>
          </div>
        )}

        <div
          style={{
            marginTop: 14,
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            fontSize: 12,
            color: 'var(--text-muted)',
          }}
        >
          <span>Nothing is ever permanently lost when you replace an old memory.</span>
          <InfoTooltip content="Choosing 'Replace Old Memory' keeps the new fact active for your Live Assistant and safely moves the old fact into History & Archive (Replaced Facts)." />
        </div>

        {/* Clear Action Buttons */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 10,
            marginTop: 18,
            paddingTop: 16,
            borderTop: '1px solid var(--line)',
            justifyContent: 'flex-end',
          }}
        >
          <button
            type="button"
            className="reject-button"
            disabled={busy}
            onClick={onRejectOrCancel}
          >
            {isManualDraft ? 'Go Back & Edit' : 'Decline New Fact'}
          </button>

          <button
            type="button"
            className="outline-button"
            disabled={busy}
            onClick={onKeepBoth}
          >
            Keep Both Active
          </button>

          <button
            type="button"
            className="primary-button"
            disabled={busy}
            onClick={() => onReplaceOld(active.existing_memory_id)}
          >
            {busy ? 'Updating…' : 'Replace Old Memory'}
          </button>
        </div>
      </div>
    </div>
  );
}
