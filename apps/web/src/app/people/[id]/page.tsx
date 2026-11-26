'use client';

import { use, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import Icon from '@/components/Icons';
import MemoryCard from '@/components/MemoryCard';
import AuthGate from '@/components/AuthGate';
import { useAuth } from '@/components/AuthProvider';
import {
  fetchPerson,
  updatePerson,
  saveFaceTemplates,
  deleteFaceTemplates,
  fetchPersonContext,
  deleteMemory,
  type Person,
  type Memory,
} from '@/lib/api';
import { useFaceRecognition } from '@/lib/faceRecognition';

export default function PersonDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const resolvedParams = use(params);
  const personId = resolvedParams.id;
  const { user } = useAuth();

  const [person, setPerson] = useState<Person | null>(null);
  const [memories, setMemories] = useState<Memory[]>([]);
  const [supersededMemories, setSupersededMemories] = useState<Memory[]>([]);
  const [recentSessions, setRecentSessions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Editing profile fields
  const [displayNameDraft, setDisplayNameDraft] = useState('');
  const [relationshipDraft, setRelationshipDraft] = useState('');
  const [languageDraft, setLanguageDraft] = useState('auto');
  const [notesDraft, setNotesDraft] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  // Face enrollment states
  const [cameraActive, setCameraActive] = useState(false);
  const [capturedSamples, setCapturedSamples] = useState<number[][]>([]);
  const [enrollmentStatus, setEnrollmentStatus] = useState<string>('');
  const [isEnrolling, setIsEnrolling] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const { modelsLoaded, extractFaceDescriptor } = useFaceRecognition();

  const loadData = useCallback(async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const p = await fetchPerson(personId);
      setPerson(p);
      setDisplayNameDraft(p.display_name);
      setRelationshipDraft(p.relationship || '');
      setLanguageDraft(p.preferred_language || 'auto');
      setNotesDraft(p.notes || '');

      const res = await fetchPersonContext(personId);
      setMemories(res.facts || []);
      setSupersededMemories(res.superseded_facts || []);
      setRecentSessions(res.recent_sessions || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load profile');
    } finally {
      setLoading(false);
    }
  }, [personId, user]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Clean up camera on unmount
  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayNameDraft.trim()) return;
    setSavingProfile(true);
    setError('');
    try {
      await updatePerson(personId, {
        display_name: displayNameDraft.trim(),
        relationship: relationshipDraft.trim(),
        preferred_language: languageDraft,
        notes: notesDraft.trim(),
      });
      setSuccessMsg('Profile details updated successfully.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update profile');
    } finally {
      setSavingProfile(false);
    }
  };

  const startEnrollmentCamera = async () => {
    setError('');
    setEnrollmentStatus('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play();
      }
      setCameraActive(true);
      setCapturedSamples([]);
    } catch {
      setError('Could not access camera for enrollment.');
    }
  };

  const stopEnrollmentCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  };

  const captureFrameSample = async () => {
    if (!videoRef.current) return;
    setEnrollmentStatus('Analyzing face sample…');
    const result = await extractFaceDescriptor(videoRef.current);
    if (!result.descriptor) {
      setEnrollmentStatus(result.error || 'No face detected in frame.');
      return;
    }

    const next = [...capturedSamples, result.descriptor];
    setCapturedSamples(next);
    setEnrollmentStatus(`Captured sample ${next.length} of 3. (Vary angle/light slightly)`);
  };

  const finalizeEnrollment = async () => {
    if (capturedSamples.length < 3) {
      setError('Please capture at least 3 quality samples before saving.');
      return;
    }
    setIsEnrolling(true);
    try {
      await saveFaceTemplates(personId, {
        model_id: 'ssd_mobilenetv1',
        model_version: '1.7.15',
        descriptors: capturedSamples,
      });
      stopEnrollmentCamera();
      setEnrollmentStatus('Face descriptors successfully stored!');
      setSuccessMsg('Face templates enrolled successfully.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save face templates.');
    } finally {
      setIsEnrolling(false);
    }
  };

  const handleClearTemplates = async () => {
    if (!window.confirm('Delete all face recognition templates for this person?')) return;
    try {
      await deleteFaceTemplates(personId);
      setSuccessMsg('Face templates cleared.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete face templates.');
    }
  };

  const handleDeleteMemory = async (m: Memory) => {
    if (!window.confirm(`Delete this memory: "${m.claim}"?`)) return;
    try {
      await deleteMemory(m.id);
      setSuccessMsg('Memory deleted.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete memory');
    }
  };

  const hasTemplates = Boolean(person?.face_templates?.length || person?.has_face_templates);

  return (
    <AuthGate
      title="Person Profile"
      description="View and manage private person details, verified facts, and facial biometric templates."
      icon="people"
    >
      {loading ? (
        <div className="loading-line"><span /> Loading profile…</div>
      ) : !person ? (
        <div className="error-banner">
          <span>Person not found.</span>
          <Link href="/people">Back to people</Link>
        </div>
      ) : (
        <>
          <div className="page-toolbar">
        <div>
          <Link href="/people" style={{ textDecoration: 'none', color: 'var(--primary)', fontSize: 13, fontWeight: 600 }}>
            ← Back to all people
          </Link>
          <h2 style={{ marginTop: 8 }}>{person.display_name}</h2>
          <p>{person.relationship || 'Enrolled person'}</p>
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <span
            style={{
              fontSize: 12,
              fontWeight: 650,
              padding: '4px 10px',
              borderRadius: 'var(--radius-full)',
              background: person.consent?.status === 'granted' ? 'var(--success-surface)' : 'var(--warning-surface)',
              color: person.consent?.status === 'granted' ? 'var(--success)' : 'var(--warning)',
              border: `1px solid ${person.consent?.status === 'granted' ? 'var(--success-border)' : 'var(--warning-border)'}`,
            }}
          >
            {person.consent?.status === 'granted' ? '✓ Consent active' : '⚠ Consent revoked'}
          </span>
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
            padding: '12px 16px',
            marginBottom: 20,
            fontSize: 13,
            fontWeight: 500,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <span>✓ {successMsg}</span>
          <button
            type="button"
            onClick={() => setSuccessMsg('')}
            style={{ background: 'none', border: 'none', color: 'inherit', textDecoration: 'underline', cursor: 'pointer' }}
          >
            Dismiss
          </button>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.4fr) minmax(300px, 1fr)', gap: 24 }}>
        {/* Left Column: Face Enrollment & Memories */}
        <div style={{ display: 'grid', gap: 24 }}>
          {/* Face Biometric Enrollment Card */}
          <section className="settings-card" style={{ padding: 22 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span className="stat-icon mint" style={{ width: 34, height: 34, borderRadius: 8 }}>
                  <Icon name="camera" size={18} />
                </span>
                <div>
                  <h3 style={{ margin: 0, fontSize: 16 }}>Face Recognition Template</h3>
                  <small style={{ color: 'var(--text-muted)', fontSize: 12 }}>Client-side MobileNet vector (128-d)</small>
                </div>
              </div>
              <span
                style={{
                  fontSize: 11,
                  padding: '3px 9px',
                  borderRadius: 'var(--radius-full)',
                  background: hasTemplates ? 'var(--success-surface)' : 'var(--surface-subtle)',
                  color: hasTemplates ? 'var(--success)' : 'var(--text-muted)',
                  border: `1px solid ${hasTemplates ? 'var(--success-border)' : 'var(--line)'}`,
                  fontWeight: 650,
                }}
              >
                {hasTemplates ? 'Enrolled' : 'Not enrolled'}
              </span>
            </div>
            <p style={{ margin: '0 0 16px', fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
              Raw camera photos are processed strictly inside your local browser and never sent to or stored on servers. Only anonymized mathematical feature vectors are retained.
            </p>

            {hasTemplates && !cameraActive && (
              <div
                style={{
                  display: 'flex',
                  gap: 12,
                  alignItems: 'center',
                  marginBottom: 16,
                  padding: '10px 14px',
                  background: 'var(--surface-subtle)',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--line)',
                }}
              >
                <span style={{ fontSize: 13, color: 'var(--text-primary)', fontWeight: 500 }}>
                  ✓ 3 sample embeddings active for live camera recognition.
                </span>
                <button
                  type="button"
                  onClick={handleClearTemplates}
                  className="subtle-danger"
                  style={{ marginLeft: 'auto' }}
                >
                  Clear templates
                </button>
              </div>
            )}

            {cameraActive ? (
              <div style={{ background: 'var(--surface-subtle)', border: '1px solid var(--line)', borderRadius: 'var(--radius-lg)', padding: 16 }}>
                <div style={{ width: '100%', height: 260, background: '#000', borderRadius: 'var(--radius-md)', overflow: 'hidden', position: 'relative' }}>
                  <video
                    ref={(el) => {
                      videoRef.current = el;
                      if (el && streamRef.current && el.srcObject !== streamRef.current) {
                        el.srcObject = streamRef.current;
                        el.play().catch(() => {});
                      }
                    }}
                    autoPlay
                    playsInline
                    muted
                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                  />
                  <div
                    style={{
                      position: 'absolute',
                      top: 10,
                      right: 10,
                      background: 'rgba(0,0,0,0.65)',
                      backdropFilter: 'blur(4px)',
                      color: '#fff',
                      padding: '4px 10px',
                      borderRadius: 'var(--radius-full)',
                      fontSize: 12,
                      fontWeight: 600,
                    }}
                  >
                    Samples captured: {capturedSamples.length}/3
                  </div>
                </div>

                {enrollmentStatus && (
                  <div style={{ fontSize: 13, color: 'var(--primary)', margin: '12px 0 6px', fontWeight: 600 }}>
                    {enrollmentStatus}
                  </div>
                )}

                <div style={{ display: 'flex', gap: 10, marginTop: 14, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="primary-button"
                    onClick={captureFrameSample}
                    disabled={capturedSamples.length >= 3}
                  >
                    <Icon name="camera" size={16} /> Capture sample ({capturedSamples.length}/3)
                  </button>
                  {capturedSamples.length >= 3 && (
                    <button
                      type="button"
                      className="primary-button"
                      style={{ background: 'var(--success)', borderColor: 'var(--success)' }}
                      onClick={finalizeEnrollment}
                      disabled={isEnrolling}
                    >
                      {isEnrolling ? 'Saving templates…' : '✓ Save face template'}
                    </button>
                  )}
                  <button
                    type="button"
                    className="outline-button"
                    onClick={stopEnrollmentCamera}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                className="outline-button"
                onClick={startEnrollmentCamera}
                disabled={!modelsLoaded || person.consent?.status !== 'granted'}
              >
                <Icon name="camera" size={16} />{' '}
                {hasTemplates ? 'Re-enroll face with camera' : 'Enroll face with camera'}
              </button>
            )}
          </section>

          {/* Verified memories for this person */}
          <section>
            <div className="section-heading">
              <div>
                <h3 style={{ margin: 0 }}>Verified memories ({memories.length})</h3>
                <p>Approved facts surfaced when this person is recognized in camera view.</p>
              </div>
              <Link href="/memories" style={{ textDecoration: 'none' }}>
                <button type="button" className="text-button">
                  Manage in shelf →
                </button>
              </Link>
            </div>
            <div style={{ display: 'grid', gap: 12 }}>
              {memories.map((m, i) => (
                <MemoryCard
                  key={m.id}
                  memory={m}
                  name={person.display_name}
                  tone={['peach', 'lilac', 'mint'][i % 3]}
                  onDelete={handleDeleteMemory}
                />
              ))}
              {!memories.length && (
                <div className="empty-card" style={{ padding: '28px 18px' }}>
                  <div className="empty-icon">
                    <Icon name="memory" size={20} />
                  </div>
                  <strong>No approved memories yet.</strong>
                  <p>
                    Facts extracted from live conversations with {person.display_name} or added manually will appear here once approved.
                  </p>
                </div>
              )}
            </div>

            {/* Historical Superseded Memories */}
            {supersededMemories.length > 0 && (
              <details
                style={{
                  marginTop: 18,
                  background: 'var(--surface)',
                  border: '1px solid var(--line)',
                  borderRadius: 'var(--radius-lg)',
                  padding: '14px 18px',
                  boxShadow: 'var(--shadow-xs)',
                }}
              >
                <summary style={{ fontSize: 13, fontWeight: 650, color: 'var(--text-secondary)', cursor: 'pointer' }}>
                  📜 Memory History & Replaced Facts ({supersededMemories.length})
                </summary>
                <div style={{ display: 'grid', gap: 10, marginTop: 14 }}>
                  {supersededMemories.map((m) => (
                    <MemoryCard
                      key={m.id}
                      memory={m}
                      name={person.display_name}
                      tone="mint"
                      replacedByClaim={memories.find((x) => x.id === m.superseded_by_memory_id)?.claim}
                      onDelete={handleDeleteMemory}
                    />
                  ))}
                </div>
              </details>
            )}
          </section>

          {/* Recent sessions involving this person */}
          <section>
            <div className="section-heading">
              <div>
                <h3 style={{ margin: 0 }}>Recent conversations ({recentSessions.length})</h3>
                <p>Sessions where {person.display_name} was a participant.</p>
              </div>
            </div>
            <div style={{ display: 'grid', gap: 12 }}>
              {recentSessions.map((s) => (
                <div
                  key={s.id}
                  style={{
                    background: 'var(--surface)',
                    border: '1px solid var(--line)',
                    borderRadius: 'var(--radius-lg)',
                    padding: '16px 20px',
                    boxShadow: 'var(--shadow-xs)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, flexWrap: 'wrap', gap: 8 }}>
                    <span style={{ fontSize: 13, fontWeight: 650, color: 'var(--text-primary)' }}>
                      Session on {new Date(s.started_at).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}
                    </span>
                    <Link href={`/sessions/${s.id}`} style={{ fontSize: 12, color: 'var(--primary)', textDecoration: 'none', fontWeight: 600 }}>
                      View full transcript →
                    </Link>
                  </div>
                  <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                    {s.summary || 'Summary pending or not requested.'}
                  </p>
                </div>
              ))}
              {!recentSessions.length && (
                <div className="empty-card" style={{ padding: '24px 18px' }}>
                  <strong>No recent conversation sessions recorded with {person.display_name}.</strong>
                  <p>Start a session in the Live Assistant when speaking with this person.</p>
                </div>
              )}
            </div>
          </section>
        </div>

        {/* Right column: Edit Profile & Notes */}
        <div>
          <form className="settings-card" onSubmit={handleSaveProfile} style={{ padding: 22, position: 'sticky', top: 80 }}>
            <div className="settings-icon">
              <Icon name="people" size={20} />
            </div>
            <h3 style={{ fontSize: 16, margin: '0 0 6px' }}>Edit Person Profile</h3>
            <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: '0 0 18px', lineHeight: 1.5 }}>
              Keep basic profile attributes, preferred language, and personal context notes up-to-date.
            </p>

            <div style={{ display: 'grid', gap: 14 }}>
              <label htmlFor="edit-display-name" style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)' }}>
                Full Display Name *
                <input
                  id="edit-display-name"
                  required
                  style={{ width: '100%', marginTop: 6, padding: '10px 12px', borderRadius: 'var(--radius-md)', border: '1px solid var(--line-strong)', fontSize: 13 }}
                  value={displayNameDraft}
                  onChange={(e) => setDisplayNameDraft(e.target.value)}
                />
              </label>

              <label htmlFor="edit-relationship" style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)' }}>
                Relationship
                <input
                  id="edit-relationship"
                  style={{ width: '100%', marginTop: 6, padding: '10px 12px', borderRadius: 'var(--radius-md)', border: '1px solid var(--line-strong)', fontSize: 13 }}
                  value={relationshipDraft}
                  onChange={(e) => setRelationshipDraft(e.target.value)}
                  placeholder="e.g. Sister, Colleague, Friend, Caregiver"
                />
              </label>

              <label htmlFor="edit-language" style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)' }}>
                Preferred Language
                <select
                  id="edit-language"
                  style={{ width: '100%', marginTop: 6, padding: '10px 12px', borderRadius: 'var(--radius-md)', border: '1px solid var(--line-strong)', fontSize: 13 }}
                  value={languageDraft}
                  onChange={(e) => setLanguageDraft(e.target.value)}
                >
                  <option value="auto">Auto-detect language</option>
                  <option value="en">English</option>
                  <option value="es">Spanish</option>
                  <option value="hi">Hindi</option>
                  <option value="kn">Kannada</option>
                  <option value="ta">Tamil</option>
                  <option value="fr">French</option>
                </select>
              </label>

              <label htmlFor="edit-notes" style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)' }}>
                Personal Context Notes
                <textarea
                  id="edit-notes"
                  style={{ width: '100%', minHeight: 110, marginTop: 6, padding: '10px 12px', borderRadius: 'var(--radius-md)', border: '1px solid var(--line-strong)', fontSize: 13, resize: 'vertical' }}
                  value={notesDraft}
                  onChange={(e) => setNotesDraft(e.target.value)}
                  placeholder="e.g. Prefers quiet settings, likes gardening, son lives in Seattle…"
                />
              </label>

              <button
                type="submit"
                className="primary-button"
                style={{ marginTop: 8 }}
                disabled={savingProfile || !displayNameDraft.trim()}
              >
                {savingProfile ? 'Saving changes…' : 'Save Profile Changes'}
              </button>
            </div>
          </form>
        </div>
      </div>
      </>
      )}
    </AuthGate>
  );
}
