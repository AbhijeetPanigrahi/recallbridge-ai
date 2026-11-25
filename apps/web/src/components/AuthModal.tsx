'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useAuth } from './AuthProvider';
import Icon from './Icons';

export default function AuthModal() {
  const { showLoginModal, setShowLoginModal, loginGoogle, loginDemoUser, loading } = useAuth();
  const [selectedRole, setSelectedRole] = useState<'primary_user' | 'caregiver'>('primary_user');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const googleBtnRef = useRef<HTMLDivElement>(null);

  const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || '993021030053-o81g8l26qak4fu4sqkbdemvmtqr357tq.apps.googleusercontent.com';

  useEffect(() => {
    if (!showLoginModal) return;
    setErrorMsg(null);

    const initGoogle = () => {
      if (window.google?.accounts?.id && googleBtnRef.current) {
        try {
          window.google.accounts.id.initialize({
            client_id: clientId,
            callback: async (response) => {
              try {
                if (response.credential) {
                  await loginGoogle(response.credential, selectedRole);
                }
              } catch (err: unknown) {
                const message = err instanceof Error ? err.message : 'Google authentication failed';
                setErrorMsg(message);
              }
            },
          });

          googleBtnRef.current.innerHTML = '';
          window.google.accounts.id.renderButton(googleBtnRef.current, {
            theme: 'outline',
            size: 'large',
            text: 'signin_with',
            shape: 'rectangular',
            width: 320,
          });
        } catch (err: unknown) {
          console.error('Google button init error:', err);
        }
      }
    };

    const timer = setTimeout(initGoogle, 200);
    return () => clearTimeout(timer);
  }, [showLoginModal, selectedRole, clientId, loginGoogle]);

  if (!showLoginModal) return null;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      onClick={() => setShowLoginModal(false)}
    >
      <div
        className="modal"
        onClick={(e) => e.stopPropagation()}
        style={{
          maxWidth: 440,
          padding: '28px 30px',
          boxShadow: 'var(--shadow-lg), 0 0 32px rgba(45, 212, 191, 0.12)',
        }}
      >
        <button
          type="button"
          className="modal-close"
          aria-label="Close dialog"
          onClick={() => setShowLoginModal(false)}
        >
          ×
        </button>

        <div className="modal-mark">
          <Icon name="spark" size={20} />
        </div>

        <h2 id="auth-modal-title" style={{ fontSize: 20, fontWeight: 750, letterSpacing: -0.4, marginBottom: 4 }}>
          Sign In to RecallBridge AI
        </h2>
        <p className="modal-description" style={{ fontSize: 13, marginBottom: 20, color: 'var(--text-muted)' }}>
          Access your private, consent-first memory space with cryptographically verified multi-tenancy.
        </p>

        {/* Role Selection */}
        <div style={{ marginBottom: 20 }}>
          <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 8, textTransform: 'uppercase', letterSpacing: '0.08em' }}>
            Choose Your Account Role
          </label>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <button
              type="button"
              onClick={() => setSelectedRole('primary_user')}
              style={{
                padding: '12px 14px',
                borderRadius: 'var(--radius-md)',
                border: selectedRole === 'primary_user' ? '2px solid var(--primary)' : '1px solid var(--line)',
                background: selectedRole === 'primary_user' ? 'var(--primary-surface)' : 'var(--surface-subtle)',
                textAlign: 'left',
                cursor: 'pointer',
                transition: 'all 0.16s ease',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--text-primary)' }}>Primary User</span>
                {selectedRole === 'primary_user' && (
                  <span style={{ color: 'var(--primary)', fontSize: 12, fontWeight: 700 }}>✓</span>
                )}
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 3 }}>Patient / Space Owner</div>
            </button>

            <button
              type="button"
              onClick={() => setSelectedRole('caregiver')}
              style={{
                padding: '12px 14px',
                borderRadius: 'var(--radius-md)',
                border: selectedRole === 'caregiver' ? '2px solid var(--primary)' : '1px solid var(--line)',
                background: selectedRole === 'caregiver' ? 'var(--primary-surface)' : 'var(--surface-subtle)',
                textAlign: 'left',
                cursor: 'pointer',
                transition: 'all 0.16s ease',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--text-primary)' }}>Caregiver</span>
                {selectedRole === 'caregiver' && (
                  <span style={{ color: 'var(--primary)', fontSize: 12, fontWeight: 700 }}>✓</span>
                )}
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 3 }}>Review & Support</div>
            </button>
          </div>
        </div>

        {errorMsg && (
          <div style={{ padding: '9px 14px', background: 'var(--danger-surface)', color: 'var(--danger)', border: '1px solid var(--danger-border)', borderRadius: 'var(--radius-sm)', fontSize: 12, marginBottom: 16 }}>
            {errorMsg}
          </div>
        )}

        {/* Google OAuth Button Container */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', marginBottom: 18 }}>
          <div ref={googleBtnRef} style={{ minHeight: 44, width: '100%', display: 'flex', justifyContent: 'center' }}>
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Initializing Google Sign-In…</span>
          </div>
        </div>

        {/* Clean Divider */}
        <div style={{ position: 'relative', textAlign: 'center', margin: '18px 0' }}>
          <div style={{ position: 'absolute', top: '50%', left: 0, right: 0, height: 1, background: 'var(--line)' }} />
          <span style={{ position: 'relative', background: 'var(--surface)', padding: '0 12px', fontSize: 10.5, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
            or instant evaluation
          </span>
        </div>

        {/* Demo Reviewer Passkey */}
        <div>
          <button
            type="button"
            className="outline-button"
            style={{
              width: '100%',
              justifyContent: 'center',
              fontSize: 12.5,
              padding: '10px 14px',
              border: '1px solid var(--primary-border)',
              background: 'var(--primary-surface)',
              color: 'var(--primary)',
            }}
            disabled={loading}
            onClick={() =>
              loginDemoUser(
                selectedRole,
                selectedRole === 'primary_user' ? 'Evaluation Reviewer' : 'Guest Caregiver',
                selectedRole === 'primary_user' ? 'demo@recallbridge.local' : 'caregiver@recallbridge.local'
              )
            }
          >
            <Icon name="spark" size={14} />
            Sign in as {selectedRole === 'primary_user' ? 'Reviewer' : 'Caregiver'} (Instant Test Passkey)
          </button>
        </div>
      </div>
    </div>
  );
}
