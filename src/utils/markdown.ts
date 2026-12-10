export type InlineNode =
  | { type: 'text'; value: string }
  | { type: 'strong'; children: InlineNode[] }
  | { type: 'em'; children: InlineNode[] }
  | { type: 'strike'; children: InlineNode[] }
  | { type: 'code'; value: string }
  | { type: 'link'; label: string; href: string };

export type MarkdownBlock =
  | { type: 'heading'; level: 1 | 2 | 3 | 4; children: InlineNode[] }
  | { type: 'paragraph'; children: InlineNode[] }
  | { type: 'ul'; items: InlineNode[][] }
  | { type: 'ol'; items: InlineNode[][] }
  | { type: 'code'; language: string; value: string }
  | { type: 'blockquote'; children: InlineNode[] }
  | { type: 'table'; headers: InlineNode[][]; rows: InlineNode[][][] }
  | { type: 'hr' };

/** Allow ONLY http:// and https:// URLs; reject javascript:, data:, vbscript:, etc. */
export function sanitizeSafeUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

/** Parse inline Markdown safely into typed nodes (no raw HTML interpolation). */
export function parseInlineMarkdown(input: string, depth = 0): InlineNode[] {
  if (!input) return [];
  if (depth > 4) return [{ type: 'text', value: input }];

  const nodes: InlineNode[] = [];
  let cursor = 0;

  const tokenRe =
    /(`[^`\n]+`)|(\[([^\]\n]+)\]\(([^)\s]+)\))|(\*\*([^*\n]+(?:\*(?!\*)[^*\n]*)*)\*\*)|(__([^_\n]+(?:_(?!_)[^_\n]*)*)__)|(~~([^~\n]+)~~)|(\*([^*\n]+)\*)|((?<![\w])_([^_\n]+)_(?![\w]))/g;

  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(input)) !== null) {
    if (m.index > cursor) {
      nodes.push({ type: 'text', value: input.slice(cursor, m.index) });
    }

    if (m[1]) {
      nodes.push({ type: 'code', value: m[1].slice(1, -1) });
    } else if (m[2]) {
      const label = m[3];
      const safe = sanitizeSafeUrl(m[4]);
      if (safe) {
        nodes.push({ type: 'link', label, href: safe });
      } else {
        nodes.push({ type: 'text', value: label });
      }
    } else if (m[5]) {
      nodes.push({ type: 'strong', children: parseInlineMarkdown(m[6], depth + 1) });
    } else if (m[7]) {
      nodes.push({ type: 'strong', children: parseInlineMarkdown(m[8], depth + 1) });
    } else if (m[9]) {
      nodes.push({ type: 'strike', children: parseInlineMarkdown(m[10], depth + 1) });
    } else if (m[11]) {
      nodes.push({ type: 'em', children: parseInlineMarkdown(m[12], depth + 1) });
    } else if (m[13]) {
      nodes.push({ type: 'em', children: parseInlineMarkdown(m[14], depth + 1) });
    }

    cursor = tokenRe.lastIndex;
  }

  if (cursor < input.length) {
    nodes.push({ type: 'text', value: input.slice(cursor) });
  }

  return nodes;
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|')) return false;
  return /^\|?[\s:]*-{2,}[\s:]*(?:\|[\s:]*-{2,}[\s:]*)+\|?$/.test(trimmed);
}

/** Parse block-level Markdown safely into structured blocks. */
export function parseMarkdownBlocks(raw: string): MarkdownBlock[] {
  const normalized = raw.replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block
    const fenceMatch = trimmed.match(/^```([a-zA-Z0-9_+-]*)\s*$/);
    if (fenceMatch) {
      const language = fenceMatch[1] || '';
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1; // skip closing fence
      blocks.push({ type: 'code', language, value: codeLines.join('\n') });
      continue;
    }

    // Horizontal rule
    if (/^(?:[-*_]\s*){3,}$/.test(trimmed)) {
      blocks.push({ type: 'hr' });
      i += 1;
      continue;
    }

    // Headings (# to ####)
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length as 1 | 2 | 3 | 4;
      blocks.push({
        type: 'heading',
        level,
        children: parseInlineMarkdown(headingMatch[2].replace(/\s+#+\s*$/, '').trim()),
      });
      i += 1;
      continue;
    }

    // GFM pipe table (header + separator row)
    if (trimmed.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headerCells = splitTableRow(trimmed);
      i += 2;
      const rows: InlineNode[][][] = [];
      while (i < lines.length) {
        const rLine = lines[i].trim();
        if (!rLine || !rLine.includes('|')) break;
        const cells = splitTableRow(rLine);
        while (cells.length < headerCells.length) cells.push('');
        rows.push(cells.slice(0, headerCells.length).map((c) => parseInlineMarkdown(c)));
        i += 1;
      }
      blocks.push({
        type: 'table',
        headers: headerCells.map((h) => parseInlineMarkdown(h)),
        rows,
      });
      continue;
    }

    // Blockquote
    if (/^>\s?/.test(trimmed)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push({
        type: 'blockquote',
        children: parseInlineMarkdown(quoteLines.join(' ')),
      });
      continue;
    }

    // Unordered list
    if (/^(?:[-*•])\s+/.test(trimmed)) {
      const items: InlineNode[][] = [];
      while (i < lines.length && /^(?:[-*•])\s+/.test(lines[i].trim())) {
        const itemText = lines[i].trim().replace(/^(?:[-*•])\s+/, '');
        items.push(parseInlineMarkdown(itemText));
        i += 1;
      }
      blocks.push({ type: 'ul', items });
      continue;
    }

    // Ordered list
    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: InlineNode[][] = [];
      while (i < lines.length && /^\d+[.)]\s+/.test(lines[i].trim())) {
        const itemText = lines[i].trim().replace(/^\d+[.)]\s+/, '');
        items.push(parseInlineMarkdown(itemText));
        i += 1;
      }
      blocks.push({ type: 'ol', items });
      continue;
    }

    // Paragraph (merge consecutive plain lines until next block marker)
    const paraLines: string[] = [trimmed];
    i += 1;
    while (i < lines.length) {
      const next = lines[i].trim();
      if (
        !next ||
        next.startsWith('```') ||
        /^(#{1,4})\s+/.test(next) ||
        /^(?:[-*_]\s*){3,}$/.test(next) ||
        /^>\s?/.test(next) ||
        /^(?:[-*•])\s+/.test(next) ||
        /^\d+[.)]\s+/.test(next) ||
        (next.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
      ) {
        break;
      }
      paraLines.push(next);
      i += 1;
    }
    blocks.push({
      type: 'paragraph',
      children: parseInlineMarkdown(paraLines.join('\n')),
    });
  }

  return blocks;
}
