'use client';

import { useState } from 'react';
import type { Memory } from '@/lib/api';
import Icon from './Icons';

export function dateLabel(value: string) {
  return new Date(value).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export default function MemoryCard({
  memory,
  name,
  tone,
  replacedByClaim,
  onEdit,
  onDelete,
  selectable,
  selected,
  onSelectToggle,
}: {
  memory: Memory;
  name: string;
  tone: string;
  replacedByClaim?: string | null;
  onEdit?: (memory: Memory) => void;
  onDelete?: (memory: Memory) => void;
  selectable?: boolean;
  selected?: boolean;
  onSelectToggle?: (memory: Memory) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <article
      className={`memory-card ${selected ? 'selected' : ''}`}
      style={selected ? { borderColor: 'var(--primary)', background: 'var(--primary-surface)' } : undefined}
    >
      {selectable && (
        <div style={{ marginRight: 8, display: 'flex', alignItems: 'center' }}>
          <input
            type="checkbox"
            checked={Boolean(selected)}
            onChange={() => onSelectToggle?.(memory)}
            style={{ width: 17, height: 17, accentColor: 'var(--primary)', cursor: 'pointer' }}
            aria-label={`Select memory: ${memory.claim}`}
          />
        </div>
      )}
      <div className={`memory-symbol ${tone}`}>
        <Icon name={memory.category === 'preference' ? 'spark' : 'memory'} size={18} />
      </div>
      <div className="memory-body">
        <div className="memory-person">
          <span>{name}</span>
          <span>·</span>
          <span>{(memory.category || 'other').replace(/_/g, ' ')}</span>
          {memory.demo_data && (
            <span
              style={{
                fontSize: 10,
                letterSpacing: 0.5,
                color: 'var(--butter-text)',
                background: 'var(--butter)',
                borderRadius: 4,
                padding: '2px 6px',
                fontWeight: 700,
              }}
            >
              DEMO DATA
            </span>
          )}
          {memory.superseded_by_memory_id && (
            <span
              title="This older fact was replaced by newer information and is archived for history."
              style={{
                fontSize: 10,
                background: 'var(--danger-surface)',
                color: 'var(--danger)',
                border: '1px solid var(--danger-border)',
                padding: '2px 7px',
                borderRadius: 4,
                fontWeight: 700,
                letterSpacing: 0.4,
              }}
            >
              REPLACED
            </span>
          )}
          {memory.supersedes_memory_id && !memory.superseded_by_memory_id && (
            <span
              title="This fact updated or replaced an older memory."
              style={{
                fontSize: 10,
                background: 'var(--info-surface)',
                color: 'var(--info)',
                border: '1px solid var(--info-border)',
                padding: '2px 7px',
                borderRadius: 4,
                fontWeight: 700,
                letterSpacing: 0.4,
              }}
            >
              UPDATED
            </span>
          )}
        </div>
        <h4 style={memory.superseded_by_memory_id ? { color: 'var(--text-muted)', textDecoration: 'line-through', textDecorationColor: 'var(--line-strong)' } : undefined}>
          {memory.claim}
        </h4>
        {memory.superseded_by_memory_id && replacedByClaim && (
          <div
            style={{
              fontSize: 12,
              color: 'var(--primary)',
              background: 'var(--primary-surface)',
              border: '1px solid var(--primary-border)',
              borderRadius: 'var(--radius-sm)',
              padding: '6px 10px',
              margin: '6px 0',
              fontWeight: 550,
            }}
          >
            Updated to → &ldquo;{replacedByClaim}&rdquo;
          </div>
        )}
        {memory.evidence_quote && (
          <details className="evidence">
            <summary>View source evidence quote</summary>
            <blockquote>&ldquo;{memory.evidence_quote}&rdquo;</blockquote>
          </details>
        )}
        <div className="memory-meta">
          <span>
            <Icon name="check" size={13} />
            {memory.demo_data ? 'Synthetic sample' : 'Approved by you'}
          </span>
          <span>{dateLabel(memory.created_at)}</span>
        </div>
      </div>

      {(onEdit || onDelete) && (
        <div style={{ position: 'relative' }}>
          <button
            type="button"
            className="memory-more"
            aria-label="Memory options"
            onClick={() => setMenuOpen(!menuOpen)}
          >
            ···
          </button>
          {menuOpen && (
            <div
              style={{
                position: 'absolute',
                right: 0,
                top: 28,
                background: 'var(--surface)',
                border: '1px solid var(--line-strong)',
                borderRadius: 'var(--radius-md)',
                boxShadow: 'var(--shadow-md)',
                zIndex: 20,
                minWidth: 125,
                padding: '6px 0',
              }}
            >
              {onEdit && (
                <button
                  type="button"
                  style={{
                    display: 'block',
                    width: '100%',
                    textAlign: 'left',
                    padding: '8px 14px',
                    border: 'none',
                    background: 'none',
                    fontSize: 12,
                    fontWeight: 500,
                    color: 'var(--text-primary)',
                    cursor: 'pointer',
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--surface-subtle)')}
                  onMouseLeave={(e) => (e.currentTarget.style.background = 'none')}
                  onClick={() => {
                    setMenuOpen(false);
                    onEdit(memory);
                  }}
                >
                  Edit fact
                </button>
              )}
              {onDelete && (
                <button
                  type="button"
                  style={{
                    display: 'block',
                    width: '100%',
                    textAlign: 'left',
                    padding: '8px 14px',
                    border: 'none',
                    background: 'none',
                    fontSize: 12,
                    fontWeight: 500,
                    color: 'var(--danger)',
                    cursor: 'pointer',
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--danger-surface)')}
                  onMouseLeave={(e) => (e.currentTarget.style.background = 'none')}
                  onClick={() => {
                    setMenuOpen(false);
                    onDelete(memory);
                  }}
                >
                  Delete fact
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </article>
  );
}
