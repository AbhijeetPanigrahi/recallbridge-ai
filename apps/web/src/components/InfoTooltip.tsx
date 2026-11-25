'use client';

import React, { useState, useRef, useEffect } from 'react';
import Icon from './Icons';

type InfoTooltipProps = {
  content: string;
  size?: number;
  position?: 'top' | 'bottom' | 'left' | 'right';
  className?: string;
};

export default function InfoTooltip({
  content,
  size = 14,
  position = 'top',
  className = '',
}: InfoTooltipProps) {
  const [visible, setVisible] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setVisible(false);
      }
    }
    if (visible) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [visible]);

  return (
    <div
      ref={containerRef}
      className={`info-tooltip-wrap ${className}`}
      onMouseEnter={() => setVisible(true)}
      onMouseLeave={() => setVisible(false)}
      onFocus={() => setVisible(true)}
      onBlur={() => setVisible(false)}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        position: 'relative',
        cursor: 'help',
        verticalAlign: 'middle',
      }}
    >
      <button
        type="button"
        aria-label="More information"
        className="info-tooltip-btn"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setVisible((prev) => !prev);
        }}
        style={{
          background: 'none',
          border: 'none',
          padding: 2,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'var(--text-muted)',
          cursor: 'pointer',
          borderRadius: '50%',
          transition: 'all 0.15s ease',
        }}
      >
        <Icon name="info" size={size} />
      </button>

      {visible && (
        <div
          role="tooltip"
          className={`info-tooltip-popup ${position}`}
          style={{
            position: 'absolute',
            zIndex: 1000,
            width: 'max-content',
            maxWidth: 240,
            background: 'var(--surface-elevated, #1e293b)',
            color: 'var(--text-primary)',
            border: '1px solid var(--line-strong, #334155)',
            boxShadow: '0 8px 24px rgba(0, 0, 0, 0.18)',
            padding: '8px 12px',
            borderRadius: 'var(--radius-md, 10px)',
            fontSize: 12,
            lineHeight: 1.45,
            fontWeight: 450,
            pointerEvents: 'none',
            backdropFilter: 'blur(12px)',
            animation: 'tooltipFadeIn 0.15s cubic-bezier(0.16, 1, 0.3, 1)',
            ...(position === 'top'
              ? { bottom: 'calc(100% + 8px)', left: '50%', transform: 'translateX(-50%)' }
              : position === 'bottom'
              ? { top: 'calc(100% + 8px)', left: '50%', transform: 'translateX(-50%)' }
              : position === 'left'
              ? { right: 'calc(100% + 8px)', top: '50%', transform: 'translateY(-50%)' }
              : { left: 'calc(100% + 8px)', top: '50%', transform: 'translateY(-50%)' }),
          }}
        >
          {content}
        </div>
      )}
    </div>
  );
}
