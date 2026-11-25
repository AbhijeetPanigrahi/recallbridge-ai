'use client';

import { useCallback, useEffect, useState } from 'react';
import Icon from '@/components/Icons';
import InfoTooltip from '@/components/InfoTooltip';
import { useTheme } from '@/components/ThemeProvider';
import AuthGate from '@/components/AuthGate';
import { useAuth } from '@/components/AuthProvider';
import {
  fetchHealth,
  fetchSettings,
  updateSettings,
  fetchAuditEvents,
  exportPrivacyData,
  purgeAllMemories,
  type Health,
  type WorkspaceSettings,
  type AuditEvent,
} from '@/lib/api';

export default function SettingsPage() {
  const { theme, setTheme } = useTheme();
  const { user } = useAuth();
  const [health, setHealth] = useState<Health | null>(null);
  const [, setSettings] = useState<WorkspaceSettings | null>(null);
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [clearing, setClearing] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [exporting, setExporting] = useState(false);

  // Settings drafts
  const [saveTranscripts, setSaveTranscripts] = useState(false);
  const [threshold, setThreshold] = useState(0.55);
  const [prefLang, setPrefLang] = useState('auto');

  const loadAll = useCallback(async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const [h, s, a] = await Promise.all([
        fetchHealth(),
        fetchSettings(),
        fetchAuditEvents(20),
      ]);
      setHealth(h);
      setSettings(s);
      setAuditEvents(a);
      setSaveTranscripts(s.save_full_transcript_by_default);
      setThreshold(s.face_match_threshold);
      setPrefLang(s.preferred_language || 'auto');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not fetch settings and health');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setError('');
    try {
      const updated = await updateSettings({
        save_full_transcript_by_default: saveTranscripts,
        face_match_threshold: Number(threshold),
        preferred_language: prefLang,
      });
      setSettings(updated);
      setSuccessMsg('Settings updated successfully.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save settings');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleExportData = async () => {
    setExporting(true);
    setError('');
    try {
      const data = await exportPrivacyData();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `recallbridge-export-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setSuccessMsg('Privacy export downloaded successfully.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not export workspace data');
    } finally {
      setExporting(false);
    }
  };

  const handleDeleteAllMemories = async () => {
    if (
      !window.confirm(
        'WARNING: This will permanently delete ALL approved and proposed memories in your workspace. Are you sure?'
      )
    ) {
      return;
    }
    setClearing(true);
    setError('');
    try {
      await purgeAllMemories();
      setSuccessMsg('All memories have been permanently deleted from this workspace.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not clear memories');
    } finally {
      setClearing(false);
    }
  };

  return (
    <AuthGate
      title="Settings & Privacy"
      description="Configure biometric sensitivity thresholds, customize appearance, and export or purge data in your private workspace."
      icon="settings"
    >
      <div className="page-toolbar">
        <div>
          <h2>Settings & Privacy</h2>
          <p style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            Privacy controls and system settings.
            <InfoTooltip content="Full control over biometric sensitivity, speech persistence, data isolation, and audit event logs." />
          </p>
        </div>
      </div>

      {loading && (
        <div className="loading-line">
          <span /> Loading workspace settings…
        </div>
      )}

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

      <div className="settings-grid">
        {/* Left Column: Privacy controls and Settings Form */}
        <div style={{ display: 'grid', gap: 20 }}>
          {/* Appearance & Theme Segmented Card */}
          <div className="settings-card">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div className="settings-icon">
                  <Icon name={theme === 'dark' ? 'moon' : 'sun'} size={18} />
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: 15 }}>Appearance & Theme</h3>
                  <p style={{ margin: '2px 0 0', fontSize: 12 }}>Choose your preferred color theme.</p>
                </div>
              </div>

              {/* Sleek Segmented Switcher */}
              <div
                style={{
                  display: 'flex',
                  background: 'var(--surface-subtle)',
                  padding: 4,
                  borderRadius: 'var(--radius-full)',
                  border: '1px solid var(--line)',
                  gap: 4,
                }}
              >
                <button
                  type="button"
                  onClick={() => setTheme('light')}
                  style={{
                    padding: '6px 14px',
                    borderRadius: 'var(--radius-full)',
                    background: theme === 'light' ? 'var(--surface)' : 'transparent',
                    color: theme === 'light' ? 'var(--primary)' : 'var(--text-muted)',
                    fontWeight: theme === 'light' ? 700 : 500,
                    fontSize: 12.5,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    boxShadow: theme === 'light' ? 'var(--shadow-xs)' : 'none',
                    cursor: 'pointer',
                    transition: 'all 0.16s ease',
                  }}
                >
                  <Icon name="sun" size={14} />
                  <span>Light</span>
                </button>

                <button
                  type="button"
                  onClick={() => setTheme('dark')}
                  style={{
                    padding: '6px 14px',
                    borderRadius: 'var(--radius-full)',
                    background: theme === 'dark' ? 'var(--surface-elevated)' : 'transparent',
                    color: theme === 'dark' ? 'var(--primary)' : 'var(--text-muted)',
                    fontWeight: theme === 'dark' ? 700 : 500,
                    fontSize: 12.5,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    boxShadow: theme === 'dark' ? 'var(--shadow-xs)' : 'none',
                    cursor: 'pointer',
                    transition: 'all 0.16s ease',
                  }}
                >
                  <Icon name="moon" size={14} />
                  <span>Dark</span>
                </button>
              </div>
            </div>
          </div>

          <form className="settings-card" onSubmit={handleSaveSettings}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div className="settings-icon">
                <Icon name="settings" size={18} />
              </div>
              <div>
                <h3 style={{ margin: 0, fontSize: 15 }}>Workspace Configuration</h3>
                <p style={{ margin: '2px 0 0', fontSize: 12 }}>Transcription and face recognition thresholds.</p>
              </div>
            </div>

            <div style={{ display: 'grid', gap: 18, marginTop: 4 }}>
              <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer', fontSize: 13, color: 'var(--text-primary)', background: 'var(--surface-subtle)', padding: '12px 14px', borderRadius: 'var(--radius-md)', border: '1px solid var(--line)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <strong>Save full spoken transcripts</strong>
                  <InfoTooltip content="When disabled, spoken audio and transcripts are discarded after memories are extracted." />
                </div>
                <input
                  type="checkbox"
                  checked={saveTranscripts}
                  onChange={(e) => setSaveTranscripts(e.target.checked)}
                  style={{ width: 16, height: 16, accentColor: 'var(--primary)', cursor: 'pointer' }}
                />
              </label>

              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>
                      Face Match Sensitivity
                    </span>
                    <InfoTooltip content="Cosine threshold. Lower is stricter (fewer false positives); 0.55 is recommended." />
                  </div>
                  <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--primary)', background: 'var(--primary-surface)', border: '1px solid var(--primary-border)', padding: '2px 8px', borderRadius: 'var(--radius-full)' }}>
                    {threshold.toFixed(2)}
                  </span>
                </div>
                <input
                  id="threshold-slider"
                  type="range"
                  min="0.30"
                  max="0.75"
                  step="0.05"
                  value={threshold}
                  onChange={(e) => setThreshold(parseFloat(e.target.value))}
                  style={{ width: '100%', accentColor: 'var(--primary)', cursor: 'pointer' }}
                />
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--text-muted)', marginTop: 3 }}>
                  <span>0.30 (Strict)</span>
                  <span>0.55 (Recommended)</span>
                  <span>0.75 (Lenient)</span>
                </div>
              </div>

              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
                  <label htmlFor="pref-lang-select" style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>
                    Preferred Assistant Language
                  </label>
                  <InfoTooltip content="Primary language for speech recognition and memory summarization." />
                </div>
                <select
                  id="pref-lang-select"
                  value={prefLang}
                  onChange={(e) => setPrefLang(e.target.value)}
                  style={{ width: '100%', padding: '8px 12px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--line)', fontSize: 13, background: 'var(--surface)' }}
                >
                  <option value="auto">Auto-detect language</option>
                  <option value="en">English</option>
                  <option value="hi">Hindi (हिंदी)</option>
                  <option value="kn">Kannada (ಕನ್ನಡ)</option>
                  <option value="ta">Tamil (தமிழ்)</option>
                  <option value="es">Spanish</option>
                  <option value="fr">French</option>
                </select>
              </div>

              <div>
                <button
                  type="submit"
                  className="primary-button"
                  disabled={savingSettings}
                  style={{ minWidth: 160 }}
                >
                  {savingSettings ? 'Saving…' : 'Save Settings'}
                </button>
              </div>
            </div>
          </form>

          {/* Privacy & Data Management */}
          <div className="settings-card">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div className="settings-icon">
                <Icon name="shield" size={18} />
              </div>
              <div>
                <h3 style={{ margin: 0, fontSize: 15 }}>Privacy & Data Controls</h3>
                <p style={{ margin: '2px 0 0', fontSize: 12 }}>Export or purge workspace data.</p>
              </div>
            </div>

            <div className="setting-line">
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <b>Export Workspace Archive</b>
                <InfoTooltip content="Download a transparent JSON archive containing all enrolled contacts, verified memories, and sessions." />
              </div>
              <button
                type="button"
                className="outline-button"
                disabled={exporting}
                onClick={handleExportData}
              >
                {exporting ? 'Exporting…' : 'Export JSON'}
              </button>
            </div>

            <div className="setting-line">
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <b style={{ color: 'var(--danger)' }}>Purge All Memories</b>
                <InfoTooltip content="Irreversibly deletes all memories in this workspace. Enrolled people profiles are preserved." />
              </div>
              <button
                type="button"
                className="subtle-danger"
                style={{ cursor: 'pointer', padding: '6px 14px', borderRadius: 'var(--radius-sm)', fontSize: 12.5 }}
                disabled={clearing}
                onClick={handleDeleteAllMemories}
              >
                {clearing ? 'Clearing…' : 'Purge memories'}
              </button>
            </div>
          </div>
        </div>

        {/* Right Column: Service Diagnostics & Audit Log */}
        <div style={{ display: 'grid', gap: 20 }}>
          <div className="settings-card">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <h3 style={{ margin: 0, fontSize: 15 }}>Service Diagnostics</h3>
                <InfoTooltip content="Real-time status of local face models, Gemini Live audio streaming, and database cluster." />
              </div>
              <button
                type="button"
                className="text-button"
                style={{ fontSize: 12, padding: 0 }}
                onClick={loadAll}
              >
                Refresh
              </button>
            </div>

            <div style={{ display: 'grid', gap: 8 }}>
              <div className="readiness-item" style={{ background: 'var(--surface-subtle)', padding: '10px 12px', borderRadius: 'var(--radius-sm)' }}>
                <span className={`readiness-dot ${health?.status === 'ok' ? 'ok' : ''}`} />
                <span>Backend API</span>
                <b style={{ color: health?.status === 'ok' ? 'var(--success)' : 'var(--danger)' }}>
                  {health?.status === 'ok' ? 'Healthy (Port 8000)' : 'Unavailable'}
                </b>
              </div>

              <div className="readiness-item" style={{ background: 'var(--surface-subtle)', padding: '10px 12px', borderRadius: 'var(--radius-sm)' }}>
                <span className="readiness-dot ok" />
                <span>Storage engine</span>
                <b>{health?.database === 'mongodb' ? 'MongoDB Atlas Cluster' : 'Local Workspace JSON'}</b>
              </div>

              <div className="readiness-item" style={{ background: 'var(--surface-subtle)', padding: '10px 12px', borderRadius: 'var(--radius-sm)' }}>
                <span className={`readiness-dot ${health?.live_transcription === 'configured' ? 'ok' : ''}`} />
                <span>Gemini Live Voice</span>
                <b style={{ color: health?.live_transcription === 'configured' ? 'var(--success)' : 'var(--warning)' }}>
                  {health?.live_transcription === 'configured' ? 'Configured & Active' : 'API Key Missing'}
                </b>
              </div>

              <div className="readiness-item" style={{ background: 'var(--surface-subtle)', padding: '10px 12px', borderRadius: 'var(--radius-sm)' }}>
                <span className="readiness-dot ok" />
                <span>Face recognition model</span>
                <b>SSD MobileNet v1 (Browser)</b>
              </div>
            </div>
          </div>

          {/* Recent Audit Log */}
          <div className="settings-card">
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 10 }}>
              <h3 style={{ margin: 0, fontSize: 15 }}>Security & Audit Log</h3>
              <InfoTooltip content="Immutable audit trail of profile creation, memory approvals, consent records, and data purges." />
            </div>

            <div style={{ maxHeight: 260, overflow: 'auto', display: 'grid', gap: 6 }}>
              {auditEvents.map((e) => (
                <div
                  key={e.id}
                  style={{
                    fontSize: 12,
                    padding: '8px 12px',
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--surface-subtle)',
                    border: '1px solid var(--line)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                  }}
                >
                  <div>
                    <strong style={{ color: 'var(--text-primary)', textTransform: 'capitalize' }}>
                      {e.action.replace(/_/g, ' ')}
                    </strong>{' '}
                    <span style={{ color: 'var(--text-muted)' }}>({e.entity_type})</span>
                  </div>
                  <span style={{ color: 'var(--text-muted)', fontSize: 11, fontFamily: 'monospace' }}>
                    {new Date(e.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                  </span>
                </div>
              ))}
              {!auditEvents.length && (
                <div className="quiet-empty" style={{ fontSize: 12, padding: 16 }}>
                  No audit events recorded yet.
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </AuthGate>
  );
}
