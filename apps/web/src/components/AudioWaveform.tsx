'use client';

import React, { useEffect, useRef, useState } from 'react';
import Icon from './Icons';

interface AudioWaveformProps {
  active: boolean;
  state: string; // 'idle' | 'listening' | 'connecting' | 'stopping' | 'stopped' | 'error'
  analyserNode?: AnalyserNode | null;
  className?: string;
}

export default function AudioWaveform({ active, state, analyserNode, className = '' }: AudioWaveformProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  // Timer effect when active
  useEffect(() => {
    let interval: NodeJS.Timeout | null = null;
    if (active) {
      interval = setInterval(() => {
        setElapsedSeconds((s) => s + 1);
      }, 1000);
    } else {
      setElapsedSeconds(0);
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [active]);

  // Canvas waveform rendering loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let phase = 0;
    const barCount = 36;
    let dataArray: Uint8Array | null = null;

    if (analyserNode) {
      analyserNode.fftSize = 64;
      dataArray = new Uint8Array(analyserNode.frequencyBinCount) as any;
    }

    const render = () => {
      const width = canvas.width;
      const height = canvas.height;
      ctx.clearRect(0, 0, width, height);

      // Determine colors based on active state
      const isDark = document.documentElement.getAttribute('data-theme') === 'dark';

      if (active) {
        if (analyserNode && dataArray) {
          analyserNode.getByteFrequencyData(dataArray as any);
        }

        phase += 0.08;
        const barWidth = Math.max(3, (width - (barCount - 1) * 3) / barCount);

        for (let i = 0; i < barCount; i++) {
          const x = i * (barWidth + 3);
          
          let amplitude = 0.2;
          if (analyserNode && dataArray && dataArray.length > 0) {
            const freqIndex = Math.floor((i / barCount) * dataArray.length);
            amplitude = Math.max(0.15, dataArray[freqIndex] / 255);
          } else {
            // Harmonic wave simulation when no direct analyser attached
            const wave1 = Math.sin(phase + i * 0.35);
            const wave2 = Math.cos(phase * 0.7 + i * 0.2);
            const wave3 = Math.sin(phase * 1.3 - i * 0.15);
            amplitude = 0.25 + 0.65 * Math.abs((wave1 + wave2 + wave3) / 3);
          }

          const barHeight = Math.max(6, amplitude * (height - 12));
          const y = (height - barHeight) / 2;
          const radius = Math.min(barWidth / 2, 4);

          // Glowing gradient for active bars
          const gradient = ctx.createLinearGradient(0, y, 0, y + barHeight);
          if (isDark) {
            gradient.addColorStop(0, '#38bdf8'); // sky cyan
            gradient.addColorStop(0.5, '#2dd4bf'); // radiant teal
            gradient.addColorStop(1, '#10b981'); // emerald
          } else {
            gradient.addColorStop(0, '#0284c7');
            gradient.addColorStop(0.5, '#0d9488');
            gradient.addColorStop(1, '#059669');
          }

          ctx.fillStyle = gradient;
          ctx.beginPath();
          ctx.roundRect(x, y, barWidth, barHeight, radius);
          ctx.fill();
        }
      } else {
        // Idle calm state: subtle small centered bars
        const barWidth = Math.max(3, (width - (barCount - 1) * 3) / barCount);
        ctx.fillStyle = isDark ? 'rgba(148, 163, 184, 0.25)' : 'rgba(100, 116, 139, 0.2)';

        for (let i = 0; i < barCount; i++) {
          const x = i * (barWidth + 3);
          const barHeight = 4;
          const y = (height - barHeight) / 2;
          ctx.beginPath();
          ctx.roundRect(x, y, barWidth, barHeight, 2);
          ctx.fill();
        }
      }

      animFrameRef.current = requestAnimationFrame(render);
    };

    render();

    return () => {
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current);
      }
    };
  }, [active, analyserNode]);

  const formatTime = (totalSec: number) => {
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  return (
    <div
      className={`waveform-container ${active ? 'waveform-active' : 'waveform-idle'} ${className}`}
      style={{
        borderRadius: 'var(--radius-lg)',
        padding: '14px 18px',
        border: '1px solid var(--line)',
        background: active
          ? 'var(--surface-elevated)'
          : 'var(--surface-subtle)',
        boxShadow: active
          ? '0 6px 20px -4px rgba(13, 148, 136, 0.15), var(--shadow-sm)'
          : 'none',
        transition: 'all 0.3s cubic-bezier(0.16, 1, 0.3, 1)',
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div
            style={{
              width: 10,
              height: 10,
              borderRadius: '50%',
              background: active ? '#ef4444' : 'var(--text-muted)',
              boxShadow: active ? '0 0 0 4px rgba(239, 68, 68, 0.2)' : 'none',
              animation: active ? 'pulseGlow 1.5s infinite ease-in-out' : 'none',
              transition: 'background 0.2s ease',
            }}
          />
          <strong
            style={{
              fontSize: 13,
              fontWeight: 700,
              letterSpacing: 0.3,
              color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
            }}
          >
            {active ? 'LIVE AUDIO WAVE' : 'AUDIO WAVEFORM'}
          </strong>
          {active && (
            <span
              style={{
                fontSize: 11,
                fontVariantNumeric: 'tabular-nums',
                color: 'var(--primary)',
                background: 'var(--primary-surface)',
                border: '1px solid var(--primary-border)',
                padding: '2px 8px',
                borderRadius: 'var(--radius-full)',
                fontWeight: 650,
              }}
            >
              {formatTime(elapsedSeconds)}
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span
            style={{
              fontSize: 11,
              fontWeight: 600,
              color: active ? 'var(--success)' : 'var(--text-muted)',
              display: 'flex',
              alignItems: 'center',
              gap: 5,
            }}
          >
            <Icon name={active ? 'volume' : 'waveform'} size={14} />
            {active ? 'Gemini 3.5 Streaming' : 'Standby'}
          </span>
        </div>
      </div>

      {/* Canvas Waveform */}
      <div style={{ width: '100%', height: 48, position: 'relative' }}>
        <canvas
          ref={canvasRef}
          width={640}
          height={48}
          style={{
            width: '100%',
            height: '100%',
            display: 'block',
          }}
        />
      </div>

      {/* Helper caption */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11, color: 'var(--text-muted)' }}>
        <span>
          {active
            ? 'Speaking clearly into microphone helps diarization and memory accuracy.'
            : 'Start a session to stream real-time voice audio to Gemini.'}
        </span>
        {active && (
          <span style={{ fontStyle: 'italic', color: 'var(--primary)', fontWeight: 500 }}>
            Active capture
          </span>
        )}
      </div>
    </div>
  );
}
