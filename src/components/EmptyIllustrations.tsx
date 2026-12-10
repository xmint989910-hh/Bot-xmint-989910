import React from 'react';

export const ChatEmptyOrb: React.FC<{ className?: string }> = ({ className = 'w-28 h-28' }) => (
  <svg
    viewBox="0 0 120 120"
    fill="none"
    className={className}
    aria-hidden="true"
  >
    <defs>
      <radialGradient id="xm-orb-core" cx="42%" cy="38%" r="60%">
        <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.42" />
        <stop offset="60%" stopColor="var(--accent)" stopOpacity="0.12" />
        <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
      </radialGradient>
    </defs>
    <circle cx="60" cy="60" r="46" stroke="var(--glass-border)" strokeWidth="1" strokeDasharray="3 5" />
    <circle cx="60" cy="60" r="32" stroke="var(--accent)" strokeOpacity="0.3" strokeWidth="1" />
    <circle cx="60" cy="60" r="24" fill="url(#xm-orb-core)" />
    <circle cx="60" cy="60" r="9" stroke="var(--accent)" strokeWidth="1.6" fill="var(--glass)" />
    <circle cx="60" cy="14" r="3.5" fill="var(--accent)" fillOpacity="0.85" />
    <circle cx="98" cy="82" r="3" fill="var(--accent)" fillOpacity="0.55" />
    <circle cx="22" cy="82" r="2.5" fill="var(--ink-subtle)" fillOpacity="0.6" />
    <path
      d="M60 17.5 L60 51 M95.4 80.5 L67.8 64.5 M24.6 80.5 L52.2 64.5"
      stroke="var(--accent)"
      strokeOpacity="0.24"
      strokeWidth="1"
    />
  </svg>
);

export const InspectorEmptyOrbit: React.FC<{ className?: string }> = ({ className = 'w-24 h-24' }) => (
  <svg viewBox="0 0 100 100" fill="none" className={className} aria-hidden="true">
    <circle cx="50" cy="50" r="36" stroke="var(--glass-border)" strokeWidth="1" strokeDasharray="4 4" />
    <circle cx="50" cy="50" r="20" stroke="var(--glass-border)" strokeWidth="1" />
    <circle cx="50" cy="50" r="6" fill="var(--accent)" fillOpacity="0.35" stroke="var(--accent)" strokeWidth="1.2" />
    <circle cx="50" cy="14" r="3" fill="var(--ink-subtle)" fillOpacity="0.5" />
    <circle cx="81" cy="68" r="3" fill="var(--ink-subtle)" fillOpacity="0.5" />
    <circle cx="19" cy="68" r="3" fill="var(--ink-subtle)" fillOpacity="0.5" />
  </svg>
);

export const PlannerEmptyGraph: React.FC<{ className?: string }> = ({ className = 'w-32 h-20' }) => (
  <svg viewBox="0 0 160 88" fill="none" className={className} aria-hidden="true">
    <path
      d="M34 44 C56 44, 56 22, 78 22 M34 44 C56 44, 56 66, 78 66 M102 22 C118 22, 118 44, 128 44 M102 66 C118 66, 118 44, 128 44"
      stroke="var(--accent)"
      strokeOpacity="0.4"
      strokeWidth="1.4"
      strokeDasharray="4 4"
    />
    <rect x="14" y="34" width="20" height="20" rx="6" fill="var(--glass)" stroke="var(--accent)" strokeWidth="1.4" />
    <rect x="78" y="12" width="24" height="20" rx="6" fill="var(--glass)" stroke="var(--glass-border)" strokeWidth="1.2" />
    <rect x="78" y="56" width="24" height="20" rx="6" fill="var(--glass)" stroke="var(--glass-border)" strokeWidth="1.2" />
    <circle cx="138" cy="44" r="10" fill="var(--accent)" fillOpacity="0.16" stroke="var(--accent)" strokeWidth="1.4" />
  </svg>
);

export const MemoryEmptyTimeline: React.FC<{ className?: string }> = ({ className = 'w-24 h-24' }) => (
  <svg viewBox="0 0 100 100" fill="none" className={className} aria-hidden="true">
    <line x1="28" y1="16" x2="28" y2="84" stroke="var(--glass-border)" strokeWidth="1.5" strokeDasharray="3 4" />
    <circle cx="28" cy="26" r="4.5" fill="var(--accent)" fillOpacity="0.7" />
    <rect x="42" y="20" width="42" height="12" rx="4" fill="var(--glass)" stroke="var(--glass-border)" strokeWidth="1" />
    <circle cx="28" cy="52" r="4" fill="var(--glass)" stroke="var(--accent)" strokeWidth="1.3" />
    <rect x="42" y="46" width="34" height="12" rx="4" fill="var(--glass)" stroke="var(--glass-border)" strokeWidth="1" />
    <circle cx="28" cy="76" r="3.5" fill="var(--glass)" stroke="var(--ink-subtle)" strokeWidth="1.1" />
    <rect x="42" y="70" width="26" height="12" rx="4" fill="var(--glass)" stroke="var(--glass-border)" strokeWidth="1" />
  </svg>
);
