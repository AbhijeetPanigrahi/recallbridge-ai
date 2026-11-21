'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

type Person = { id: string; display_name: string; consent: { status: string } };
type Memory = { id: string; claim: string; person_id?: string | null };
type Caption = { id: string; text: string; received_at?: string };
type Props = { people: Person[]; memories: Memory[]; personName: (id?: string | null) => string };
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
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + 0x8000, bytes.length)));
  return btoa(binary);
}

export default function LiveAssistant({ people, memories, personName }: Props) {
  const [personId, setPersonId] = useState('');
  const [consented, setConsented] = useState(false);
  const [state, setState] = useState('idle');
  const [captions, setCaptions] = useState<Caption[]>([]);
  const [interim, setInterim] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const socketRef = useRef<WebSocket | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const muteRef = useRef<GainNode | null>(null);
  const sessionIdRef = useRef('');
  const sequenceRef = useRef(0);
  const manualStopRef = useRef(false);

  const releaseMicrophone = useCallback(() => {
    if (processorRef.current) processorRef.current.disconnect();
    if (muteRef.current) muteRef.current.disconnect();
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null; processorRef.current = null; muteRef.current = null;
    const context = audioContextRef.current;
    audioContextRef.current = null;
    if (context && context.state !== 'closed') void context.close();
  }, []);

  useEffect(() => () => {
    releaseMicrophone();
    manualStopRef.current = true;
    if (sessionIdRef.current) void fetch(`${API}/api/sessions/${sessionIdRef.current}/stop`, { method: 'POST' }).catch(() => undefined);
    if (socketRef.current?.readyState === WebSocket.OPEN) {
      socketRef.current.send(JSON.stringify({ type: 'stop' }));
      socketRef.current.close();
    }
  }, [releaseMicrophone]);

  async function stopSession() {
    manualStopRef.current = true;
    releaseMicrophone();
    const socket = socketRef.current;
    if (socket?.readyState === WebSocket.OPEN) {
      setState('stopping');
      socket.send(JSON.stringify({ type: 'stop' }));
      window.setTimeout(() => { if (socket.readyState === WebSocket.OPEN) socket.close(); }, 3000);
    } else {
      setState('stopped');
    }
    if (sessionIdRef.current) {
      try { await fetch(`${API}/api/sessions/${sessionIdRef.current}/stop`, { method: 'POST' }); } catch { /* Keep the active stop control responsive. */ }
    }
  }

  async function startSession() {
    if (!consented) { setError('Confirm the recording notice before starting a session.'); return; }
    setBusy(true); setError(''); setCaptions([]); setInterim(''); setState('requesting permission'); manualStopRef.current = false;
    let createdId = '';
    try {
      const readinessResponse = await fetch(`${API}/api/health`);
      const readiness = await readinessResponse.json();
      if (!readinessResponse.ok || readiness.live_transcription !== 'configured') {
        throw new Error('Live captions need GEMINI_API_KEY in the API environment. No microphone access was requested.');
      }
      const response = await fetch(`${API}/api/sessions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ participant_person_ids: personId ? [personId] : [], recording_consent: true, transcript_saved: false }) });
      const session = await response.json();
      if (!response.ok) throw new Error(session.detail?.message ?? 'Could not create a consented session.');
      createdId = session.id; sessionIdRef.current = session.id;
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
      streamRef.current = stream;
      const socketUrl = new URL('/ws/transcription', API);
      socketUrl.protocol = socketUrl.protocol === 'https:' ? 'wss:' : 'ws:';
      setState('connecting');
      const socket = new WebSocket(socketUrl); socketRef.current = socket;
      socket.onopen = () => {
        socket.send(JSON.stringify({ type: 'start', session_id: session.id, sample_rate: 16000, channels: 1, encoding: 'pcm_s16le', language_codes: [] }));
        const context = new AudioContext(); audioContextRef.current = context;
        const source = context.createMediaStreamSource(stream);
        const processor = context.createScriptProcessor(4096, 1, 1); processorRef.current = processor;
        const mute = context.createGain(); mute.gain.value = 0; muteRef.current = mute;
        processor.onaudioprocess = event => {
          if (socket.readyState !== WebSocket.OPEN) return;
          const pcm = pcm16At16k(event.inputBuffer.getChannelData(0), context.sampleRate);
          if (!pcm.length) return;
          socket.send(JSON.stringify({ type: 'audio_chunk', sequence: sequenceRef.current++, data_base64: base64Pcm(pcm) }));
        };
        source.connect(processor); processor.connect(mute); mute.connect(context.destination);
      };
      socket.onmessage = event => {
        const message = JSON.parse(String(event.data)) as { type: string; status?: string; text?: string; segment_id?: string; received_at?: string; code?: string; message?: string };
        if (message.type === 'status') setState(message.status ?? 'listening');
        if (message.type === 'caption_interim') setInterim(message.text ?? '');
        if (message.type === 'caption_final' && message.text) { setCaptions(previous => [...previous, { id: message.segment_id ?? crypto.randomUUID(), text: message.text!, received_at: message.received_at }]); setInterim(''); }
        if (message.type === 'error') { setError(message.message ?? 'Live transcription stopped.'); setState('error'); releaseMicrophone(); }
      };
      socket.onerror = () => { setError('The live transcription connection failed. Check the API status and Gemini configuration.'); setState('error'); releaseMicrophone(); };
      socket.onclose = () => {
        releaseMicrophone();
        if (!manualStopRef.current && sessionIdRef.current) void fetch(`${API}/api/sessions/${sessionIdRef.current}/stop`, { method: 'POST' }).catch(() => undefined);
        if (manualStopRef.current) setState('stopped');
        else setState(current => current === 'error' ? current : 'stopped');
      };
    } catch (reason) {
      releaseMicrophone();
      if (createdId) void fetch(`${API}/api/sessions/${createdId}/stop`, { method: 'POST' }).catch(() => undefined);
      setState('error');
      setError(reason instanceof DOMException && reason.name === 'NotAllowedError' ? 'Microphone permission was denied. No audio was captured.' : reason instanceof Error ? reason.message : 'Could not start a live session.');
    } finally { setBusy(false); }
  }

  const running = ['connecting', 'listening', 'stopping'].includes(state);
  return <div className="assistant-layout"><div className="assistant-main"><div className="page-toolbar"><div><h2>Stay with the moment.</h2><p>Your microphone starts only after consent and your click.</p></div><span className={`mode-pill ${state === 'listening' ? '' : 'muted'}`}>{state.toUpperCase()}</span></div><div className="camera-panel"><div className="camera-placeholder"><div className="camera-circle">◎</div><strong>Your camera is off</strong><p>Face recognition is not connected yet. No camera access is requested, and no person is automatically identified.</p><button className="outline-button" disabled>Camera matching is not installed</button></div><div className="camera-footer"><span><span className="status-dot muted-dot"/> No face match</span><span>Camera stays off</span></div></div><div className="caption-panel"><div className="caption-head"><div><span className={`live-orb ${state === 'listening' ? 'recording-orb' : ''}`}/> <strong>Live captions</strong></div><span className="transcript-honesty">{state === 'listening' ? 'SENDING AUDIO TO GEMINI' : 'REAL CAPTIONS ONLY'}</span></div><div className="caption-list" aria-live="polite">{captions.map(caption => <p className="final-caption" key={caption.id}>{caption.text}</p>)}{interim && <p className="interim-caption">{interim}<span> · interim</span></p>}{!captions.length && !interim && <div className="caption-empty"><div className="mic-outline">♪</div><p>{state === 'listening' ? 'Listening for speech…' : 'Start a session to see live captions.'}</p><small>Final captions are shown as received. Live transcription does not identify speakers. No captions are saved after this screen closes.</small></div>}</div><div className="consent-note"><span>ⓘ</span><span>Live speech is sent to Google Gemini for transcription. Audio is not stored by this app. Speaker identity is not provided.</span></div></div></div><aside className="context-panel"><div className="context-title"><h3>Conversation context</h3><span>PRIVATE</span></div><div className="unknown-state"><div className="unknown-icon">✳</div><strong>{personId ? people.find(person => person.id === personId)?.display_name : 'No person selected'}</strong><p>{personId ? 'Person selected manually. This is not a computer-vision match.' : 'Choose someone manually. Face matching is not available yet.'}</p><label htmlFor="manual-person">Choose a person</label><select id="manual-person" value={personId} disabled={running} onChange={event => setPersonId(event.target.value)}><option value="">No person selected</option>{people.filter(person => person.consent?.status === 'granted').map(person => <option key={person.id} value={person.id}>{person.display_name}</option>)}</select></div><div className="context-divider"/><h4>Saved for later</h4><div className="context-list">{memories.filter(memory => !personId || memory.person_id === personId).slice(0, 4).map(memory => <div className="context-memory" key={memory.id}><span className="context-bullet"/><div><b>{memory.claim}</b><small>{personName(memory.person_id)} · Approved by you</small></div></div>)}{!memories.filter(memory => !personId || memory.person_id === personId).length && <div className="no-context">No approved memories for this selection.</div>}</div><div className="session-consent"><label><input type="checkbox" checked={consented} disabled={running} onChange={event => setConsented(event.target.checked)}/><span>I agree to send live speech to Gemini for transcription. I have informed anyone whose conversation may be captured.</span></label><small>Interim captions are temporary. No audio or transcript is saved by default. Live captions do not include speaker diarization.</small></div>{error && <div className="assistant-error" role="alert">{error}</div>}<div className="assistant-actions">{running ? <button className="stop-button" onClick={() => void stopSession()}>Stop session</button> : <button className="primary-button" disabled={busy || !consented} onClick={() => void startSession()}>{busy ? 'Connecting…' : state === 'stopped' || state === 'error' ? 'Start new session' : 'Start session'}</button>}</div><div className="context-foot">ⓘ Unknown people never receive personal context.</div></aside></div>;
}
