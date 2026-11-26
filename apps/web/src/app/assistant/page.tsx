'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  fetchHealth,
  createSession,
  stopSession as apiStopSession,
  fetchFaceTemplates,
  fetchPersonContext,
  updateMemory,
  fetchSettings,
  deleteSession as apiDeleteSession,
  finalizeSession,
  updateSessionSpeakerMappings,
  checkMemoryConflict,
  resolveMemoryConflict,
  type Memory,
  type ConflictCheckResponse,
  type ConflictItem,
} from '@/lib/api';
import { useFaceRecognition, type FaceMatchResult, type DetectedFace } from '@/lib/faceRecognition';
import Icon from '@/components/Icons';
import InfoTooltip from '@/components/InfoTooltip';
import ConflictModal from '@/components/ConflictModal';
import AudioWaveform from '@/components/AudioWaveform';
import AuthGate from '@/components/AuthGate';

type Caption = { id: string; text: string; received_at?: string };

const API = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:8000';

function pcm16At16k(input: Float32Array, inputRate: number): Int16Array {
  const ratio = inputRate / 16000;
  const length = Math.floor(input.length / ratio);
  const output = new Int16Array(length);
  for (let i = 0; i < length; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(Math.floor((i + 1) * ratio), input.length);
    let sum = 0;
    for (let j = start; j < end; j++) sum += input[j];
    const sample = Math.max(-1, Math.min(1, sum / Math.max(1, end - start)));
    output[i] = sample < 0 ? sample * 32768 : sample * 32767;
  }
  return output;
}

function base64Pcm(samples: Int16Array) {
  const bytes = new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + 0x8000, bytes.length)));
  }
  return btoa(binary);
}

export default function AssistantPage() {
  // Recognition / Camera states
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [faceTemplates, setFaceTemplates] = useState<any[]>([]);
  const [currentMatch, setCurrentMatch] = useState<FaceMatchResult | null>(null);
  const [detectedFaces, setDetectedFaces] = useState<DetectedFace[]>([]);
  const [sessionRecognizedPeople, setSessionRecognizedPeople] = useState<Map<string, { id: string; display_name: string }>>(new Map());
  const [contextMemories, setContextMemories] = useState<Memory[]>([]);
  const [contextPersonId, setContextPersonId] = useState<string>('');

  // Manual fallback override
  const [manualPersonId, setManualPersonId] = useState('');

  // Audio / Caption states
  const [consented, setConsented] = useState(false);
  const [state, setState] = useState('idle');
  const [captions, setCaptions] = useState<Caption[]>([]);
  const [interim, setInterim] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Post-session review states
  const [finalizing, setFinalizing] = useState(false);
  const [finalizeResult, setFinalizeResult] = useState<any>(null);
  const [showReviewModal, setShowReviewModal] = useState(false);
  const [reviewedMemories, setReviewedMemories] = useState<Record<string, 'approved' | 'rejected'>>({});
  const [assignedPeople, setAssignedPeople] = useState<Record<string, string>>({});
  const [conflictResults, setConflictResults] = useState<Record<string, ConflictCheckResponse>>({});
  const [resolvingConflictId, setResolvingConflictId] = useState<string | null>(null);
  const [activeConflictModal, setActiveConflictModal] = useState<{
    memoryId: string;
    personId: string;
    personName: string;
    claim: string;
    category: string;
    conflicts: ConflictItem[];
  } | null>(null);
  const [speakerMappings, setSpeakerMappings] = useState<Record<string, string | null>>({});
  const [updatingMappings, setUpdatingMappings] = useState(false);
  const [optInSaveTranscript, setOptInSaveTranscript] = useState<boolean>(false);
  const [discarding, setDiscarding] = useState<boolean>(false);

  // References
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const muteRef = useRef<GainNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const captionListRef = useRef<HTMLDivElement | null>(null);
  const sessionIdRef = useRef('');
  const sequenceRef = useRef(0);
  const manualStopRef = useRef(false);
  const recognitionIntervalRef = useRef<any>(null);
  const [copiedTranscript, setCopiedTranscript] = useState(false);

  // Audio buffering & resilient reconnection states
  const audioBufferRef = useRef<Array<{ sequence: number; data_base64: string }>>([]);
  const reconnectAttemptsRef = useRef(0);
  const heartbeatTimerRef = useRef<any>(null);
  const isReconnectingRef = useRef(false);
  const [connectionNotice, setConnectionNotice] = useState<string>('');

  const [preferredLang, setPreferredLang] = useState<string>('auto');

  // Auto-scroll transcript container as speech streams in
  useEffect(() => {
    if (captionListRef.current) {
      captionListRef.current.scrollTop = captionListRef.current.scrollHeight;
    }
  }, [captions, interim]);

  const copyLiveTranscript = () => {
    const fullText = captions.map((c) => c.text).join('\n');
    if (fullText) {
      navigator.clipboard.writeText(fullText).then(() => {
        setCopiedTranscript(true);
        setTimeout(() => setCopiedTranscript(false), 2000);
      });
    }
  };

  const { modelsLoaded, modelLoadingError, extractFaceDescriptor, matchDescriptor, detectAndRecognizeFaces } =
    useFaceRecognition();

  // Load enrolled templates and workspace settings on mount
  useEffect(() => {
    fetchFaceTemplates()
      .then((res) => {
        // Group templates by person
        const grouped: Record<string, { person_id: string; display_name: string; descriptors: number[][] }> = {};
        for (const tmpl of res.templates || []) {
          if (!grouped[tmpl.person_id]) {
            grouped[tmpl.person_id] = {
              person_id: tmpl.person_id,
              display_name: tmpl.display_name ?? 'Enrolled person',
              descriptors: [] as number[][],
            };
          }
          if (Array.isArray(tmpl.descriptors)) {
            grouped[tmpl.person_id].descriptors.push(...tmpl.descriptors);
          } else if (Array.isArray(tmpl.descriptor)) {
            grouped[tmpl.person_id].descriptors.push(tmpl.descriptor);
          }
        }
        setFaceTemplates(Object.values(grouped));
      })
      .catch(() => {});

    fetchSettings()
      .then((s) => {
        setOptInSaveTranscript(Boolean(s.save_full_transcript_by_default));
        if (s.preferred_language) {
          setPreferredLang(s.preferred_language);
        }
      })
      .catch(() => {});
  }, []);

  // Stop camera tracks cleanly
  const stopCamera = useCallback(() => {
    if (recognitionIntervalRef.current) {
      clearInterval(recognitionIntervalRef.current);
      recognitionIntervalRef.current = null;
    }
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((t) => t.stop());
      cameraStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    if (canvasRef.current) {
      const ctx = canvasRef.current.getContext('2d');
      if (ctx) ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
    }
    setCameraActive(false);
    setCurrentMatch(null);
    setDetectedFaces([]);
  }, []);

  // Start Camera with Multi-Face Detection and Tracking
  const startCamera = async () => {
    setCameraError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
      });
      cameraStreamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play();
      }
      setCameraActive(true);

      // Begin periodic multi-face detection and tracking loop (every 600ms)
      recognitionIntervalRef.current = setInterval(async () => {
        if (!videoRef.current || videoRef.current.paused || videoRef.current.ended) return;
        const res = await detectAndRecognizeFaces(videoRef.current, faceTemplates, 0.55, 0.05);
        setDetectedFaces(res.faces);

        // Accumulate unique enrolled people recognized during this session
        const newlyRecognized: Array<{ id: string; display_name: string }> = [];
        for (const face of res.faces) {
          if (face.match.person_id && face.match.display_name) {
            newlyRecognized.push({
              id: face.match.person_id,
              display_name: face.match.display_name,
            });
          }
        }

        if (newlyRecognized.length > 0) {
          setSessionRecognizedPeople((prev) => {
            const next = new Map(prev);
            for (const p of newlyRecognized) {
              if (!next.has(p.id)) next.set(p.id, p);
            }
            return next;
          });

          // Fetch context for the primary visible person if not already selected
          const primary = newlyRecognized[0];
          setContextPersonId((prev) => {
            if (!prev || !newlyRecognized.some((p) => p.id === prev)) {
              fetchPersonContext(primary.id)
                .then((m: any) => setContextMemories(m.facts || []))
                .catch(() => {});
              return primary.id;
            }
            return prev;
          });
        }

        if (res.faces.length > 0) {
          const topMatch = res.faces.find((f) => f.match.person_id) || res.faces[0];
          setCurrentMatch(topMatch.match);
        } else {
          setCurrentMatch(null);
        }

        // Draw bounding boxes on transparent canvas overlay
        const canvas = canvasRef.current;
        const video = videoRef.current;
        if (canvas && video && video.videoWidth && video.videoHeight) {
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            for (const face of res.faces) {
              const { x, y, width, height } = face.box;
              const isMatched = Boolean(face.match.person_id);
              const isAmbiguous = face.match.is_ambiguous;
              const color = isMatched ? '#10b981' : isAmbiguous ? '#f59e0b' : '#9ca3af';

              // Bounding box
              ctx.strokeStyle = color;
              ctx.lineWidth = 3;
              ctx.strokeRect(x, y, width, height);

              // Pill label
              const label = isMatched
                ? `${face.match.display_name} · ${face.match.confidence.toUpperCase()}`
                : isAmbiguous
                ? 'Ambiguous match'
                : 'Unknown face';

              ctx.font = 'bold 12px sans-serif';
              const textWidth = ctx.measureText(label).width;
              const badgeY = Math.max(0, y - 22);
              ctx.fillStyle = color;
              ctx.fillRect(x, badgeY, textWidth + 14, 22);
              ctx.fillStyle = '#ffffff';
              ctx.fillText(label, x + 7, badgeY + 15);
            }
          }
        }
      }, 600);
    } catch (err) {
      setCameraError(
        err instanceof DOMException && err.name === 'NotAllowedError'
          ? 'Camera permission denied.'
          : 'Could not start camera.'
      );
    }
  };

  // Audio Release
  const releaseMicrophone = useCallback(() => {
    if (heartbeatTimerRef.current) {
      clearInterval(heartbeatTimerRef.current);
      heartbeatTimerRef.current = null;
    }
    if (processorRef.current) processorRef.current.disconnect();
    if (muteRef.current) muteRef.current.disconnect();
    if (analyserRef.current) analyserRef.current.disconnect();
    micStreamRef.current?.getTracks().forEach((track) => track.stop());
    micStreamRef.current = null;
    processorRef.current = null;
    muteRef.current = null;
    analyserRef.current = null;
    const context = audioContextRef.current;
    audioContextRef.current = null;
    if (context && context.state !== 'closed') void context.close();
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopCamera();
      releaseMicrophone();
      manualStopRef.current = true;
      if (sessionIdRef.current) {
        void apiStopSession(sessionIdRef.current).catch(() => {});
      }
      if (socketRef.current?.readyState === WebSocket.OPEN) {
        socketRef.current.send(JSON.stringify({ type: 'stop' }));
        socketRef.current.close();
      }
    };
  }, [stopCamera, releaseMicrophone]);

  async function stopLiveSession() {
    manualStopRef.current = true;
    releaseMicrophone();
    const socket = socketRef.current;
    if (socket?.readyState === WebSocket.OPEN) {
      setState('stopping');
      socket.send(JSON.stringify({ type: 'stop' }));
      window.setTimeout(() => {
        if (socket.readyState === WebSocket.OPEN) socket.close();
      }, 2500);
    } else {
      setState('stopped');
    }
    if (sessionIdRef.current) {
      try {
        await apiStopSession(sessionIdRef.current);
      } catch {}
    }
  }

  async function finalizeCurrentSession() {
    // Collect all available text from captions or current interim
    const allSegments = [...captions];
    if (!allSegments.length && interim.trim()) {
      allSegments.push({ id: crypto.randomUUID(), text: interim.trim() });
    }
    if (!sessionIdRef.current || !allSegments.length) return;

    setFinalizing(true);
    setError('');
    try {
      // Collect all participants: people recognised during session + manual selection
      const participants = Array.from(sessionRecognizedPeople.keys());
      if (manualPersonId && !participants.includes(manualPersonId)) {
        participants.push(manualPersonId);
      }

      const data = await finalizeSession(sessionIdRef.current, {
        transcript_segments: allSegments.map((c, i) => ({
          text: c.text,
          start_ms: i * 1000,
          end_ms: (i + 1) * 1000,
        })),
        participant_person_ids: participants,
        save_transcript: optInSaveTranscript,
        speaker_mappings: speakerMappings,
      });

      setFinalizeResult(data);

      // Pre-fill initial speaker mappings from response
      const initialMappings: Record<string, string | null> = {};
      const detectedSpeakers = data.speakers || ['Speaker 1'];
      for (const spk of detectedSpeakers) {
        initialMappings[spk] = data.speaker_mappings?.[spk] || null;
      }
      setSpeakerMappings(initialMappings);

      // Pre-fill assignedPeople for candidate memories based on speaker mapping, mentioned name, or active camera participant
      const initialAssigned: Record<string, string> = {};
      for (const m of data.proposed_memories || []) {
        if (m.person_id) {
          initialAssigned[m.id] = m.person_id;
        } else if (m.speaker_id && initialMappings[m.speaker_id]) {
          initialAssigned[m.id] = initialMappings[m.speaker_id]!;
        } else if (m.person_name_mentioned) {
          const mentionedLower = m.person_name_mentioned.toLowerCase();
          const matched = faceTemplates.find(
            (p) => p.display_name.toLowerCase() === mentionedLower
          );
          if (matched) initialAssigned[m.id] = matched.person_id;
        } else if (participants.length === 1) {
          initialAssigned[m.id] = participants[0];
        }
      }
      setAssignedPeople(initialAssigned);
      setConflictResults({});

      // Proactively check conflicts for all proposed memories with an assigned person
      for (const m of data.proposed_memories || []) {
        const pid = initialAssigned[m.id];
        if (pid) {
          checkMemoryConflict({ proposed_memory_id: m.id, person_id: pid })
            .then((res) => setConflictResults((prev) => ({ ...prev, [m.id]: res })))
            .catch(() => {});
        }
      }

      setShowReviewModal(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Finalization failed');
    } finally {
      setFinalizing(false);
    }
  }

  async function handleSpeakerMappingChange(speakerId: string, personId: string | null) {
    const updated = { ...speakerMappings, [speakerId]: personId || null };
    setSpeakerMappings(updated);

    // Update assignedPeople for memories associated with this speaker
    setAssignedPeople((prev) => {
      const next = { ...prev };
      if (finalizeResult?.proposed_memories) {
        for (const m of finalizeResult.proposed_memories) {
          const spk = m.speaker_id || 'Speaker 1';
          if (spk === speakerId) {
            if (personId) {
              next[m.id] = personId;
            } else {
              delete next[m.id];
            }
          }
        }
      }
      return next;
    });

    // Update mappings on the backend
    if (finalizeResult?.session_id) {
      setUpdatingMappings(true);
      try {
        const res = await updateSessionSpeakerMappings(finalizeResult.session_id, updated);
        if (res.updated_memories && finalizeResult) {
          setFinalizeResult({
            ...finalizeResult,
            speaker_mappings: updated,
            proposed_memories: res.updated_memories,
          });
          for (const m of res.updated_memories) {
            const targetPid = m.person_id || (m.speaker_id ? updated[m.speaker_id] : null);
            if (targetPid) {
              checkMemoryConflict({ proposed_memory_id: m.id, person_id: targetPid })
                .then((cr) => setConflictResults((prev) => ({ ...prev, [m.id]: cr })))
                .catch(() => {});
            }
          }
        }
      } catch (err) {
        console.error('Could not update speaker mapping on server:', err);
      } finally {
        setUpdatingMappings(false);
      }
    }
  }

  async function refreshActiveSidebarContext() {
    if (!contextPersonId) return;
    try {
      const ctx: any = await fetchPersonContext(contextPersonId);
      setContextMemories(ctx.facts || []);
    } catch {}
  }

  async function handleAssignPersonPostSession(memoryId: string, personId: string) {
    setAssignedPeople((prev) => ({ ...prev, [memoryId]: personId }));
    if (!personId) {
      setConflictResults((prev) => {
        const next = { ...prev };
        delete next[memoryId];
        return next;
      });
      return;
    }
    try {
      const res = await checkMemoryConflict({
        proposed_memory_id: memoryId,
        person_id: personId,
      });
      setConflictResults((prev) => ({ ...prev, [memoryId]: res }));
    } catch {
      // Fallback silently
    }
  }

  async function handleResolvePostSessionConflict(
    memoryId: string,
    action: 'replace_existing' | 'keep_both' | 'reject_new',
    existingMemoryId?: string
  ) {
    setResolvingConflictId(memoryId);
    try {
      const selectedPersonId = assignedPeople[memoryId] || undefined;
      await resolveMemoryConflict(
        memoryId,
        action,
        existingMemoryId,
        selectedPersonId,
      );
      setConflictResults((prev) => {
        const next = { ...prev };
        delete next[memoryId];
        return next;
      });
      setActiveConflictModal(null);
      setReviewedMemories((prev) => ({
        ...prev,
        [memoryId]: action === 'reject_new' ? 'rejected' : 'approved',
      }));
      await refreshActiveSidebarContext();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to resolve memory conflict');
    } finally {
      setResolvingConflictId(null);
    }
  }

  function openPostSessionConflictPopup(m: any, personId: string, conflicts: ConflictItem[]) {
    const pName = faceTemplates.find((p) => p.person_id === personId)?.display_name || 'this contact';
    setActiveConflictModal({
      memoryId: m.id,
      personId,
      personName: pName,
      claim: m.claim,
      category: m.category,
      conflicts,
    });
  }

  async function handleReviewMemory(memory: any, action: 'approved' | 'rejected') {
    const memoryId = memory.id;
    try {
      const selectedPersonId = assignedPeople[memoryId] !== undefined ? assignedPeople[memoryId] : null;
      if (action === 'approved' && selectedPersonId) {
        let conflictInfo = conflictResults[memoryId];
        if (!conflictInfo) {
          conflictInfo = await checkMemoryConflict({
            proposed_memory_id: memoryId,
            person_id: selectedPersonId,
          });
          setConflictResults((prev) => ({ ...prev, [memoryId]: conflictInfo }));
        }
        if (conflictInfo?.has_conflicts && conflictInfo.conflicts.length > 0) {
          openPostSessionConflictPopup(memory, selectedPersonId, conflictInfo.conflicts);
          return;
        }
      }
      await updateMemory(memoryId, {
        status: action,
        person_id: action === 'approved' ? selectedPersonId : null,
      });
      setReviewedMemories((prev) => ({ ...prev, [memoryId]: action }));
      await refreshActiveSidebarContext();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update memory status');
    }
  }

  async function handleDiscardSession() {
    if (!window.confirm('Discard this entire session? Any unapproved proposed facts and session records will be deleted.')) {
      return;
    }
    setDiscarding(true);
    try {
      if (sessionIdRef.current) {
        await apiDeleteSession(sessionIdRef.current);
      }
      setFinalizeResult(null);
      setShowReviewModal(false);
      setCaptions([]);
      setInterim('');
      sessionIdRef.current = '';
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not discard session');
    } finally {
      setDiscarding(false);
    }
  }

  async function startLiveSession() {
    if (!consented) {
      setError('Please review and check the recording consent agreement first.');
      return;
    }
    setBusy(true);
    setError('');
    setCaptions([]);
    setInterim('');
    setFinalizeResult(null);
    setShowReviewModal(false);
    setReviewedMemories({});
    setState('requesting permission');
    manualStopRef.current = false;
    let createdId = '';

    try {
      const readiness = await fetchHealth();
      if (readiness.live_transcription !== 'configured') {
        throw new Error(
          'Live captions require GEMINI_API_KEY in the API environment. No audio was captured.'
        );
      }

      const initialParticipants = Array.from(sessionRecognizedPeople.keys());
      if (currentMatch?.person_id && !initialParticipants.includes(currentMatch.person_id)) {
        initialParticipants.push(currentMatch.person_id);
      }
      if (manualPersonId && !initialParticipants.includes(manualPersonId)) {
        initialParticipants.push(manualPersonId);
      }

      const session = await createSession({
        participant_person_ids: initialParticipants,
        recording_consent: true,
        transcript_saved: false,
      });

      createdId = session.id;
      sessionIdRef.current = session.id;
      sequenceRef.current = 0;
      audioBufferRef.current = [];
      reconnectAttemptsRef.current = 0;
      isReconnectingRef.current = false;
      setConnectionNotice('');

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
      });
      micStreamRef.current = stream;

      const connectWebSocket = () => {
        const socketUrl = new URL('/ws/transcription', API);
        socketUrl.protocol = socketUrl.protocol === 'https:' ? 'wss:' : 'ws:';
        setState(isReconnectingRef.current ? 'reconnecting' : 'connecting');

        const socket = new WebSocket(socketUrl);
        socketRef.current = socket;

        // Clear any old heartbeat
        if (heartbeatTimerRef.current) {
          clearInterval(heartbeatTimerRef.current);
          heartbeatTimerRef.current = null;
        }

        socket.onopen = async () => {
          reconnectAttemptsRef.current = 0;
          isReconnectingRef.current = false;
          setConnectionNotice('');
          setState('listening');

          // 1. Send start handshake with user-configured language preference
          const languageCodes = preferredLang && preferredLang !== 'auto'
            ? [preferredLang === 'hi' ? 'hi-IN' : preferredLang === 'en' ? 'en-US' : preferredLang]
            : [];

          socket.send(
            JSON.stringify({
              type: 'start',
              session_id: sessionIdRef.current,
              sample_rate: 16000,
              channels: 1,
              encoding: 'pcm_s16le',
              language_codes: languageCodes,
            })
          );

          // 2. Flush any buffered audio chunks accumulated during brief disconnect
          if (audioBufferRef.current.length > 0) {
            const buffered = [...audioBufferRef.current];
            audioBufferRef.current = [];
            for (const chunk of buffered) {
              if (socket.readyState === WebSocket.OPEN) {
                socket.send(
                  JSON.stringify({
                    type: 'audio_chunk',
                    sequence: chunk.sequence,
                    data_base64: chunk.data_base64,
                  })
                );
              }
            }
          }

          // 3. Heartbeat ping/pong every 10 seconds to detect network drops
          heartbeatTimerRef.current = setInterval(() => {
            if (socket.readyState === WebSocket.OPEN) {
              socket.send(JSON.stringify({ type: 'ping', timestamp: Date.now() }));
            }
          }, 10000);

          // 4. Initialize Web Audio pipeline only if not already active
          if (!audioContextRef.current) {
            const context = new (window.AudioContext || (window as any).webkitAudioContext)();
            audioContextRef.current = context;
            if (context.state === 'suspended') {
              await context.resume();
            }
            const source = context.createMediaStreamSource(stream);
            try {
              const analyser = context.createAnalyser();
              analyser.fftSize = 64;
              analyserRef.current = analyser;
              source.connect(analyser);
            } catch {}
            const processor = context.createScriptProcessor(4096, 1, 1);
            processorRef.current = processor;
            const mute = context.createGain();
            mute.gain.value = 0;
            muteRef.current = mute;

            processor.onaudioprocess = (event) => {
              const pcm = pcm16At16k(event.inputBuffer.getChannelData(0), context.sampleRate);
              if (!pcm.length) return;
              const currentSeq = sequenceRef.current++;
              const chunkData = {
                sequence: currentSeq,
                data_base64: base64Pcm(pcm),
              };

              const currentSock = socketRef.current;
              if (currentSock && currentSock.readyState === WebSocket.OPEN) {
                currentSock.send(
                  JSON.stringify({
                    type: 'audio_chunk',
                    ...chunkData,
                  })
                );
              } else if (!manualStopRef.current) {
                // Buffer audio in client memory during blips (up to 150 chunks ~ 30 seconds)
                if (audioBufferRef.current.length < 150) {
                  audioBufferRef.current.push(chunkData);
                }
              }
            };

            source.connect(processor);
            processor.connect(mute);
            mute.connect(context.destination);
          }
        };

        socket.onmessage = (event) => {
          const msg = JSON.parse(String(event.data));
          if (msg.type === 'pong') return; // Heartbeat healthy
          if (msg.type === 'status') setState(msg.status ?? 'listening');
          if (msg.type === 'caption_interim') setInterim(msg.text ?? '');
          if (msg.type === 'caption_final' && msg.text) {
            setCaptions((prev) => [
              ...prev,
              { id: msg.segment_id ?? crypto.randomUUID(), text: msg.text, received_at: msg.received_at },
            ]);
            setInterim('');
          }
          if (msg.type === 'error') {
            setError(msg.message ?? 'Live transcription error.');
            setState('error');
            releaseMicrophone();
          }
        };

        socket.onerror = () => {
          // Socket error handled in onclose
        };

        socket.onclose = () => {
          if (heartbeatTimerRef.current) {
            clearInterval(heartbeatTimerRef.current);
            heartbeatTimerRef.current = null;
          }

          if (manualStopRef.current) {
            releaseMicrophone();
            setState('stopped');
            return;
          }

          // Automatic Exponential Backoff Reconnection (up to 5 attempts)
          if (reconnectAttemptsRef.current < 5) {
            const attempt = reconnectAttemptsRef.current + 1;
            reconnectAttemptsRef.current = attempt;
            isReconnectingRef.current = true;
            const delay = Math.min(1000 * Math.pow(1.5, attempt - 1), 6000);
            setConnectionNotice(`Network blip detected. Reconnecting in ${(delay / 1000).toFixed(1)}s (attempt ${attempt}/5)...`);
            setState('reconnecting');
            setTimeout(() => {
              if (!manualStopRef.current) {
                connectWebSocket();
              }
            }, delay);
          } else {
            setConnectionNotice('');
            setError('Connection lost after multiple retry attempts. Speech buffer saved.');
            releaseMicrophone();
            if (sessionIdRef.current) {
              void apiStopSession(sessionIdRef.current).catch(() => {});
            }
            setState('error');
          }
        };
      };

      connectWebSocket();
    } catch (err) {
      releaseMicrophone();
      if (createdId) void apiStopSession(createdId).catch(() => {});
      setState('error');
      setError(
        err instanceof DOMException && err.name === 'NotAllowedError'
          ? 'Microphone permission denied.'
          : err instanceof Error
          ? err.message
          : 'Failed to start session.'
      );
    } finally {
      setBusy(false);
    }
  }

  const running = ['connecting', 'listening', 'reconnecting', 'stopping'].includes(state);

  return (
    <AuthGate
      title="Live Assistant"
      description="Start real-time facial recognition and streaming Gemini Live voice sessions in your private memory space."
      icon="spark"
    >
      <div className="assistant-layout">
      <div className="assistant-main">
        <div className="page-toolbar">
          <div>
            <h2>Stay with the moment.</h2>
            <p style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              Camera recognition and Gemini Live transcription.
              <InfoTooltip content="All video frames are processed on-device. Audio streams directly to Gemini Live over a secure connection." />
            </p>
          </div>
          <span className={`mode-pill ${state === 'listening' ? '' : 'muted'}`}>
            {state.toUpperCase()}
          </span>
        </div>

        {connectionNotice && (
          <div style={{ padding: '8px 12px', background: 'rgba(234, 179, 8, 0.15)', color: '#eab308', borderRadius: 8, fontSize: 13, marginBottom: 12, display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ animation: 'pulse 1.5s infinite' }}>●</span>
            <span>{connectionNotice}</span>
          </div>
        )}

        {/* Camera Face Recognition Panel */}
        <div className="camera-panel">
          {cameraActive ? (
            <div style={{ position: 'relative', width: '100%', minHeight: 320, background: '#000', borderRadius: 'var(--radius-md)', overflow: 'hidden' }}>
              <video
                ref={(el) => {
                  videoRef.current = el;
                  if (el && cameraStreamRef.current && el.srcObject !== cameraStreamRef.current) {
                    el.srcObject = cameraStreamRef.current;
                    el.play().catch(() => {});
                  }
                }}
                autoPlay
                playsInline
                muted
                style={{ width: '100%', height: '320px', objectFit: 'cover', display: 'block' }}
              />
              <canvas
                ref={canvasRef}
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  width: '100%',
                  height: '100%',
                  pointerEvents: 'none',
                }}
              />
              <div
                style={{
                  position: 'absolute',
                  top: 12,
                  right: 12,
                  background: 'rgba(15, 23, 42, 0.85)',
                  color: '#fff',
                  padding: '5px 12px',
                  borderRadius: 'var(--radius-full)',
                  fontSize: 12,
                  fontWeight: 600,
                  backdropFilter: 'blur(8px)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  boxShadow: 'var(--shadow-sm)',
                  border: '1px solid rgba(255, 255, 255, 0.1)',
                }}
              >
                <span className={`status-dot ${detectedFaces.length > 0 ? 'ok' : 'muted-dot'}`} />
                {detectedFaces.length > 0
                  ? `${detectedFaces.length} face${detectedFaces.length > 1 ? 's' : ''} (${
                      detectedFaces.filter((f) => f.match.person_id).length
                    } recognized)`
                  : 'Scanning faces…'}
              </div>
            </div>
          ) : (
            <div className="camera-placeholder">
              <div className="camera-circle">
                <Icon name="camera" size={24} />
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <strong>Private Camera Recognition</strong>
                <InfoTooltip content="On-device face recognition matches against enrolled profiles in this workspace only. Video frames never leave your browser sandbox." />
              </div>
              <p style={{ margin: '4px 0 16px', fontSize: 13, color: 'var(--text-muted)' }}>
                Scan faces to automatically surface relevant facts and preferences.
              </p>
              <button
                type="button"
                className="primary-button"
                onClick={startCamera}
                disabled={!modelsLoaded}
              >
                <Icon name="camera" size={16} />{' '}
                {modelsLoaded ? 'Start camera recognition' : 'Loading face models…'}
              </button>
            </div>
          )}

          <div className="camera-footer">
            <span style={{ fontSize: 12.5, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 8 }}>
              {detectedFaces.length > 0 ? (
                <>
                  <span className="status-dot ok" />
                  {detectedFaces.filter((f) => f.match.person_id).length > 0
                    ? `Recognized: ${detectedFaces
                        .filter((f) => f.match.person_id)
                        .map((f) => f.match.display_name)
                        .join(', ')}`
                    : `${detectedFaces.length} face(s) in view (Unenrolled)`}
                </>
              ) : (
                <>
                  <span className={`status-dot ${cameraActive ? 'muted-dot' : ''}`} />
                  {cameraActive ? 'Scanning for enrolled faces…' : 'Camera is currently off'}
                </>
              )}
            </span>
            {cameraActive && (
              <button
                type="button"
                onClick={stopCamera}
                className="subtle-danger"
                style={{ cursor: 'pointer', fontSize: 12.5 }}
              >
                Stop camera
              </button>
            )}
          </div>
        </div>

        {/* Caption Panel */}
        <div className="caption-panel">
          <div className="caption-head">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span
                className={`live-orb ${
                  state === 'listening' ? 'recording-orb' : ''
                }`}
              />
              <strong>Live captions</strong>
              {state === 'listening' && (
                <span
                  style={{
                    fontSize: 10,
                    fontWeight: 700,
                    color: '#ef4444',
                    background: 'rgba(239, 68, 68, 0.1)',
                    border: '1px solid rgba(239, 68, 68, 0.25)',
                    padding: '2px 7px',
                    borderRadius: 'var(--radius-full)',
                    letterSpacing: 0.5,
                  }}
                >
                  REC
                </span>
              )}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              {captions.length > 0 && (
                <button
                  type="button"
                  onClick={copyLiveTranscript}
                  style={{
                    fontSize: 11,
                    color: copiedTranscript ? 'var(--success)' : 'var(--text-secondary)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    padding: '4px 10px',
                    borderRadius: 'var(--radius-full)',
                    border: '1px solid var(--line)',
                    background: 'var(--surface-subtle)',
                    fontWeight: 600,
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                  }}
                  title="Copy recognized transcript to clipboard"
                >
                  <Icon name={copiedTranscript ? 'check' : 'copy'} size={13} />
                  <span>{copiedTranscript ? 'Copied' : 'Copy transcript'}</span>
                </button>
              )}
              {/* Highlighted prominent action banner inside the caption box when stopped */}
              {!running && (captions.length > 0 || interim.trim().length > 0) && (
                <button
                  type="button"
                  className="primary-button"
                  style={{
                    padding: '6px 14px',
                    fontSize: 12,
                    background: 'var(--primary)',
                    height: 'auto',
                    minHeight: 32,
                  }}
                  disabled={finalizing || Boolean(finalizeResult)}
                  onClick={() => void finalizeCurrentSession()}
                >
                  <Icon name="spark" size={14} />{' '}
                  {finalizing
                    ? 'Extracting…'
                    : finalizeResult
                    ? '✓ Memories Extracted'
                    : 'Summarize & extract memories'}
                </button>
              )}
              <span className="transcript-honesty">
                {state === 'listening' ? 'STREAMING AUDIO' : 'REAL CAPTIONS ONLY'}
              </span>
            </div>
          </div>

          {/* Interactive Audio Waveform Visualizer */}
          <div style={{ padding: '14px 16px 4px' }}>
            <AudioWaveform
              active={state === 'listening'}
              state={state}
              analyserNode={analyserRef.current}
            />
          </div>

          <div className="caption-list" ref={captionListRef} aria-live="polite">
            {captions.map((cap, idx) => (
              <div className="final-caption-item" key={cap.id || idx}>
                <div className="caption-meta">
                  <div className="caption-speaker-badge">
                    <Icon name="mic" size={11} />
                    <span>Live speech</span>
                  </div>
                  <span className="caption-timestamp">
                    {cap.received_at
                      ? new Date(cap.received_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
                      : `#${idx + 1}`}
                  </span>
                </div>
                <p className="caption-text">{cap.text}</p>
              </div>
            ))}
            {interim && (
              <div className="interim-caption-card">
                <div className="caption-meta">
                  <div className="caption-speaker-badge" style={{ color: 'var(--primary)', borderColor: 'var(--primary-border)' }}>
                    <span className="typing-indicator">
                      <span className="typing-dot" />
                      <span className="typing-dot" />
                      <span className="typing-dot" />
                    </span>
                    <span style={{ marginLeft: 5 }}>Live speech stream</span>
                  </div>
                  <span style={{ fontSize: 10, color: 'var(--primary)', fontWeight: 700, letterSpacing: 0.5 }}>INTERIM STREAM</span>
                </div>
                <p className="caption-text">&ldquo;{interim}&rdquo;</p>
              </div>
            )}
            {!captions.length && !interim && (
              <div className="caption-empty">
                <div className="mic-outline">♪</div>
                <p style={{ fontWeight: 600, color: 'var(--text-primary)', margin: '8px 0 4px' }}>
                  {state === 'listening'
                    ? 'Listening for speech… speak into your microphone'
                    : 'Start a session to see live captions and speech attribution.'}
                </p>
                <small>
                  Powered by Gemini 3.5 Live streaming. Spoken words appear here with crystal clarity in real time.
                </small>
              </div>
            )}
          </div>

          <div className="consent-note">
            <span>ⓘ</span>
            <span>
              Live audio is sent directly to Google Gemini for transcription. Audio is not saved by default.
            </span>
          </div>
        </div>
      </div>

      {/* Context Sidebar */}
      <aside className="context-panel">
        <div className="context-title">
          <h3>Conversation context</h3>
          <span>VERIFIED ONLY</span>
        </div>

        <div className="unknown-state">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
            <div
              style={{
                width: 32,
                height: 32,
                borderRadius: 'var(--radius-sm)',
                background: 'var(--primary-surface)',
                color: 'var(--primary)',
                border: '1px solid var(--primary-border)',
                display: 'grid',
                placeItems: 'center',
                fontWeight: 700,
                fontSize: 13,
              }}
            >
              {contextPersonId || currentMatch?.person_id
                ? (faceTemplates.find((p) => p.person_id === (contextPersonId || currentMatch?.person_id))?.display_name?.[0]?.toUpperCase() || 'P')
                : '—'}
            </div>
            <div>
              <strong style={{ fontSize: 14 }}>
                {contextPersonId
                  ? (faceTemplates.find((p) => p.person_id === contextPersonId)?.display_name || currentMatch?.display_name || 'Selected Participant')
                  : currentMatch?.person_id
                  ? currentMatch.display_name
                  : manualPersonId
                  ? (faceTemplates.find((p) => p.person_id === manualPersonId)?.display_name || 'Manually Selected')
                  : 'Waiting for Face Match'}
              </strong>
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                {currentMatch?.person_id
                  ? `Matched (${currentMatch.confidence} confidence)`
                  : 'Reminders withheld for unknown faces.'}
              </div>
            </div>
          </div>

          {/* Active Participants in View / Session */}
          {sessionRecognizedPeople.size > 0 && (
            <div style={{ marginTop: 12, marginBottom: 12 }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: 0.6 }}>
                In view ({sessionRecognizedPeople.size}):
              </span>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
                {Array.from(sessionRecognizedPeople.values()).map((p) => {
                  const isSelected = (contextPersonId || currentMatch?.person_id) === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setContextPersonId(p.id);
                        fetchPersonContext(p.id)
                          .then((res: any) => setContextMemories(res.facts || []))
                          .catch(() => {});
                      }}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        padding: '4px 9px',
                        borderRadius: 'var(--radius-sm)',
                        fontSize: 11.5,
                        fontWeight: isSelected ? 700 : 500,
                        cursor: 'pointer',
                        border: isSelected ? '1.5px solid var(--primary)' : '1px solid var(--line)',
                        background: isSelected ? 'var(--primary-surface)' : 'var(--surface)',
                        color: isSelected ? 'var(--primary)' : 'var(--text-primary)',
                        transition: 'all 0.15s ease',
                      }}
                    >
                      <span style={{ color: isSelected ? 'var(--primary)' : 'var(--success)' }}>●</span> {p.display_name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div style={{ marginTop: 10 }}>
            <label htmlFor="manual-fallback" style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)', display: 'block', marginBottom: 4 }}>
              Manual profile override:
            </label>
            <select
              id="manual-fallback"
              value={manualPersonId}
              disabled={running || Boolean(currentMatch?.person_id)}
              onChange={(e) => {
                setManualPersonId(e.target.value);
                setContextPersonId(e.target.value);
                if (e.target.value) {
                  fetchPersonContext(e.target.value)
                    .then((res: any) => setContextMemories(res.facts || []))
                    .catch(() => {});
                } else {
                  setContextMemories([]);
                }
              }}
              style={{ fontSize: 12.5, padding: '7px 10px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--line)', background: 'var(--surface)', width: '100%' }}
            >
              <option value="">Auto-detected by camera</option>
              {faceTemplates.map((p) => (
                <option key={p.person_id} value={p.person_id}>
                  {p.display_name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)', textTransform: 'uppercase', letterSpacing: 0.5 }}>
              Approved facts
            </span>
            <InfoTooltip content="Only approved facts for recognized, consented contacts in your private workspace are surfaced." />
          </div>
          <div className="context-list">
            {contextMemories.map((m) => (
              <div className="context-memory" key={m.id}>
                <span className="context-bullet" />
                <div>
                  <b>{m.claim}</b>
                  {m.evidence_quote && (
                    <small>&ldquo;{m.evidence_quote}&rdquo;</small>
                  )}
                </div>
              </div>
            ))}
            {!contextMemories.length && (
              <div className="no-context">
                No verified memories available for the current person.
              </div>
            )}
          </div>
        </div>

        <div className="session-consent">
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', cursor: 'pointer', fontSize: 12.5, color: 'var(--text-primary)' }}>
            <input
              type="checkbox"
              checked={consented}
              disabled={running}
              onChange={(e) => setConsented(e.target.checked)}
              style={{ width: 16, height: 16, accentColor: 'var(--primary)', cursor: 'pointer' }}
            />
            <span>Enable streaming audio transcription</span>
            <InfoTooltip content="Streams mono 16 kHz audio directly to Google Gemini for real-time captions. Raw audio is never persisted." />
          </label>
        </div>

        {error && <div className="assistant-error" role="alert">{error}</div>}

        <div className="assistant-actions">
          {running ? (
            <button
              type="button"
              className="stop-button"
              onClick={() => void stopLiveSession()}
            >
              Stop live session
            </button>
          ) : (
            <div style={{ display: 'grid', gap: 10 }}>
              <button
                type="button"
                className="primary-button"
                disabled={busy || !consented}
                onClick={() => void startLiveSession()}
                style={{ width: '100%', justifyContent: 'center' }}
              >
                <Icon name="mic" size={16} />{' '}
                {busy ? 'Connecting…' : captions.length ? 'Start new session' : 'Start live session'}
              </button>

              {/* Finalize Button available once stopped and has captions */}
              {!running && (captions.length > 0 || interim.trim().length > 0) && !finalizeResult && (
                <div style={{ display: 'grid', gap: 8 }}>
                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: 10,
                      fontSize: 12,
                      color: 'var(--text-primary)',
                      background: 'var(--surface)',
                      padding: '10px 12px',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--line)',
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={optInSaveTranscript}
                      onChange={(e) => setOptInSaveTranscript(e.target.checked)}
                      style={{ marginTop: 2, width: 16, height: 16, accentColor: 'var(--primary)', cursor: 'pointer' }}
                    />
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <strong style={{ fontSize: 12 }}>Save full spoken transcript</strong>
                      <InfoTooltip content="Off by default. When unchecked, audio is transcribed in-flight and permanently discarded after memory extraction." />
                    </div>
                  </label>

                  <button
                    type="button"
                    className="outline-button"
                    style={{ background: 'var(--primary-surface)', borderColor: 'var(--primary-border)', color: 'var(--primary)', width: '100%', justifyContent: 'center' }}
                    disabled={finalizing}
                    onClick={() => void finalizeCurrentSession()}
                  >
                    <Icon name="spark" size={16} />{' '}
                    {finalizing ? 'Extracting memories…' : 'Summarize & extract memories'}
                  </button>

                  <button
                    type="button"
                    className="subtle-danger"
                    style={{ fontSize: 12, textAlign: 'center', padding: '6px', cursor: 'pointer', width: '100%' }}
                    disabled={discarding}
                    onClick={() => void handleDiscardSession()}
                  >
                    {discarding ? 'Discarding…' : 'Discard session without saving'}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Finalization Results Card in Sidebar */}
        {finalizeResult && (
          <div
            style={{
              marginTop: 16,
              padding: 14,
              background: 'var(--surface)',
              border: '1px solid var(--primary-border)',
              borderRadius: 'var(--radius-md)',
              fontSize: 13,
              boxShadow: 'var(--shadow-xs)',
            }}
          >
            <div style={{ fontWeight: 650, color: 'var(--primary)', marginBottom: 6, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>✓ Session Saved & Summarized</span>
              <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 6px', borderRadius: 4, background: finalizeResult.transcript_saved ? 'var(--success-surface)' : 'var(--butter)', color: finalizeResult.transcript_saved ? 'var(--success)' : 'var(--butter-text)' }}>
                {finalizeResult.transcript_saved ? 'Transcript saved' : 'Ephemeral'}
              </span>
            </div>
            <p style={{ margin: '0 0 10px', color: 'var(--text-secondary)', lineHeight: 1.5, fontSize: 13 }}>
              {finalizeResult.summary}
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <button
                type="button"
                onClick={() => setShowReviewModal(true)}
                className="primary-button"
                style={{ fontSize: 12, padding: '7px 12px', textAlign: 'center', justifyContent: 'center', width: '100%' }}
              >
                Review candidate facts ({finalizeResult.verified_count || 0})
              </button>
              <div style={{ color: 'var(--text-muted)', fontSize: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <Link href={`/sessions/${finalizeResult.session_id}`} style={{ color: 'var(--primary)', fontWeight: 600, textDecoration: 'none' }}>
                  View session record →
                </Link>
                <button
                  type="button"
                  onClick={() => void handleDiscardSession()}
                  className="subtle-danger"
                  style={{ fontSize: 12, padding: 0, border: 'none', background: 'none', cursor: 'pointer' }}
                >
                  Discard session
                </button>
              </div>
            </div>
          </div>
        )}

        <div className="context-foot" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
          <span>Privacy protection active</span>
          <InfoTooltip content="Unenrolled individuals never receive context or automatic profile matching." />
        </div>
      </aside>

      {/* Post-Session Review Modal */}
      {showReviewModal && finalizeResult && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal" style={{ maxWidth: 640 }}>
            <button
              type="button"
              className="modal-close"
              onClick={() => setShowReviewModal(false)}
              aria-label="Close dialog"
            >
              ×
            </button>
            <div className="modal-mark">
              <Icon name="spark" size={20} />
            </div>
            <h2>Session Summarized & Saved</h2>
            <p className="modal-description">
              Your live conversation has been summarized and securely stored. Review and approve candidate facts to include them in future context.
            </p>

            <div style={{ marginBottom: 18 }}>
              <strong style={{ fontSize: 13, color: 'var(--text-primary)', display: 'block', marginBottom: 6 }}>Conversation Summary:</strong>
              <div
                style={{
                  padding: '14px 16px',
                  background: 'var(--canvas)',
                  border: '1px solid var(--line)',
                  borderRadius: 'var(--radius-md)',
                  fontSize: 13,
                  lineHeight: 1.65,
                  color: 'var(--text-primary)',
                }}
              >
                {finalizeResult.summary}
              </div>
            </div>

            {/* Speaker Identification & Attribution */}
            <div
              style={{
                marginBottom: 18,
                padding: '14px 16px',
                background: 'var(--canvas)',
                border: '1px solid var(--line)',
                borderRadius: 'var(--radius-md)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <strong style={{ fontSize: 13, color: 'var(--text-primary)' }}>
                  Speaker Identification & Attribution
                </strong>
                {updatingMappings && (
                  <span style={{ fontSize: 11, color: 'var(--primary)', fontWeight: 600 }}>Updating attributions…</span>
                )}
              </div>
              <p style={{ margin: '0 0 12px', fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.5 }}>
                Map conversational voices to participants. Spoken facts and transcript turns will automatically be attributed to the mapped person.
              </p>

              <div style={{ display: 'grid', gap: 10 }}>
                {(finalizeResult.speakers || (Object.keys(speakerMappings).length > 0 ? Object.keys(speakerMappings) : ['Speaker 1'])).map((spk: string) => {
                  const mappedId = speakerMappings[spk] || '';
                  const mappedName = mappedId
                    ? faceTemplates.find((p) => p.person_id === mappedId)?.display_name
                    : null;
                  return (
                    <div
                      key={spk}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        background: 'var(--surface)',
                        padding: '10px 14px',
                        borderRadius: 'var(--radius-sm)',
                        border: '1px solid var(--line)',
                        flexWrap: 'wrap',
                        gap: 10,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <span
                          style={{
                            fontSize: 11,
                            fontWeight: 700,
                            padding: '3px 9px',
                            borderRadius: 'var(--radius-sm)',
                            background: mappedName ? 'var(--primary-surface)' : 'var(--line)',
                            color: mappedName ? 'var(--primary)' : 'var(--text-secondary)',
                          }}
                        >
                          {spk}
                        </span>
                        <span style={{ fontSize: 13, color: 'var(--text-primary)', fontWeight: mappedName ? 600 : 400 }}>
                          {mappedName ? `→ ${mappedName}` : '→ Unidentified / Personal'}
                        </span>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <label htmlFor={`map-${spk}`} style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                          Assign to:
                        </label>
                        <select
                          id={`map-${spk}`}
                          value={mappedId}
                          disabled={updatingMappings}
                          onChange={(e) => void handleSpeakerMappingChange(spk, e.target.value || null)}
                          style={{ fontSize: 12, padding: '5px 10px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--line)', background: 'var(--surface)' }}
                        >
                          <option value="">Leave Unidentified / Personal</option>
                          {sessionRecognizedPeople.size > 0 && (
                            <optgroup label="Recognised in conversation">
                              {Array.from(sessionRecognizedPeople.values()).map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.display_name} (In camera view)
                                </option>
                              ))}
                            </optgroup>
                          )}
                          <optgroup label="All Enrolled People">
                            {faceTemplates.map((p) => (
                              <option key={p.person_id} value={p.person_id}>
                                {p.display_name}
                              </option>
                            ))}
                          </optgroup>
                        </select>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Speaker-Aware Transcript Preview */}
            {finalizeResult.transcript_segments && finalizeResult.transcript_segments.length > 0 && (
              <div style={{ marginBottom: 18 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                  <strong style={{ fontSize: 13, color: 'var(--text-primary)' }}>
                    Speaker-Aware Transcript ({finalizeResult.transcript_segments.length} segments):
                  </strong>
                  <span style={{ fontSize: 11, fontWeight: 650, color: finalizeResult.transcript_saved ? 'var(--success)' : 'var(--warning)' }}>
                    {finalizeResult.transcript_saved ? '✓ Persisted' : '⚠ Discarded after review (Opt-in OFF)'}
                  </span>
                </div>
                <div
                  style={{
                    maxHeight: 150,
                    overflowY: 'auto',
                    background: 'var(--canvas)',
                    border: '1px solid var(--line)',
                    borderRadius: 'var(--radius-md)',
                    padding: '10px 14px',
                    display: 'grid',
                    gap: 8,
                  }}
                >
                  {finalizeResult.transcript_segments.map((seg: any, idx: number) => {
                    const spk = seg.speaker_id || 'Speaker 1';
                    const mappedPersonId = speakerMappings[spk];
                    const personName = mappedPersonId
                      ? faceTemplates.find((p) => p.person_id === mappedPersonId)?.display_name
                      : null;
                    const speakerLabel = personName || seg.speaker_label || spk;
                    const isMapped = Boolean(personName);

                    return (
                      <div key={seg.id || idx} style={{ display: 'flex', gap: 10, fontSize: 13, lineHeight: 1.5, alignItems: 'baseline' }}>
                        <span
                          style={{
                            fontSize: 11,
                            fontWeight: 700,
                            padding: '2px 8px',
                            borderRadius: 'var(--radius-sm)',
                            height: 'fit-content',
                            whiteSpace: 'nowrap',
                            background: isMapped ? 'var(--primary-surface)' : 'var(--line)',
                            color: isMapped ? 'var(--primary)' : 'var(--text-secondary)',
                          }}
                        >
                          {speakerLabel}
                        </span>
                        <span style={{ color: 'var(--text-primary)' }}>{seg.text}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Candidate Facts Review */}
            <div style={{ marginBottom: 18 }}>
              <strong style={{ fontSize: 13, color: 'var(--text-primary)' }}>
                Extracted Candidate Facts ({finalizeResult.proposed_memories?.length || 0}):
              </strong>
              {finalizeResult.proposed_memories && finalizeResult.proposed_memories.length > 0 ? (
                <div style={{ display: 'grid', gap: 10, marginTop: 10, maxHeight: 260, overflow: 'auto' }}>
                  {finalizeResult.proposed_memories.map((m: any) => {
                    const status = reviewedMemories[m.id] || m.status;
                    const assignedId = assignedPeople[m.id];
                    const assignedName = assignedId
                      ? faceTemplates.find((p) => p.person_id === assignedId)?.display_name
                      : null;
                    const spk = m.speaker_id || 'Speaker 1';
                    const spkMappedId = speakerMappings[spk];
                    const spkMappedName = spkMappedId
                      ? faceTemplates.find((p) => p.person_id === spkMappedId)?.display_name
                      : null;

                    return (
                      <div
                        key={m.id}
                        style={{
                          background: 'var(--surface)',
                          border: '1px solid var(--line)',
                          borderRadius: 'var(--radius-md)',
                          padding: 14,
                        }}
                      >
                        <div style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: 13 }}>{m.claim}</div>
                        {m.evidence_quote && (
                          <div style={{ fontSize: 12, color: 'var(--text-muted)', fontStyle: 'italic', marginTop: 6 }}>
                            &ldquo;{m.evidence_quote}&rdquo;
                          </div>
                        )}

                        {/* Speaker & Category Tags */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                          <span
                            style={{
                              fontSize: 11,
                              fontWeight: 650,
                              padding: '2px 8px',
                              borderRadius: 'var(--radius-sm)',
                              background: spkMappedName ? 'var(--primary-surface)' : 'var(--line)',
                              color: spkMappedName ? 'var(--primary)' : 'var(--text-secondary)',
                            }}
                          >
                            Spoken by: {spk}{spkMappedName ? ` (${spkMappedName})` : ''}
                          </span>
                          <span style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'capitalize' }}>
                            Category: {m.category}
                          </span>
                        </div>

                        {/* Conflict Status Alert & Pop-Up Trigger */}
                        {status !== 'approved' && status !== 'rejected' && conflictResults[m.id]?.has_conflicts ? (
                          <div
                            style={{
                              marginTop: 10,
                              padding: '10px 12px',
                              background: 'var(--butter)',
                              border: '1px solid var(--butter-border)',
                              borderRadius: 'var(--radius-sm)',
                              fontSize: 12,
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              flexWrap: 'wrap',
                              gap: 10,
                            }}
                          >
                            <div style={{ color: 'var(--butter-text)' }}>
                              <strong>⚠️ Update or Conflict Detected:</strong>{' '}
                              <span>
                                Conflicts with &ldquo;{conflictResults[m.id].conflicts[0]?.existing_claim}&rdquo;
                              </span>
                            </div>
                            <button
                              type="button"
                              className="primary-button"
                              style={{ fontSize: 11.5, padding: '5px 12px', minHeight: 28 }}
                              onClick={() => {
                                const pid = assignedPeople[m.id] || m.person_id || '';
                                openPostSessionConflictPopup(m, pid, conflictResults[m.id].conflicts);
                              }}
                            >
                              Resolve Conflict…
                            </button>
                          </div>
                        ) : (
                          status !== 'approved' &&
                          status !== 'rejected' &&
                          m.conflict_status &&
                          m.conflict_status !== 'none' &&
                          m.conflict_status !== 'resolved' && (
                            <div
                              style={{
                                marginTop: 8,
                                padding: '6px 10px',
                                background: m.conflict_type === 'contradiction' ? 'var(--danger-surface)' : 'var(--butter)',
                                border: `1px solid ${m.conflict_type === 'contradiction' ? 'var(--danger-border)' : 'var(--butter-border)'}`,
                                borderRadius: 'var(--radius-sm)',
                                fontSize: 12,
                                color: m.conflict_type === 'contradiction' ? 'var(--danger)' : 'var(--butter-text)',
                                display: 'flex',
                                alignItems: 'center',
                                gap: 8,
                              }}
                            >
                              <span>⚠</span>
                              <span>
                                {m.conflict_type === 'contradiction'
                                  ? 'Contradicts an existing saved memory. Click Approve to resolve.'
                                  : 'May update an existing memory. Click Approve to resolve.'}
                              </span>
                            </div>
                          )
                        )}

                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 10, flexWrap: 'wrap', gap: 8 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            {/* SEC-02 & Stage 1: Explicit Person Assignment Dropdown */}
                            {status !== 'approved' && status !== 'rejected' && (
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Assign to:</span>
                                <select
                                  style={{ fontSize: 12, padding: '4px 8px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--line)', background: 'var(--surface)' }}
                                  value={assignedPeople[m.id] !== undefined ? assignedPeople[m.id] : ''}
                                  onChange={(e) => void handleAssignPersonPostSession(m.id, e.target.value)}
                                >
                                  <option value="">Personal note (no person)</option>
                                  {faceTemplates.map((p) => (
                                    <option key={p.person_id} value={p.person_id}>
                                      {p.display_name} {m.person_name_mentioned?.toLowerCase() === p.display_name.toLowerCase() ? '(Suggested)' : ''}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            )}
                          </div>
                          <div style={{ display: 'flex', gap: 8 }}>
                            {status === 'approved' ? (
                              <span style={{ fontSize: 12, color: 'var(--success)', fontWeight: 700 }}>
                                ✓ Approved {assignedName ? `for ${assignedName}` : '(Personal)'}
                              </span>
                            ) : status === 'rejected' ? (
                              <span style={{ fontSize: 12, color: 'var(--danger)', fontWeight: 700 }}>
                                ✗ Declined
                              </span>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  className="approve-button"
                                  style={{ padding: '6px 12px', fontSize: 12 }}
                                  onClick={() => void handleReviewMemory(m, 'approved')}
                                >
                                  <Icon name="check" size={14} />{' '}
                                  {conflictResults[m.id]?.has_conflicts ? 'Resolve & Approve' : 'Approve'}
                                </button>
                                <button
                                  type="button"
                                  className="reject-button"
                                  style={{ padding: '6px 12px', fontSize: 12 }}
                                  onClick={() => void handleReviewMemory(m, 'rejected')}
                                >
                                  Decline
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="quiet-empty" style={{ marginTop: 10, fontSize: 12, color: 'var(--text-muted)', padding: 14 }}>
                  No individual facts passed the strict evidence verification threshold for this conversation. The summary above is safely saved.
                </div>
              )}
            </div>

            <div className="modal-actions" style={{ justifyContent: 'space-between', marginTop: 22, alignItems: 'center' }}>
              <div style={{ display: 'flex', gap: 16 }}>
                <Link
                  href={`/sessions/${finalizeResult.session_id}`}
                  style={{ fontSize: 13, color: 'var(--primary)', fontWeight: 600, textDecoration: 'none' }}
                >
                  View full session record →
                </Link>
                <Link
                  href="/memories"
                  style={{ fontSize: 13, color: 'var(--primary)', fontWeight: 600, textDecoration: 'none' }}
                >
                  Go to Memories shelf →
                </Link>
              </div>
              <button
                type="button"
                className="primary-button"
                onClick={() => setShowReviewModal(false)}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* POST-SESSION CONFLICT RESOLUTION POP-UP MODAL */}
      <ConflictModal
        open={Boolean(activeConflictModal)}
        personName={activeConflictModal?.personName || ''}
        newClaim={activeConflictModal?.claim || ''}
        newCategory={activeConflictModal?.category || 'other'}
        conflicts={activeConflictModal?.conflicts || []}
        busy={Boolean(resolvingConflictId)}
        onReplaceOld={(existingId) =>
          activeConflictModal &&
          void handleResolvePostSessionConflict(activeConflictModal.memoryId, 'replace_existing', existingId)
        }
        onKeepBoth={() =>
          activeConflictModal &&
          void handleResolvePostSessionConflict(activeConflictModal.memoryId, 'keep_both')
        }
        onRejectOrCancel={() =>
          activeConflictModal &&
          void handleResolvePostSessionConflict(activeConflictModal.memoryId, 'reject_new')
        }
        onClose={() => setActiveConflictModal(null)}
      />
    </div>
    </AuthGate>
  );
}
