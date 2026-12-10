import React from 'react';
import type { ConfidenceSummary } from '../core/types';

interface ConfidenceRingProps {
  confidence?: ConfidenceSummary;
  isLive?: boolean;
  size?: number;
  showLabel?: boolean;
}

export function getConfidenceTone(percent: number): {
  stroke: string;
  textClass: string;
  label: string;
} {
  if (percent >= 70) {
    return {
      stroke: '#10b981',
      textClass: 'text-emerald-700 dark:text-emerald-400',
      label: 'Tinggi',
    };
  }
  if (percent >= 45) {
    return {
      stroke: '#f59e0b',
      textClass: 'text-amber-700 dark:text-amber-400',
      label: 'Sedang',
    };
  }
  return {
    stroke: '#ef4444',
    textClass: 'text-red-700 dark:text-red-400',
    label: 'Rendah',
  };
}

export const ConfidenceRing: React.FC<ConfidenceRingProps> = ({
  confidence,
  isLive = false,
  size = 38,
  showLabel = false,
}) => {
  const strokeWidth = 2.75;
  const radius = (size - strokeWidth * 2) / 2;
  const circumference = 2 * Math.PI * radius;

  // Fast-path greetings & plain messages: NO ring, NO confidence label
  if (!confidence && !isLive) {
    return (
      <div
        className="relative flex shrink-0 items-center justify-center rounded-full glass-inset text-[11px] font-display font-semibold tracking-tight text-[var(--ink-muted)] select-none"
        style={{ width: size, height: size }}
        aria-hidden="true"
      >
        xm
      </div>
    );
  }

  if (isLive && !confidence) {
    return (
      <div
        className="relative flex shrink-0 items-center justify-center select-none"
        style={{ width: size, height: size }}
        aria-label="xmint-989910 sedang berpikir"
      >
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="var(--glass-border)"
            strokeWidth={strokeWidth}
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="#8b5cf6"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={`${circumference * 0.32} ${circumference * 0.68}`}
            className="animate-spin origin-center"
          />
        </svg>
        <span className="absolute text-[10px] font-display font-semibold tracking-tight text-violet-600 dark:text-violet-300">
          xm
        </span>
      </div>
    );
  }

  const pct = Math.max(0, Math.min(100, confidence!.percent));
  const offset = circumference * (1 - pct / 100);
  const tone = getConfidenceTone(pct);

  return (
    <div className="inline-flex items-center gap-2 shrink-0">
      <div
        className="relative flex items-center justify-center select-none"
        style={{ width: size, height: size }}
        role="img"
        aria-label={`Keyakinan ${pct} persen (${tone.label})`}
        title={`Keyakinan ${pct}% — ${confidence!.verdict}`}
      >
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="var(--glass-inset)"
            stroke="var(--glass-border)"
            strokeWidth={strokeWidth}
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={tone.stroke}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            className="transition-[stroke-dashoffset] duration-700 ease-out"
          />
        </svg>
        <span className="absolute font-mono text-[10px] font-semibold tabular-nums text-[var(--ink)]">
          {pct}
        </span>
      </div>

      {showLabel && (
        <span className={`font-mono text-[11px] font-medium tabular-nums ${tone.textClass}`}>
          Keyakinan {pct}%
        </span>
      )}
    </div>
  );
};
