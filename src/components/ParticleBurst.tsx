import React from 'react';

interface ParticleBurstProps {
  burstKey: number;
  tone: 'up' | 'down';
}

const VECTORS: Array<{ tx: string; ty: string; size: number; delay: string }> = [
  { tx: '0px', ty: '-18px', size: 4, delay: '0ms' },
  { tx: '13px', ty: '-13px', size: 3.5, delay: '20ms' },
  { tx: '18px', ty: '0px', size: 4, delay: '10ms' },
  { tx: '12px', ty: '12px', size: 3, delay: '30ms' },
  { tx: '-13px', ty: '-13px', size: 3.5, delay: '15ms' },
  { tx: '-18px', ty: '0px', size: 4, delay: '25ms' },
  { tx: '-12px', ty: '12px', size: 3, delay: '10ms' },
  { tx: '0px', ty: '16px', size: 3, delay: '35ms' },
];

export const ParticleBurst: React.FC<ParticleBurstProps> = ({ burstKey, tone }) => {
  if (burstKey <= 0) return null;

  const colorClass =
    tone === 'up'
      ? 'bg-emerald-500 dark:bg-emerald-400'
      : 'bg-rose-500 dark:bg-rose-400';

  return (
    <span
      key={burstKey}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-visible"
    >
      {VECTORS.map((v, idx) => (
        <span
          key={idx}
          className={`particle-dot absolute rounded-full ${colorClass}`}
          style={
            {
              width: `${v.size}px`,
              height: `${v.size}px`,
              animationDelay: v.delay,
              '--tx': v.tx,
              '--ty': v.ty,
            } as React.CSSProperties
          }
        />
      ))}
    </span>
  );
};
