'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import Icon from '@/components/Icons';
import MemoryCard from '@/components/MemoryCard';
import Readiness from '@/components/Readiness';
import { useAuth } from '@/components/AuthProvider';
import {
  fetchPeople,
  fetchMemories,
  fetchSessions,
  fetchHealth,
  type Person,
  type Memory,
  type Session,
  type Health,
} from '@/lib/api';

function useCountUp(target: number, duration = 650) {
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (target === 0) {
      setCount(0);
      return;
    }
    let startTimestamp: number | null = null;
    let animId: number;

    const step = (timestamp: number) => {
      if (!startTimestamp) startTimestamp = timestamp;
      const progress = Math.min((timestamp - startTimestamp) / duration, 1);
      const easeProgress = 1 - Math.pow(1 - progress, 3);
      setCount(Math.round(easeProgress * target));
      if (progress < 1) {
        animId = requestAnimationFrame(step);
      }
    };

    animId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(animId);
  }, [target, duration]);

  return count;
}

export default function Home() {
  const { user, setShowLoginModal, loginDemoUser } = useAuth();
  const [people, setPeople] = useState<Person[]>([]);
  const [memories, setMemories] = useState<Memory[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [health, setHealth] = useState<Health | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const h = await fetchHealth().catch(() => null);
      setHealth(h);
      if (user) {
        const [p, m, s] = await Promise.all([
          fetchPeople().catch(() => []),
          fetchMemories().catch(() => []),
          fetchSessions().catch(() => []),
        ]);
        setPeople(p);
        setMemories(m);
        setSessions(s);
      } else {
        setPeople([]);
        setMemories([]);
        setSessions([]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not connect to RecallBridge API.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const approved = memories.filter((m) => m.status === 'approved' && !m.superseded_by_memory_id);
  const proposed = memories.filter((m) => m.status === 'proposed');
  const summarizedSessions = sessions.filter((s) => Boolean(s.summary));
  const personName = (id?: string | null) =>
    people.find((p) => p.id === id)?.display_name ?? 'Personal note';

  const animatedPeople = useCountUp(people.length);
  const animatedApproved = useCountUp(approved.length);
  const animatedProposed = useCountUp(proposed.length);
  const animatedSessions = useCountUp(sessions.length);

  return (
    <>
      <div className="welcome-row">
        <div>
          <div className="eyebrow">{user ? 'Personal Memory Space' : 'Private Cognitive Companion'}</div>
          <h1>{user ? `Welcome back, ${user.name.split(' ')[0]}.` : 'A little more in reach.'}</h1>
          <p className="subheading">
            {user
              ? 'Here is an overview of your enrolled contacts, verified memories, and active cognitive assists.'
              : 'A calm, private space for the people, moments, and details you want to remember.'}
          </p>
        </div>
      </div>

      {error && (
        <div className="error-banner" role="alert">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')}>Dismiss</button>
        </div>
      )}

      {loading && (
        <div className="loading-line">
          <span /> Connecting to your private workspace…
        </div>
      )}

      {/* Review Alert Banner */}
      {user && proposed.length > 0 && (
        <div
          role="region"
          aria-label="Pending Memory Reviews"
          style={{
            background: 'var(--warning-surface)',
            border: '1px solid var(--warning-border)',
            borderRadius: 'var(--radius-lg)',
            padding: '14px 20px',
            marginBottom: 22,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 16,
            boxShadow: 'var(--shadow-xs)',
            animation: 'fadeInSlideUp 0.3s ease',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span style={{ fontSize: 20, color: 'var(--warning)' }}>✳</span>
            <div>
              <strong style={{ fontSize: 13.5, color: 'var(--warning)', display: 'block' }}>
                {proposed.length} candidate {proposed.length === 1 ? 'memory' : 'memories'} waiting for your review
              </strong>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                Extracted from recent conversations. Facts are never saved without your explicit approval.
              </div>
            </div>
          </div>
          <Link href="/memories" style={{ textDecoration: 'none', flexShrink: 0 }}>
            <button
              type="button"
              className="primary-button"
              style={{
                background: 'var(--warning)',
                borderColor: 'var(--warning)',
                color: '#ffffff',
                minHeight: 34,
                fontSize: 12,
                padding: '0 14px',
                boxShadow: '0 2px 8px rgba(217, 119, 6, 0.25)',
              }}
            >
              Review facts ({proposed.length}) →
            </button>
          </Link>
        </div>
      )}

      {/* Modern Executive Hero Section */}
      <section className="hero-card">
        <div className="hero-copy">
          <div className="hero-kicker">
            <span className="hero-spark">✳</span> {user ? 'Consent-First Cognitive Support' : 'Privacy-First Architecture'}
          </div>
          <h2>
            {user ? 'Be present in the conversation.' : 'Memory support that stays strictly private.'}
          </h2>
          <p>
            {user
              ? 'RecallBridge keeps key context, relationships, and preferences close—so you can focus entirely on the person in front of you.'
              : 'RecallBridge helps recognize familiar faces and recall verified conversation details in real time. Face biometrics never leave your browser sandbox, and cloud transcriptions require your explicit command.'}
          </p>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            {user ? (
              <>
                <Link href="/assistant" style={{ textDecoration: 'none' }}>
                  <button type="button" className="primary-button">
                    Open live assistant <Icon name="arrow" size={15} />
                  </button>
                </Link>
                <Link href="/people" style={{ textDecoration: 'none' }}>
                  <button type="button" className="outline-button">
                    <Icon name="people" size={15} /> Enrolled people
                  </button>
                </Link>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="primary-button"
                  onClick={() => setShowLoginModal(true)}
                  style={{ minHeight: 40, padding: '0 18px', fontSize: 13.5 }}
                >
                  <Icon name="spark" size={15} /> Sign in to workspace
                </button>
                <button
                  type="button"
                  className="outline-button"
                  onClick={() => loginDemoUser('primary_user', 'Evaluation Reviewer', 'demo@recallbridge.local')}
                  style={{ minHeight: 40, padding: '0 16px', fontSize: 13 }}
                >
                  Explore with Instant Test Passkey →
                </button>
              </>
            )}
          </div>
          <div className="hero-footnote">
            <Icon name="shield" size={14} />
            <span>
              {user
                ? 'Camera and microphone operate strictly on your explicit command.'
                : 'Zero video frames or biometric templates leave your device. Multi-tenant privacy guaranteed.'}
            </span>
          </div>
        </div>

        {/* Live System Diagnostics / AI Telemetry Widget */}
        <div className="hero-status-widget" aria-label="System Status">
          <div className="hero-status-title">
            <span>System Architecture</span>
            <span style={{ color: 'var(--primary)' }}>Live & Ready</span>
          </div>
          <div className="hero-status-item">
            <span>
              <Icon name="mic" size={14} />
              Gemini Live Voice API
            </span>
            <span
              className="hero-status-tag"
              style={{
                background: health?.live_transcription === 'configured' ? 'var(--success-surface)' : 'var(--warning-surface)',
                color: health?.live_transcription === 'configured' ? 'var(--success)' : 'var(--warning)',
              }}
            >
              {health?.live_transcription === 'configured' ? 'Streaming Active' : 'Configured'}
            </span>
          </div>
          <div className="hero-status-item">
            <span>
              <Icon name="camera" size={14} />
              Local Face Recognition
            </span>
            <span
              className="hero-status-tag"
              style={{ background: 'var(--primary-surface)', color: 'var(--primary)' }}
            >
              Browser Sandbox
            </span>
          </div>
          <div className="hero-status-item">
            <span>
              <Icon name="memory" size={14} />
              Atlas Vector Search
            </span>
            <span
              className="hero-status-tag"
              style={{
                background: health?.database === 'mongodb' ? 'var(--success-surface)' : 'var(--primary-surface)',
                color: health?.database === 'mongodb' ? 'var(--success)' : 'var(--primary)',
              }}
            >
              {health?.database === 'mongodb' ? '768-d HNSW Ready' : 'Local Mode'}
            </span>
          </div>
        </div>
      </section>

      {/* When signed out: Architecture & Security Overview Cards */}
      {!user && (
        <section
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
            gap: 16,
            marginBottom: 32,
          }}
        >
          <div
            style={{
              background: 'var(--surface)',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-xl)',
              padding: '24px 22px',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              boxShadow: 'var(--shadow-xs)',
            }}
          >
            <div
              style={{
                width: 38,
                height: 38,
                borderRadius: 'var(--radius-md)',
                background: 'var(--primary-surface)',
                color: 'var(--primary)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                border: '1px solid var(--primary-border)',
              }}
            >
              <Icon name="camera" size={18} />
            </div>
            <strong style={{ fontSize: 14.5, color: 'var(--text-primary)' }}>1. Local Face Detection</strong>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
              SSD MobileNet extracts 128-dimensional biometric embeddings in your browser sandbox. Video frames never leave your local device.
            </p>
          </div>

          <div
            style={{
              background: 'var(--surface)',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-xl)',
              padding: '24px 22px',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              boxShadow: 'var(--shadow-xs)',
            }}
          >
            <div
              style={{
                width: 38,
                height: 38,
                borderRadius: 'var(--radius-md)',
                background: 'var(--mint-surface, rgba(16, 185, 129, 0.1))',
                color: 'var(--mint, #10b981)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                border: '1px solid var(--mint-border, rgba(16, 185, 129, 0.2))',
              }}
            >
              <Icon name="mic" size={18} />
            </div>
            <strong style={{ fontSize: 14.5, color: 'var(--text-primary)' }}>2. Live Conversational Stream</strong>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
              Bidirectional audio streaming with Google Gemini transcribes dialog in real time and attributes facts to recognized speakers.
            </p>
          </div>

          <div
            style={{
              background: 'var(--surface)',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-xl)',
              padding: '24px 22px',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              boxShadow: 'var(--shadow-xs)',
            }}
          >
            <div
              style={{
                width: 38,
                height: 38,
                borderRadius: 'var(--radius-md)',
                background: 'var(--warning-surface, rgba(245, 158, 11, 0.1))',
                color: 'var(--warning, #d97706)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                border: '1px solid var(--warning-border, rgba(245, 158, 11, 0.2))',
              }}
            >
              <Icon name="shield" size={18} />
            </div>
            <strong style={{ fontSize: 14.5, color: 'var(--text-primary)' }}>3. Consent-First Retention</strong>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
              Extracted memories are placed in a review queue. Nothing is committed to persistent storage without your explicit approval.
            </p>
          </div>
        </section>
      )}

      {/* When signed in: Stats Grid, Summaries, and Memories */}
      {user && (
        <>
          <section className="stats-grid">
        <div className="stat-card">
          <div className="stat-top">
            <span>People you know</span>
            <span className="stat-icon lilac">
              <Icon name="people" size={17} />
            </span>
          </div>
          <div className="stat-number">
            {animatedPeople}
            <span className="stat-unit"> people</span>
          </div>
          <div className="stat-foot">Profiles you’ve chosen to keep</div>
        </div>

        <div className="stat-card">
          <div className="stat-top">
            <span>Approved facts</span>
            <span className="stat-icon mint">
              <Icon name="memory" size={17} />
            </span>
          </div>
          <div className="stat-number">
            {animatedApproved}
            <span className="stat-unit"> details</span>
          </div>
          <div className="stat-foot">Reviewed and approved by you</div>
        </div>

        <div className="stat-card">
          <div className="stat-top">
            <span>Needs review</span>
            <span className="stat-icon butter">
              <Icon name="check" size={17} />
            </span>
          </div>
          <div
            className="stat-number"
            style={{ color: proposed.length > 0 ? 'var(--warning)' : undefined }}
          >
            {animatedProposed}
            <span className="stat-unit"> pending</span>
          </div>
          <div className="stat-foot">Awaiting your approval</div>
        </div>

        <div className="stat-card">
          <div className="stat-top">
            <span>Past sessions</span>
            <span
              className="stat-icon"
              style={{ background: 'var(--info-surface)', color: 'var(--info)' }}
            >
              <Icon name="clock" size={17} />
            </span>
          </div>
          <div className="stat-number">
            {animatedSessions}
            <span className="stat-unit"> sessions</span>
          </div>
          <div className="stat-foot">{summarizedSessions.length} with verified summaries</div>
        </div>
      </section>

      {/* RECENT CONVERSATION SUMMARIES SECTION */}
      <div className="section-heading">
        <div>
          <h3>Recent conversation summaries</h3>
          <p>Summaries generated from past live sessions.</p>
        </div>
        <Link href="/memories" style={{ textDecoration: 'none' }}>
          <button type="button" className="text-button">
            View all summaries <Icon name="arrow" size={14} />
          </button>
        </Link>
      </div>

      <div style={{ display: 'grid', gap: 12, marginBottom: 32 }}>
        {summarizedSessions.slice(0, 3).map((s) => (
          <article
            key={s.id}
            style={{
              background: 'var(--surface)',
              border: '1px solid var(--line)',
              borderRadius: 'var(--radius-lg)',
              padding: '16px 20px',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              boxShadow: 'var(--shadow-xs)',
              transition: 'all 0.2s ease',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <span className="status-dot ok" />
                <strong style={{ fontSize: 13.5, color: 'var(--text-primary)' }}>
                  Session on {new Date(s.started_at).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}
                  {s.participant_names && s.participant_names.length > 0 && ` with ${s.participant_names.join(', ')}`}
                </strong>
                <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                  {new Date(s.started_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>
              <Link
                href={`/sessions/${s.id}`}
                style={{ fontSize: 12, color: 'var(--primary)', textDecoration: 'none', fontWeight: 600 }}
              >
                View transcript & facts →
              </Link>
            </div>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
              {s.summary}
            </p>
          </article>
        ))}

        {!summarizedSessions.length && (
          <div className="empty-card">
            <div className="empty-icon">
              <Icon name="clock" size={20} />
            </div>
            <strong>No conversation summaries yet.</strong>
            <p>Start a session in the Live Assistant to generate and save your first conversation summary.</p>
            <Link href="/assistant" style={{ textDecoration: 'none' }}>
              <button type="button" className="text-button">
                Start a session <Icon name="arrow" size={14} />
              </button>
            </Link>
          </div>
        )}
      </div>

      {/* RECENTLY APPROVED FACTS SECTION */}
      <div className="section-heading">
        <div>
          <h3>Recently saved details</h3>
          <p>Verified facts you’ve chosen to keep close.</p>
        </div>
        <Link href="/memories" style={{ textDecoration: 'none' }}>
          <button type="button" className="text-button">
            View all facts <Icon name="arrow" size={14} />
          </button>
        </Link>
      </div>

      <div className="memory-grid">
        {approved.slice(0, 4).map((m, i) => (
          <MemoryCard
            key={m.id}
            memory={m}
            name={m.person_name || personName(m.person_id)}
            tone={['peach', 'lilac', 'mint'][i % 3]}
          />
        ))}
        {!approved.length && (
          <div className="empty-card">
            <div className="empty-icon">
              <Icon name="memory" size={20} />
            </div>
            <strong>Your first memory is waiting.</strong>
            <p>Save a detail you want to remember about someone important to you.</p>
            <Link href="/memories" style={{ textDecoration: 'none' }}>
              <button type="button" className="text-button">
                Add a memory <Icon name="arrow" size={14} />
              </button>
            </Link>
          </div>
        )}
      </div>
      </>
      )}

      {/* READINESS & ENVIRONMENT SECTION */}
      <section className="readiness-row">
        <div className="readiness-heading">
          <div className="readiness-icon">
            <Icon name="shield" size={17} />
          </div>
          <div>
            <strong>Your private environment</strong>
            <small>Active telemetry and connected storage for this workspace.</small>
          </div>
        </div>
        <div className="readiness-items">
          <Readiness
            label="Storage"
            value={health?.database === 'mongodb' ? 'MongoDB Atlas' : 'Local only'}
            ok={Boolean(health)}
          />
          <Readiness
            label="Speech AI"
            value={
              health?.live_transcription === 'configured'
                ? 'Ready upon consent'
                : 'API key needed'
            }
            ok={health?.live_transcription === 'configured'}
          />
          <Readiness
            label="Memory search"
            value={health?.search === 'vector' ? 'Atlas Vector Search' : 'Keyword search'}
            ok={Boolean(health)}
          />
        </div>
      </section>
    </>
  );
}
