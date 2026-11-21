'use client';

export default function Readiness({
  label,
  value,
  ok,
}: {
  label: string;
  value: string;
  ok: boolean;
}) {
  return (
    <div className="readiness-item">
      <span className={`readiness-dot ${ok ? 'ok' : ''}`} />
      <span>{label}</span>
      <b>{value}</b>
    </div>
  );
}
