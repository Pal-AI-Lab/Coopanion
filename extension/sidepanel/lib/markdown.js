/*
 * Small, dependency-free Markdown renderer for model replies.
 * Everything is HTML-escaped before any tag is added, and only http(s)
 * links are turned into anchors. This is intentionally not a full parser.
 */

function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeAttr(value) {
  return escapeHtml(value).replace(/`/g, '&#96;');
}

function safeUrl(raw) {
  const url = String(raw || '').trim().replace(/^<|>$/g, '');
  if (!/^https?:\/\//i.test(url)) return '';
  return url;
}

const INLINE_CODE_MARK = '\u0000IC';

function renderInline(raw) {
  let text = String(raw == null ? '' : raw);

  // Protect inline code first so its content is never formatted.
  const codes = [];
  text = text.replace(/`([^`\n]+)`/g, (match, code) => {
    const index = codes.length;
    codes.push('<code>' + escapeHtml(code) + '</code>');
    return INLINE_CODE_MARK + index + '\u0000';
  });

  text = escapeHtml(text);

  // Links [label](https://…)
  text = text.replace(/\[([^\]\n]{1,200})\]\((https?:\/\/[^\s)]+)\)/gi, (match, label, url) => {
    const clean = safeUrl(url);
    if (!clean) return match;
    return '<a href="' + escapeAttr(clean) + '" target="_blank" rel="noopener noreferrer">' + label + '</a>';
  });

  // Bare URLs (not already inside an anchor).
  text = text.replace(/(^|[\s(])(https?:\/\/[^\s<)]+[^\s<).,;:!?])/gi, (match, before, url) => {
    const clean = safeUrl(url);
    if (!clean) return match;
    return before + '<a href="' + escapeAttr(clean) + '" target="_blank" rel="noopener noreferrer">' + clean + '</a>';
  });

  text = text
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/__([^_\n]+)__/g, '<strong>$1</strong>')
    .replace(/~~([^~\n]+)~~/g, '<del>$1</del>')
    .replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?]|$)/g, '$1<em>$2</em>')
    .replace(/(^|[\s(])_([^_\n]+)_(?=[\s).,!?]|$)/g, '$1<em>$2</em>');

  text = text.replace(new RegExp(INLINE_CODE_MARK + '(\\d+)\\u0000', 'g'), (match, index) => {
    return codes[Number(index)] || '';
  });

  return text;
}

function splitTableRow(line) {
  let row = String(line || '').trim();
  if (row.startsWith('|')) row = row.slice(1);
  if (row.endsWith('|')) row = row.slice(0, -1);
  const cells = [];
  let current = '';
  let escaped = false;
  for (let i = 0; i < row.length; i++) {
    const ch = row[i];
    if (escaped) {
      current += ch;
      escaped = false;
      continue;
    }
    if (ch === '\\') {
      escaped = true;
      continue;
    }
    if (ch === '|') {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells;
}

function isTableSeparator(line) {
  const trimmed = String(line || '').trim();
  if (!trimmed || trimmed.indexOf('|') < 0) return false;
  return /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?$/.test(trimmed);
}

function renderCodeBlock(language, code) {
  const lang = String(language || '').trim().slice(0, 24);
  const shown = lang || 'code';
  return '<pre>'
    + '<div class="code-head"><span>' + escapeHtml(shown) + '</span>'
    + '<button type="button" class="code-copy" data-copy-code>复制</button></div>'
    + '<code' + (lang ? ' class="language-' + escapeAttr(lang.replace(/[^\w+-]/g, '')) + '"' : '') + '>'
    + escapeHtml(String(code || '').replace(/\n$/, ''))
    + '</code></pre>';
}

function isBlockStart(line) {
  const trimmed = line.trim();
  return /^```/.test(trimmed)
    || /^#{1,6}\s+/.test(trimmed)
    || /^>\s?/.test(trimmed)
    || /^([-*+]|\d+\.)\s+/.test(trimmed)
    || /^---+$/.test(trimmed)
    || isTableSeparator(trimmed);
}

function renderList(lines, ordered) {
  const items = [];
  const itemPattern = ordered ? /^\s*\d+\.\s+(.*)$/ : /^\s*[-*+]\s+(.*)$/;
  for (const line of lines) {
    const match = line.match(itemPattern);
    if (!match) continue;
    let content = match[1];
    let prefix = '';
    const task = content.match(/^\[([ xX])\]\s+(.*)$/);
    if (task) {
      prefix = '<span class="task-mark" aria-hidden="true">' + (task[1].toLowerCase() === 'x' ? '☑' : '☐') + '</span> ';
      content = task[2];
    }
    items.push('<li>' + prefix + renderInline(content) + '</li>');
  }
  const tag = ordered ? 'ol' : 'ul';
  return '<' + tag + '>' + items.join('') + '</' + tag + '>';
}

function renderTable(headerLine, rows) {
  const header = splitTableRow(headerLine);
  let html = '<table><thead><tr>';
  for (const cell of header) html += '<th>' + renderInline(cell) + '</th>';
  html += '</tr></thead><tbody>';
  for (const row of rows) {
    const cells = splitTableRow(row);
    html += '<tr>';
    for (let i = 0; i < header.length; i++) {
      html += '<td>' + renderInline(cells[i] == null ? '' : cells[i]) + '</td>';
    }
    html += '</tr>';
  }
  return html + '</tbody></table>';
}

export function renderMarkdown(raw) {
  const source = String(raw == null ? '' : raw).replace(/\r\n?/g, '\n');
  if (!source.trim()) return '';

  const lines = source.split('\n');
  const html = [];
  let paragraph = [];

  const flushParagraph = () => {
    if (!paragraph.length) return;
    html.push('<p>' + paragraph.map((line) => renderInline(line)).join('<br>') + '</p>');
    paragraph = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      flushParagraph();
      continue;
    }

    const fence = trimmed.match(/^```\s*([^\s`]*)\s*$/);
    if (fence) {
      flushParagraph();
      const language = fence[1] || '';
      const body = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i].trim())) {
        body.push(lines[i]);
        i++;
      }
      html.push(renderCodeBlock(language, body.join('\n')));
      continue;
    }

    const heading = trimmed.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      flushParagraph();
      const level = heading[1].length;
      html.push('<h' + level + '>' + renderInline(heading[2]) + '</h' + level + '>');
      continue;
    }

    if (/^---+$/.test(trimmed)) {
      flushParagraph();
      html.push('<hr>');
      continue;
    }

    if (/^>\s?/.test(trimmed)) {
      flushParagraph();
      const quote = [];
      while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
        quote.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      i--;
      html.push('<blockquote>' + quote.map((q) => renderInline(q)).join('<br>') + '</blockquote>');
      continue;
    }

    if (isTableSeparator(lines[i + 1]) && trimmed.indexOf('|') >= 0) {
      flushParagraph();
      const headerLine = trimmed;
      const rows = [];
      i += 2;
      while (i < lines.length && lines[i].trim() && lines[i].indexOf('|') >= 0) {
        rows.push(lines[i].trim());
        i++;
      }
      i--;
      html.push(renderTable(headerLine, rows));
      continue;
    }

    const ordered = /^\s*\d+\.\s+/.test(line);
    const unordered = /^\s*[-*+]\s+/.test(line);
    if (ordered || unordered) {
      flushParagraph();
      const listLines = [];
      while (i < lines.length) {
        const current = lines[i];
        const matches = ordered ? /^\s*\d+\.\s+/.test(current) : /^\s*[-*+]\s+/.test(current);
        if (!matches) break;
        listLines.push(current);
        i++;
      }
      i--;
      html.push(renderList(listLines, ordered));
      continue;
    }

    if (isBlockStart(line) && paragraph.length) {
      flushParagraph();
    }
    paragraph.push(line);
  }

  flushParagraph();
  return html.join('');
}

export function codeTextFromButton(button) {
  const pre = button && button.closest ? button.closest('pre') : null;
  const code = pre ? pre.querySelector('code') : null;
  return code ? code.textContent || '' : '';
}
