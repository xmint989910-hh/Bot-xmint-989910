import React, { useMemo, useState } from 'react';
import { Check, Copy, ExternalLink } from 'lucide-react';
import { parseMarkdownBlocks, type InlineNode } from '../utils/markdown';
import { triggerHaptic } from '../utils/theme';

interface MarkdownRendererProps {
  content: string;
  animateReveal?: boolean;
  compact?: boolean;
}

function renderInline(nodes: InlineNode[], keyPrefix: string): React.ReactNode[] {
  return nodes.map((node, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (node.type) {
      case 'text': {
        if (!node.value.includes('\n')) return <React.Fragment key={key}>{node.value}</React.Fragment>;
        const lines = node.value.split('\n');
        return (
          <React.Fragment key={key}>
            {lines.map((part, li) => (
              <React.Fragment key={`${key}-l-${li}`}>
                {li > 0 && <br />}
                {part}
              </React.Fragment>
            ))}
          </React.Fragment>
        );
      }
      case 'strong':
        return (
          <strong key={key} className="font-semibold text-[var(--ink)]">
            {renderInline(node.children, key)}
          </strong>
        );
      case 'em':
        return (
          <em key={key} className="italic">
            {renderInline(node.children, key)}
          </em>
        );
      case 'strike':
        return (
          <del key={key} className="line-through opacity-75">
            {renderInline(node.children, key)}
          </del>
        );
      case 'code':
        return (
          <code
            key={key}
            className="font-mono text-[0.86em] px-1.5 py-0.5 rounded-md bg-[var(--glass-inset)] border border-[var(--glass-border)] text-[var(--ink)] break-words"
          >
            {node.value}
          </code>
        );
      case 'link':
        return (
          <a
            key={key}
            href={node.href}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-baseline gap-0.5 text-[var(--accent)] hover:underline underline-offset-2 break-words"
          >
            <span>{node.label}</span>
            <ExternalLink className="w-3 h-3 inline self-center shrink-0 opacity-75" aria-hidden="true" />
          </a>
        );
    }
  });
}

function CodeBlock({ language, value }: { language: string; value: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      triggerHaptic(10);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked in sandbox
    }
  };

  return (
    <div className="my-2.5 rounded-xl overflow-hidden glass-inset">
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-[var(--glass-border)] text-[11px] font-mono text-[var(--ink-subtle)]">
        <span>{language || 'kode'}</span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          aria-label="Salin blok kode"
          className="tap-spring inline-flex items-center gap-1 min-h-[28px] px-2 rounded-md hover:text-[var(--ink)] transition-colors"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-[var(--accent)]" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copied ? 'Tersalin' : 'Salin'}</span>
        </button>
      </div>
      <div className="overflow-x-auto">
        <pre className="p-3 text-xs font-mono leading-relaxed text-[var(--ink)] whitespace-pre">
          <code>{value}</code>
        </pre>
      </div>
    </div>
  );
}

export function MarkdownRenderer({
  content,
  animateReveal = false,
  compact = false,
}: MarkdownRendererProps) {
  const blocks = useMemo(() => parseMarkdownBlocks(content), [content]);

  const baseText = compact
    ? 'text-xs sm:text-[13px] leading-[1.6]'
    : 'text-sm sm:text-[15px] leading-[1.68]';

  return (
    <div className={`space-y-2.5 text-[var(--ink)] break-words ${baseText}`}>
      {blocks.map((block, idx) => {
        const revealClass = animateReveal ? 'animate-para-reveal' : '';
        const revealStyle = animateReveal
          ? { animationDelay: `${Math.min(idx * 45, 360)}ms` }
          : undefined;

        switch (block.type) {
          case 'heading': {
            const cls =
              block.level === 1
                ? 'font-display text-lg sm:text-xl font-semibold tracking-tight mt-3 first:mt-0'
                : block.level === 2
                  ? 'font-display text-base sm:text-lg font-semibold tracking-tight mt-3 first:mt-0'
                  : 'font-display text-sm sm:text-[15px] font-semibold tracking-tight mt-2.5 first:mt-0 text-[var(--ink)]';
            const Tag = block.level === 1 ? 'h2' : block.level === 2 ? 'h3' : 'h4';
            return (
              <Tag key={idx} className={`${cls} ${revealClass}`} style={revealStyle}>
                {renderInline(block.children, `h-${idx}`)}
              </Tag>
            );
          }

          case 'paragraph':
            return (
              <p key={idx} className={`${revealClass}`} style={revealStyle}>
                {renderInline(block.children, `p-${idx}`)}
              </p>
            );

          case 'ul':
            return (
              <ul
                key={idx}
                className={`list-disc pl-5 space-y-1.5 marker:text-[var(--accent)] ${revealClass}`}
                style={revealStyle}
              >
                {block.items.map((item, ii) => (
                  <li key={ii} className="leading-[1.62]">
                    {renderInline(item, `ul-${idx}-${ii}`)}
                  </li>
                ))}
              </ul>
            );

          case 'ol':
            return (
              <ol
                key={idx}
                className={`list-decimal pl-5 space-y-1.5 marker:font-mono marker:text-xs marker:text-[var(--ink-subtle)] ${revealClass}`}
                style={revealStyle}
              >
                {block.items.map((item, ii) => (
                  <li key={ii} className="leading-[1.62]">
                    {renderInline(item, `ol-${idx}-${ii}`)}
                  </li>
                ))}
              </ol>
            );

          case 'code':
            return (
              <div key={idx} className={revealClass} style={revealStyle}>
                <CodeBlock language={block.language} value={block.value} />
              </div>
            );

          case 'blockquote':
            return (
              <blockquote
                key={idx}
                className={`rounded-xl glass-inset px-3.5 py-2.5 text-[var(--ink-muted)] italic ${revealClass}`}
                style={revealStyle}
              >
                {renderInline(block.children, `bq-${idx}`)}
              </blockquote>
            );

          case 'table':
            return (
              <div
                key={idx}
                className={`my-2 overflow-x-auto rounded-xl glass-inset ${revealClass}`}
                style={revealStyle}
              >
                <table className="w-full text-left border-collapse text-xs sm:text-[13px] tabular-nums">
                  <thead>
                    <tr className="border-b border-[var(--glass-border)] text-[var(--ink-muted)]">
                      {block.headers.map((h, hi) => (
                        <th key={hi} className="py-2 px-3 font-semibold whitespace-nowrap">
                          {renderInline(h, `th-${idx}-${hi}`)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--glass-border)]">
                    {block.rows.map((row, ri) => (
                      <tr key={ri}>
                        {row.map((cell, ci) => (
                          <td key={ci} className="py-2 px-3 align-top text-[var(--ink)]">
                            {renderInline(cell, `td-${idx}-${ri}-${ci}`)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );

          case 'hr':
            return (
              <hr
                key={idx}
                className={`my-3 border-0 border-t border-[var(--glass-border)] ${revealClass}`}
                style={revealStyle}
              />
            );
        }
      })}
    </div>
  );
}
