import React, { useMemo, useState } from 'react';
import { ExternalLink, ShieldAlert, Sparkles, Timer } from 'lucide-react';
import type { AgentId } from '../config/models';
import type { ConfidenceSummary, DebateTrace, StructuredClaim } from '../core/types';
import { triggerHaptic } from '../utils/theme';
import { MarkdownRenderer } from './MarkdownRenderer';

interface DebateOrbitProps {
  trace: DebateTrace;
  confidence?: ConfidenceSummary;
  isLive?: boolean;
  liveStep?: string;
}

const AGENT_META: Record<AgentId, { label: string; short: string; color: string; providerLabel: string }> = {
  analyst: { label: 'Analis', short: 'AN', color: '#0ea5e9', providerLabel: 'Gemini' },
  observer: { label: 'Pengamat', short: 'PG', color: '#14b8a6', providerLabel: 'Gemini' },
  researcher: { label: 'Peneliti', short: 'PN', color: '#6366f1', providerLabel: 'Gemini' },
  strategist: { label: 'Strategis', short: 'ST', color: '#f59e0b', providerLabel: 'Groq' },
  planner: { label: 'Perencana', short: 'PR', color: '#ec4899', providerLabel: 'Groq' },
};

const CRITIC_LABELS: Record<'falsificationist' | 'assumption_checker', string> = {
  falsificationist: 'Falsifikator',
  assumption_checker: 'Cek Asumsi',
};

function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} mdtk`;
  return `${(ms / 1000).toFixed(1)} dtk`;
}

const DebateOrbit: React.FC<DebateOrbitProps> = ({
  trace,
  confidence,
  isLive = false,
  liveStep,
}) => {
  const [selectedNode, setSelectedNode] = useState<'core' | AgentId>('core');

  // Group claims by agentId
  const claimsByAgent = useMemo(() => {
    const map = new Map<AgentId, StructuredClaim[]>();
    for (const c of trace.claims) {
      const list = map.get(c.agentId) ?? [];
      list.push(c);
      map.set(c.agentId, list);
    }
    return map;
  }, [trace.claims]);

  const activeAgents = useMemo<AgentId[]>(() => {
    const ids = Array.from(claimsByAgent.keys());
    if (ids.length > 0) return ids;
    return isLive ? ['analyst', 'strategist'] : [];
  }, [claimsByAgent, isLive]);

  // Map claimId -> agentId for critic pulse targets
  const claimToAgent = useMemo(() => {
    const m = new Map<string, AgentId>();
    for (const c of trace.claims) {
      m.set(c.id.toUpperCase(), c.agentId);
    }
    return m;
  }, [trace.claims]);

  // Coordinates on SVG 320x252
  const cx = 160;
  const cy = 114;
  const ringR = 80;

  const agentPositions = useMemo(() => {
    const n = Math.max(1, activeAgents.length);
    return activeAgents.map((id, idx) => {
      // Spread across top/side arc so critics fit cleanly at bottom
      const startAngle = -Math.PI / 2;
      const angle =
        n === 1
          ? startAngle
          : n === 2
            ? idx === 0
              ? -Math.PI * 0.78
              : -Math.PI * 0.22
            : startAngle + ((idx - (n - 1) / 2) * (Math.PI * 1.18)) / Math.max(1, n - 1);
      return {
        id,
        x: cx + ringR * Math.cos(angle),
        y: cy + ringR * Math.sin(angle),
      };
    });
  }, [activeAgents]);

  const criticPositions = useMemo(
    () => [
      { id: 'falsificationist' as const, x: 96, y: 214, label: 'Falsifikator' },
      { id: 'assumption_checker' as const, x: 224, y: 214, label: 'Cek Asumsi' },
    ],
    [],
  );

  // Deduplicated critic -> agent attack beams
  const attackBeams = useMemo(() => {
    const seen = new Set<string>();
    const beams: Array<{
      key: string;
      fromX: number;
      fromY: number;
      toX: number;
      toY: number;
      severity: 'low' | 'medium' | 'high';
    }> = [];

    for (const cr of trace.critiques) {
      const targetAgent = claimToAgent.get(cr.targetClaimId.toUpperCase());
      if (!targetAgent) continue;
      const from = criticPositions.find((p) => p.id === cr.criticId);
      const to = agentPositions.find((p) => p.id === targetAgent);
      if (!from || !to) continue;
      const key = `${cr.criticId}->${targetAgent}`;
      if (seen.has(key)) continue;
      seen.add(key);
      beams.push({
        key,
        fromX: from.x,
        fromY: from.y,
        toX: to.x,
        toY: to.y,
        severity: cr.severity,
      });
    }
    return beams;
  }, [trace.critiques, claimToAgent, criticPositions, agentPositions]);

  const budgetPct = Math.min(
    100,
    Math.round((trace.llmCallsUsed / Math.max(1, trace.llmCallBudget)) * 100),
  );

  const selectedClaims = selectedNode === 'core' ? [] : claimsByAgent.get(selectedNode) ?? [];
  const selectedCritiques = useMemo(() => {
    if (selectedNode === 'core') return trace.critiques;
    const ids = new Set(selectedClaims.map((c) => c.id.toUpperCase()));
    return trace.critiques.filter((cr) => ids.has(cr.targetClaimId.toUpperCase()));
  }, [selectedNode, selectedClaims, trace.critiques]);

  const maxStepMs = useMemo(() => {
    const list = trace.stepTimings ?? [];
    return Math.max(1, ...list.map((s) => s.durationMs));
  }, [trace.stepTimings]);

  const coreColor =
    isLive
      ? '#8b5cf6'
      : confidence && confidence.percent >= 70
        ? '#10b981'
        : confidence && confidence.percent >= 45
          ? '#f59e0b'
          : 'var(--accent)';

  return (
    <div className="space-y-4">
      {/* Interactive Orbit SVG */}
      <div className="glass-inset relative overflow-hidden rounded-2xl p-2">
        <div className="flex items-center justify-between px-2 pt-1 text-[11px] text-[var(--ink-subtle)]">
          <span>Ketuk simpul agen untuk inspeksi</span>
          <span className="font-mono uppercase">{trace.route}</span>
        </div>

        <svg
          viewBox="0 0 320 248"
          className="mx-auto block h-auto w-full max-w-[340px] select-none"
          role="img"
          aria-label="Diagram orbit debat multi-agen"
        >
          {/* Ambient guide rings */}
          <circle
            cx={cx}
            cy={cy}
            r={ringR}
            fill="none"
            stroke="var(--glass-border)"
            strokeWidth="1"
            strokeDasharray="3 5"
          />
          <circle
            cx={cx}
            cy={cy}
            r={44}
            fill="none"
            stroke="var(--glass-border)"
            strokeWidth="0.75"
          />

          {/* Convergence beams: agents -> synthesis core */}
          {agentPositions.map((pos) => {
            const meta = AGENT_META[pos.id];
            const active = selectedNode === pos.id || selectedNode === 'core';
            return (
              <line
                key={`beam-${pos.id}`}
                x1={pos.x}
                y1={pos.y}
                x2={cx}
                y2={cy}
                stroke={meta.color}
                strokeOpacity={active ? 0.55 : 0.18}
                strokeWidth={selectedNode === pos.id ? 2 : 1.25}
                className="svg-dash-flow"
              />
            );
          })}

          {/* Thin red critic attack pulses */}
          {attackBeams.map((b) => {
            const midX = (b.fromX + b.toX) / 2;
            const midY = (b.fromY + b.toY) / 2 + 12;
            return (
              <path
                key={b.key}
                d={`M ${b.fromX} ${b.fromY} Q ${midX} ${midY} ${b.toX} ${b.toY}`}
                fill="none"
                stroke="#ef4444"
                strokeOpacity={b.severity === 'high' ? 0.78 : 0.48}
                strokeWidth={b.severity === 'high' ? 1.5 : 1}
                className="svg-dash-flow"
              />
            );
          })}

          {/* Critic nodes at bottom */}
          {trace.critiques.length > 0 &&
            criticPositions.map((cp) => {
              const count = trace.critiques.filter((c) => c.criticId === cp.id).length;
              return (
                <g key={cp.id}>
                  <circle
                    cx={cp.x}
                    cy={cp.y}
                    r={12}
                    fill="var(--glass-strong)"
                    stroke="#ef4444"
                    strokeOpacity={count > 0 ? 0.65 : 0.25}
                    strokeWidth="1.2"
                  />
                  <text
                    x={cp.x}
                    y={cp.y + 3.5}
                    textAnchor="middle"
                    className="fill-rose-600 dark:fill-rose-400 font-mono text-[9px] font-semibold"
                  >
                    {count}
                  </text>
                  <text
                    x={cp.x}
                    y={cp.y + 24}
                    textAnchor="middle"
                    className="fill-[var(--ink-subtle)] text-[9.5px] font-medium"
                  >
                    {cp.label}
                  </text>
                </g>
              );
            })}

          {/* Central Synthesis Core */}
          <g
            onClick={() => {
              triggerHaptic('light');
              setSelectedNode('core');
            }}
            className="cursor-pointer"
            role="button"
            tabIndex={0}
            aria-label="Inspeksi inti sintesis"
          >
            <circle
              cx={cx}
              cy={cy}
              r={27}
              fill={coreColor}
              fillOpacity="0.16"
              className="svg-pulse-ring"
            />
            <circle
              cx={cx}
              cy={cy}
              r={24}
              fill="var(--glass-strong)"
              stroke={coreColor}
              strokeWidth={selectedNode === 'core' ? 2.5 : 1.5}
            />
            <text
              x={cx}
              y={cy - 1}
              textAnchor="middle"
              className="fill-[var(--ink)] font-mono text-[12px] font-bold"
            >
              {isLive ? '…' : confidence ? `${confidence.percent}%` : 'INTI'}
            </text>
            <text
              x={cx}
              y={cy + 11}
              textAnchor="middle"
              className="fill-[var(--ink-subtle)] text-[8px] uppercase tracking-wider"
            >
              Sintesis
            </text>
          </g>

          {/* Proposer agent nodes */}
          {agentPositions.map((pos) => {
            const meta = AGENT_META[pos.id];
            const claims = claimsByAgent.get(pos.id) ?? [];
            const isSelected = selectedNode === pos.id;
            const avgScore =
              claims.length > 0
                ? claims.reduce((acc, c) => acc + (c.adjustedScore ?? c.confidence), 0) /
                  claims.length
                : null;

            return (
              <g
                key={pos.id}
                onClick={() => {
                  triggerHaptic('light');
                  setSelectedNode(pos.id);
                }}
                className="cursor-pointer"
                role="button"
                tabIndex={0}
                aria-label={`Inspeksi agen ${meta.label} (${claims.length} klaim)`}
              >
                {(isLive || isSelected) && (
                  <circle
                    cx={pos.x}
                    cy={pos.y}
                    r={22}
                    fill={meta.color}
                    fillOpacity="0.2"
                    className="svg-pulse-ring"
                  />
                )}
                <circle
                  cx={pos.x}
                  cy={pos.y}
                  r={18}
                  fill="var(--glass-strong)"
                  stroke={meta.color}
                  strokeWidth={isSelected ? 2.6 : 1.5}
                />
                <text
                  x={pos.x}
                  y={pos.y + 1}
                  textAnchor="middle"
                  className="fill-[var(--ink)] font-display text-[10px] font-bold"
                >
                  {meta.short}
                </text>
                {avgScore !== null && (
                  <text
                    x={pos.x}
                    y={pos.y + 10.5}
                    textAnchor="middle"
                    className="fill-[var(--ink-subtle)] font-mono text-[7.5px]"
                  >
                    {avgScore.toFixed(2)}
                  </text>
                )}
                <text
                  x={pos.x}
                  y={pos.y - 23}
                  textAnchor="middle"
                  className={`text-[10px] font-medium ${
                    isSelected ? 'fill-[var(--ink)] font-semibold' : 'fill-[var(--ink-muted)]'
                  }`}
                >
                  {meta.label}
                </text>
              </g>
            );
          })}
        </svg>

        {isLive && liveStep && (
          <p className="pb-1.5 text-center text-xs text-violet-600 dark:text-violet-300">
            {liveStep}
          </p>
        )}
      </div>

      {/* Quick node selector tabs for one-handed tap accessibility */}
      {activeAgents.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Pilih agen">
          <button
            type="button"
            role="tab"
            aria-selected={selectedNode === 'core'}
            onClick={() => {
              triggerHaptic('light');
              setSelectedNode('core');
            }}
            className={`tap-spring min-h-[36px] rounded-xl px-2.5 text-xs font-medium transition-colors ${
              selectedNode === 'core'
                ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'text-[var(--ink-muted)] hover:bg-[var(--glass-inset)]'
            }`}
          >
            Ringkasan
          </button>
          {activeAgents.map((id) => {
            const meta = AGENT_META[id];
            const count = (claimsByAgent.get(id) ?? []).length;
            const active = selectedNode === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  triggerHaptic('light');
                  setSelectedNode(id);
                }}
                className={`tap-spring min-h-[36px] rounded-xl px-2.5 text-xs font-medium transition-colors ${
                  active
                    ? 'bg-[var(--accent-soft)] text-[var(--ink)]'
                    : 'text-[var(--ink-muted)] hover:bg-[var(--glass-inset)]'
                }`}
              >
                <span
                  className="mr-1.5 inline-block h-2 w-2 rounded-full"
                  style={{ backgroundColor: meta.color }}
                />
                {meta.label} <span className="font-mono text-[10px] opacity-70">{count}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Selected Node Detail Panel */}
      {selectedNode === 'core' ? (
        <div className="space-y-3 text-xs">
          <div className="glass-inset rounded-2xl p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-display font-semibold text-[var(--ink)]">
                <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
                Ringkasan Sintesis
              </span>
              <span className="font-mono text-[11px] text-[var(--ink-muted)]">
                {trace.claims.length} klaim · {trace.critiques.length} kritik
              </span>
            </div>

            {confidence && (
              <p className="text-[var(--ink-muted)] leading-relaxed">
                Verdict: <span className="font-medium text-[var(--ink)]">{confidence.verdict}</span>
                {confidence.unverifiedLabel ? ` — ${confidence.unverifiedLabel}.` : ''}
                {confidence.loweredBySelfAssess && ' (Diturunkan oleh evaluasi mandiri.)'}
              </p>
            )}

            {trace.hadRebuttal && trace.rebuttalSummary && (
              <div className="pt-1.5 border-t border-[var(--glass-border)] space-y-1">
                <p className="text-[11px] font-semibold text-[var(--ink)]">Ringkasan sanggahan</p>
                <div className="text-[var(--ink-muted)]">
                  <MarkdownRenderer content={trace.rebuttalSummary} compact />
                </div>
              </div>
            )}

            {trace.rebuttalSkippedByTimeout && (
              <p className="text-[11px] text-amber-700 dark:text-amber-400">
                Ronde sanggahan dilewati karena total waktu mendekati batas 120 dtk.
              </p>
            )}

            {trace.modelsUsed.length > 0 && (
              <p className="pt-1 border-t border-[var(--glass-border)] font-mono text-[10.5px] text-[var(--ink-subtle)] break-all">
                Model: {Array.from(new Set(trace.modelsUsed)).join(' · ')}
              </p>
            )}
          </div>

          {/* Live data tools used */}
          {trace.liveToolsUsed.length > 0 && (
            <div className="glass-inset rounded-2xl p-3 space-y-2">
              <p className="font-display font-semibold text-[var(--ink)]">
                Sumber data langsung ({trace.liveToolsUsed.length})
              </p>
              <ul className="space-y-2">
                {trace.liveToolsUsed.map((tool, i) => (
                  <li key={`${tool.tool}-${i}`} className="text-[11px] leading-relaxed">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[var(--ink)]">{tool.source}</span>
                      <span
                        className={`font-mono text-[10px] ${
                          tool.ok
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {tool.ok ? 'OK' : 'Gagal'}
                      </span>
                    </div>
                    <p className="text-[var(--ink-muted)]">{tool.summary}</p>
                    {tool.urls && tool.urls.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
                        {tool.urls.slice(0, 4).map((u, ui) => (
                          <a
                            key={ui}
                            href={u.uri}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-0.5 text-[10.5px] text-[var(--accent)] hover:underline"
                          >
                            {u.title || 'Sumber'}
                            <ExternalLink className="h-2.5 w-2.5" />
                          </a>
                        ))}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-2.5 text-xs">
          <div className="flex items-center justify-between px-0.5">
            <span className="font-display font-semibold text-[var(--ink)]">
              {AGENT_META[selectedNode].label}
            </span>
            {selectedClaims[0] && (
              <span className="font-mono text-[10.5px] text-[var(--ink-subtle)] truncate max-w-[200px]">
                {selectedClaims[0].modelUsed}
              </span>
            )}
          </div>

          {selectedClaims.length === 0 ? (
            <p className="glass-inset rounded-2xl p-3 text-[var(--ink-muted)]">
              Belum ada klaim terstruktur dari agen ini.
            </p>
          ) : (
            selectedClaims.map((claim) => {
              const score = claim.adjustedScore ?? claim.confidence;
              return (
                <div key={claim.id} className="glass-inset rounded-2xl p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 font-mono text-[10.5px]">
                    <span className="text-[var(--ink-subtle)]">
                      {claim.id} · {claim.type}
                    </span>
                    <span className="font-semibold text-[var(--accent)]">
                      skor {score.toFixed(2)}
                    </span>
                  </div>
                  <p className="text-[12.5px] leading-relaxed text-[var(--ink)]">{claim.claim}</p>
                  {claim.evidence && (
                    <p className="text-[11px] leading-relaxed text-[var(--ink-muted)]">
                      <span className="font-semibold text-[var(--ink)]">Bukti:</span> {claim.evidence}
                    </p>
                  )}
                  {claim.action && (
                    <p className="text-[11px] leading-relaxed text-[var(--ink-muted)]">
                      <span className="font-semibold text-[var(--ink)]">Aksi:</span> {claim.action}
                    </p>
                  )}
                  {claim.uncertain && (
                    <p className="text-[11px] leading-relaxed text-[var(--ink-muted)]">
                      <span className="font-semibold text-[var(--ink)]">Ragu:</span> {claim.uncertain}
                    </p>
                  )}
                </div>
              );
            })
          )}

          {selectedCritiques.length > 0 && (
            <div className="glass-inset rounded-2xl p-3 space-y-1.5">
              <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-rose-700 dark:text-rose-400">
                <ShieldAlert className="h-3.5 w-3.5" />
                Kritik tertuju ({selectedCritiques.length})
              </p>
              {selectedCritiques.map((cr, idx) => (
                <div key={idx} className="text-[11px] leading-relaxed text-[var(--ink-muted)]">
                  <span className="font-mono text-[10px] text-rose-600 dark:text-rose-400">
                    [{cr.targetClaimId} · {CRITIC_LABELS[cr.criticId]}]
                  </span>{' '}
                  {cr.attack}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Compact Timing Timeline & Call Budget */}
      <div className="glass-inset rounded-2xl p-3 space-y-2.5 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-display font-semibold text-[var(--ink)]">
            <Timer className="h-3.5 w-3.5 text-[var(--accent)]" />
            Linimasa & Anggaran
          </span>
          <span className="font-mono text-[11px] tabular-nums text-[var(--ink-muted)]">
            Total {formatDuration(trace.durationMs)}
          </span>
        </div>

        {/* LLM call budget bar */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-[var(--ink-muted)]">Panggilan LLM</span>
            <span className="font-mono font-semibold tabular-nums text-[var(--ink)]">
              {trace.llmCallsUsed}/{trace.llmCallBudget}
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--glass-border)]">
            <div
              className="h-full rounded-full bg-[var(--accent)] transition-all duration-500"
              style={{ width: `${budgetPct}%` }}
            />
          </div>
        </div>

        {/* Per-step timings */}
        {trace.stepTimings && trace.stepTimings.length > 0 && (
          <div className="space-y-1.5 pt-1 border-t border-[var(--glass-border)]">
            {trace.stepTimings.map((st, idx) => {
              const widthPct = st.skipped
                ? 4
                : Math.max(6, Math.round((st.durationMs / maxStepMs) * 100));
              return (
                <div key={`${st.step}-${idx}`} className="space-y-0.5">
                  <div className="flex items-start justify-between gap-2 text-[10.5px] leading-snug">
                    <span className="min-w-0 text-[var(--ink-muted)] break-words">
                      <span className="font-medium text-[var(--ink)]">{st.step}</span>
                      {st.model && (
                        <span className="font-mono text-[10px] text-[var(--ink-subtle)]">
                          {' '}· {st.model}
                        </span>
                      )}
                      {st.note ? ` · ${st.note}` : ''}
                      {st.failoverNote && (
                        <span className="text-amber-700 dark:text-amber-400">
                          {' '}({st.failoverNote})
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 font-mono tabular-nums text-[var(--ink)]">
                      {st.skipped ? 'dilewati' : formatDuration(st.durationMs)}
                    </span>
                  </div>
                  <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--glass-border)]">
                    <div
                      className={`h-full rounded-full ${
                        st.skipped
                          ? 'bg-[var(--ink-subtle)]/40'
                          : 'bg-[var(--accent)]/75'
                      }`}
                      style={{ width: `${widthPct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export default DebateOrbit;
