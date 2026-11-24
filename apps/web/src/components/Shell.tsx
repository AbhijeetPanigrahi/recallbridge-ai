'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import Icon from './Icons';
import { fetchHealth, fetchMemories, type Health } from '@/lib/api';
import { useTheme } from './ThemeProvider';
import { useAuth } from './AuthProvider';

type NavItem = {
  label: string;
  href: string;
  icon: string;
  badge?: number;
};

export default function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { theme, toggleTheme, mounted } = useTheme();
  const { user, setShowLoginModal, logout, switchRole } = useAuth();
  const [health, setHealth] = useState<Health | null>(null);
  const [proposedCount, setProposedCount] = useState<number>(0);
  const [showHelpModal, setShowHelpModal] = useState(false);

  useEffect(() => {
    fetchHealth()
      .then(setHealth)
      .catch(() => {});
    if (user) {
      fetchMemories('proposed')
        .then((m) => setProposedCount(m.length))
        .catch(() => setProposedCount(0));
    } else {
      setProposedCount(0);
    }
  }, [pathname, user]);

  const navItems: NavItem[] = [
    { label: 'Home', href: '/', icon: 'home' },
    { label: 'Live assistant', href: '/assistant', icon: 'spark' },
    { label: 'People', href: '/people', icon: 'people' },
    { label: 'Memories', href: '/memories', icon: 'memory', badge: proposedCount },
    { label: 'Sessions', href: '/sessions', icon: 'clock' },
    { label: 'Settings & privacy', href: '/settings', icon: 'settings' },
  ];

  const getSectionName = () => {
    if (pathname === '/') return 'Home';
    if (pathname.startsWith('/assistant')) return 'Live assistant';
    if (pathname.startsWith('/people')) return 'People';
    if (pathname.startsWith('/memories')) return 'Memories';
    if (pathname.startsWith('/sessions')) return 'Sessions';
    if (pathname.startsWith('/settings')) return 'Settings & privacy';
    return 'Home';
  };

  const currentSection = getSectionName();

  return (
    <div className="app-frame">
      <aside className="sidebar">
        <Link href="/" style={{ textDecoration: 'none' }} className="brand">
          <div className="brand-mark">
            <Icon name="spark" size={20} />
          </div>
          <div className="brand-name">
            recall<span>bridge</span>
          </div>
        </Link>

        <div className="workspace-switch" role="region" aria-label="Current Workspace">
          <div className="workspace-avatar">{user ? (user.name ? user.name[0].toUpperCase() : 'M') : '?'}</div>
          <div className="workspace-copy">
            <strong>{user ? `${user.name.split(' ')[0]}'s space` : 'Private workspace'}</strong>
            <small>{user ? (user.role === 'caregiver' ? 'Caregiver access' : 'Personal memory space') : 'Signed out · Locked'}</small>
          </div>
          <span className="chevron" aria-hidden="true">⌄</span>
        </div>

        <div className="nav-label">Workspace</div>

        <nav className="main-nav" aria-label="Main navigation">
          {navItems.map((item) => {
            const isActive =
              item.href === '/'
                ? pathname === '/'
                : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`nav-item ${isActive ? 'active' : ''}`}
                aria-current={isActive ? 'page' : undefined}
              >
                <Icon name={item.icon} size={18} />
                <span>{item.label}</span>
                {item.badge !== undefined && item.badge > 0 && (
                  <i title={`${item.badge} candidate memories pending review`} aria-label={`${item.badge} pending`}>
                    {item.badge}
                  </i>
                )}
              </Link>
            );
          })}
        </nav>

        <div className="sidebar-bottom">
          <div className="privacy-card">
            <div className="privacy-icon">
              <Icon name="shield" size={18} />
            </div>
            <strong>Your memories stay yours.</strong>
            <p>Everything is private to your workspace. You choose what to save.</p>
            <Link href="/settings" style={{ textDecoration: 'none' }}>
              <button type="button" aria-label="Open privacy controls">
                Privacy controls <Icon name="arrow" size={13} />
              </button>
            </Link>
          </div>

          {/* User Profile / Auth State */}
          <div className="profile-row">
            {user ? (
              <>
                {user.avatar_url ? (
                  <img
                    src={user.avatar_url}
                    alt={user.name}
                    className="profile-avatar"
                    style={{ objectFit: 'cover' }}
                  />
                ) : (
                  <div className="profile-avatar">
                    {user.name ? user.name[0].toUpperCase() : 'U'}
                  </div>
                )}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <strong style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 100 }}>
                      {user.name}
                    </strong>
                    <span
                      style={{
                        fontSize: 10,
                        padding: '1px 6px',
                        borderRadius: 'var(--radius-full)',
                        background: user.role === 'caregiver' ? 'var(--info-surface)' : 'var(--primary-surface)',
                        color: user.role === 'caregiver' ? 'var(--info)' : 'var(--primary)',
                        border: `1px solid ${user.role === 'caregiver' ? 'var(--info-border)' : 'var(--primary-border)'}`,
                        fontWeight: 700,
                        textTransform: 'uppercase',
                        letterSpacing: 0.4,
                      }}
                      title={`Role: ${user.role}`}
                    >
                      {user.role === 'caregiver' ? 'Caregiver' : 'Primary'}
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: 8, fontSize: 11.5, marginTop: 3 }}>
                    <button
                      type="button"
                      onClick={() => switchRole(user.role === 'caregiver' ? 'primary_user' : 'caregiver')}
                      style={{ background: 'none', border: 'none', color: 'var(--primary)', cursor: 'pointer', padding: 0, fontWeight: 500 }}
                      title="Switch active role"
                    >
                      Switch to {user.role === 'caregiver' ? 'Primary' : 'Caregiver'}
                    </button>
                    <span style={{ color: 'var(--line-strong)' }}>·</span>
                    <button
                      type="button"
                      onClick={logout}
                      style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: 0 }}
                    >
                      Sign out
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <div style={{ width: '100%' }}>
                <button
                  type="button"
                  className="primary-button"
                  style={{ width: '100%', fontSize: 12.5, minHeight: 36, justifyContent: 'center' }}
                  onClick={() => setShowLoginModal(true)}
                >
                  <Icon name="spark" size={14} /> Sign In
                </button>
              </div>
            )}
          </div>
        </div>
      </aside>

      <main className="main-area" id="main-content">
        <header className="topbar">
          <nav className="breadcrumbs" aria-label="Breadcrumb">
            <span>My memory space</span> <span>/</span> <strong>{currentSection}</strong>
          </nav>
          <div className="topbar-right">
            <div
              className="saved-status"
              title={
                health?.database === 'mongodb'
                  ? 'Connected to MongoDB Atlas vector cluster'
                  : 'Operating in local JSON storage mode'
              }
            >
              <span className={`status-dot ${health?.database === 'mongodb' ? 'ok' : ''}`} />
              {health?.database === 'mongodb' ? 'MongoDB Atlas' : 'Local storage'}
            </div>
            {health?.demo_mode && (
              <div className="demo-chip" title="Demo mode active with synthetic demo records">
                <span /> DEMO MODE
              </div>
            )}
            {/* Theme Toggle Button */}
            <button
              type="button"
              className="theme-toggle-btn"
              aria-label={mounted ? `Switch to ${theme === 'light' ? 'dark' : 'light'} theme` : 'Switch theme'}
              title={mounted ? `Switch to ${theme === 'light' ? 'dark' : 'light'} theme` : 'Switch theme'}
              onClick={toggleTheme}
            >
              <span className="theme-toggle-icon">
                <Icon name={mounted && theme === 'dark' ? 'sun' : 'moon'} size={14} />
              </span>
              <span>{mounted ? (theme === 'dark' ? 'Light' : 'Dark') : 'Theme'}</span>
            </button>

            <button
              type="button"
              className="help-button"
              aria-label="Help and privacy information"
              onClick={() => setShowHelpModal(true)}
            >
              ?
            </button>
          </div>
        </header>

        <div className="content-wrap">
          {children}
        </div>

        <footer className="page-footer">
          <span>
            RecallBridge AI <span className="footer-sep">·</span> A little more in reach.
          </span>
          <span>Consent-first personal memory assistant · Prototype</span>
        </footer>
      </main>

      {/* Help & Privacy Modal */}
      {showHelpModal && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="help-modal-title"
          onClick={() => setShowHelpModal(false)}
        >
          <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 480 }}>
            <button
              type="button"
              className="modal-close"
              aria-label="Close dialog"
              onClick={() => setShowHelpModal(false)}
            >
              ×
            </button>
            <div className="modal-mark">
              <Icon name="shield" size={20} />
            </div>
            <h2 id="help-modal-title">About RecallBridge AI</h2>
            <p className="modal-description">
              RecallBridge AI is a consent-first personal memory assistant designed to help remember key context, preferences, and conversations with loved ones and colleagues.
            </p>
            <div style={{ display: 'grid', gap: 12, fontSize: 13, color: 'var(--text-secondary)', marginBottom: 20 }}>
              <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                <span style={{ color: 'var(--primary)', fontWeight: 700 }}>✓</span>
                <div><strong>100% Private:</strong> Audio and biometric face descriptors are processed strictly in-browser and never persisted without your explicit permission.</div>
              </div>
              <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                <span style={{ color: 'var(--primary)', fontWeight: 700 }}>✓</span>
                <div><strong>Evidence-Backed:</strong> Every extracted memory cites exact quotes from spoken conversations before you approve it.</div>
              </div>
              <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                <span style={{ color: 'var(--primary)', fontWeight: 700 }}>✓</span>
                <div><strong>No Guesswork:</strong> Memories require manual review and attribution before being added to future context.</div>
              </div>
            </div>
            <div className="modal-actions">
              <button
                type="button"
                className="primary-button"
                onClick={() => setShowHelpModal(false)}
              >
                Understood
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
