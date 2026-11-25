'use client';

import React from 'react';
import Icon from './Icons';
import { useAuth } from './AuthProvider';

type AuthGateProps = {
  title: string;
  description: string;
  icon?: string;
  children: React.ReactNode;
};

export default function AuthGate({ title, description, icon = 'shield', children }: AuthGateProps) {
  const { user, loading, setShowLoginModal, loginDemoUser } = useAuth();

  if (loading) {
    return (
      <div className="loading-line" style={{ margin: '40px auto', maxWidth: 400 }}>
        <span /> Verifying workspace credentials…
      </div>
    );
  }

  if (!user) {
    return (
      <div
        role="region"
        aria-label="Authentication Required"
        style={{
          background: 'var(--surface)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius-xl)',
          padding: '48px 36px',
          maxWidth: 680,
          margin: '36px auto',
          boxShadow: 'var(--shadow-sm)',
          textAlign: 'center',
          animation: 'fadeIn 0.3s ease',
        }}
      >
        <div
          style={{
            width: 52,
            height: 52,
            borderRadius: '50%',
            background: 'var(--primary-surface)',
            border: '1px solid var(--primary-border)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'var(--primary)',
            margin: '0 auto 18px',
          }}
        >
          <Icon name={icon} size={24} />
        </div>

        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            fontSize: 11.5,
            fontWeight: 700,
            textTransform: 'uppercase',
            letterSpacing: 0.6,
            color: 'var(--primary)',
            background: 'var(--primary-surface)',
            border: '1px solid var(--primary-border)',
            padding: '3px 10px',
            borderRadius: 'var(--radius-full)',
            marginBottom: 14,
          }}
        >
          <Icon name="shield" size={13} />
          Protected Workspace · Sign-In Required
        </div>

        <h2 style={{ fontSize: 24, fontWeight: 700, margin: '0 0 10px', color: 'var(--text-primary)' }}>
          {title}
        </h2>
        <p style={{ color: 'var(--text-secondary)', fontSize: 14, lineHeight: 1.6, margin: '0 auto 26px', maxWidth: 520 }}>
          {description}
        </p>

        <div style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="primary-button"
            onClick={() => setShowLoginModal(true)}
            style={{ minHeight: 44, padding: '0 22px', fontSize: 14 }}
          >
            <Icon name="spark" size={16} /> Sign In to Workspace
          </button>
          <button
            type="button"
            className="outline-button"
            onClick={() => loginDemoUser('primary_user', 'Evaluation Reviewer', 'demo@recallbridge.local')}
            style={{ minHeight: 44, padding: '0 18px', fontSize: 13.5 }}
          >
            Explore with Instant Test Passkey →
          </button>
        </div>

        <div
          style={{
            marginTop: 28,
            paddingTop: 18,
            borderTop: '1px solid var(--border)',
            fontSize: 12,
            color: 'var(--text-muted)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
          }}
        >
          <Icon name="shield" size={14} />
          <span>Zero biometric data or personal memories are visible without authenticated access.</span>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
