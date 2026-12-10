import test from 'node:test';
import assert from 'node:assert/strict';
import { parseInlineMarkdown, parseMarkdownBlocks, sanitizeSafeUrl } from './markdown';
import { resolveTheme } from './theme';

test('markdown parser handles headings, bold, italics, lists, tables, code blocks, and hr', () => {
  const md = `
### Catatan Penting
Ini **tebal**, *miring*, dan \`kode\`.

- Item **satu**
- Item dua

1. Langkah awal
2. Langkah akhir

| Bahasa | Tipe |
| --- | --- |
| TypeScript | Statis |
| JavaScript | Dinamis |

\`\`\`ts
const x: number = 42;
\`\`\`

---
`;
  const blocks = parseMarkdownBlocks(md);
  assert.equal(blocks[0].type, 'heading');
  assert.equal(blocks[0].type === 'heading' && blocks[0].level, 3);
  assert.equal(blocks[1].type, 'paragraph');
  assert.equal(blocks[2].type, 'ul');
  assert.equal(blocks[3].type, 'ol');
  assert.equal(blocks[4].type, 'table');
  if (blocks[4].type === 'table') {
    assert.equal(blocks[4].headers.length, 2);
    assert.equal(blocks[4].rows.length, 2);
  }
  assert.equal(blocks[5].type, 'code');
  if (blocks[5].type === 'code') {
    assert.equal(blocks[5].language, 'ts');
    assert.equal(blocks[5].value, 'const x: number = 42;');
  }
  assert.equal(blocks[6].type, 'hr');
});

test('markdown URL sanitizer blocks javascript/data URIs and keeps https/http', () => {
  assert.equal(sanitizeSafeUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeSafeUrl('data:text/html,<script>alert(1)</script>'), null);
  assert.equal(sanitizeSafeUrl('https://example.com/docs'), 'https://example.com/docs');

  const inline = parseInlineMarkdown('[klik](javascript:alert(1)) dan [aman](https://example.com)');
  assert.equal(inline.some((n) => n.type === 'link' && n.href.startsWith('javascript:')), false);
  assert.equal(inline.some((n) => n.type === 'link' && n.href === 'https://example.com/'), true);
});

test('theme auto-resolver follows time of day and system preference', () => {
  assert.equal(resolveTheme('light', 23, true), 'light');
  assert.equal(resolveTheme('amoled', 12, false), 'amoled');
  assert.equal(resolveTheme('auto', 10, false), 'light');
  assert.equal(resolveTheme('auto', 10, true), 'dark');
  assert.equal(resolveTheme('auto', 20, false), 'dark');
  assert.equal(resolveTheme('auto', 2, false), 'amoled');
});
