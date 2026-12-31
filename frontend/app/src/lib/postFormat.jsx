import { Fragment } from 'react';

const INLINE_PATTERN = /\[([^\]]+)\]\(([^)\s]+)\)|(https?:\/\/[^\s<>()]+)/g;

function safeHttpUrl(raw) {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}

function isExternalUrl(href) {
  if (typeof window === 'undefined') return true;
  try {
    return new URL(href).origin !== window.location.origin;
  } catch {
    return true;
  }
}

function trimTrailingPunctuation(url) {
  let clean = url;
  let trailing = '';
  while (clean.length > 0 && /[.,;:!?]$/.test(clean)) {
    trailing = clean.slice(-1) + trailing;
    clean = clean.slice(0, -1);
  }
  return { clean, trailing };
}

function renderAnchor(href, label, key) {
  const external = isExternalUrl(href);
  return (
    <a
      key={key}
      href={href}
      target={external ? '_blank' : undefined}
      rel={external ? 'noopener noreferrer' : undefined}
    >
      {label}
    </a>
  );
}

function renderInline(line, keyPrefix) {
  const nodes = [];
  let lastIndex = 0;
  let partIndex = 0;
  INLINE_PATTERN.lastIndex = 0;

  let match;
  while ((match = INLINE_PATTERN.exec(line)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(line.slice(lastIndex, match.index));
    }

    const [full, mdText, mdUrl, bareUrl] = match;
    if (mdText !== undefined && mdUrl !== undefined) {
      const href = safeHttpUrl(mdUrl);
      if (href) {
        nodes.push(renderAnchor(href, mdText, `${keyPrefix}-a-${partIndex++}`));
      } else {
        nodes.push(full);
      }
    } else if (bareUrl !== undefined) {
      const { clean, trailing } = trimTrailingPunctuation(bareUrl);
      const href = safeHttpUrl(clean);
      if (href) {
        nodes.push(renderAnchor(href, clean, `${keyPrefix}-u-${partIndex++}`));
        if (trailing) nodes.push(trailing);
      } else {
        nodes.push(full);
      }
    }

    lastIndex = INLINE_PATTERN.lastIndex;
  }

  if (lastIndex < line.length) {
    nodes.push(line.slice(lastIndex));
  }

  return nodes;
}

export function formatPostBody(body) {
  if (typeof body !== 'string') return [];
  const normalized = body.replace(/\r\n?/g, '\n').trim();
  if (!normalized) return [];

  const blocks = normalized.split(/\n[ \t]*\n+/);
  const elements = [];
  let blockKey = 0;

  for (const rawBlock of blocks) {
    const lines = rawBlock.split('\n');
    let listItems = [];
    let paraLines = [];

    const flushList = () => {
      if (listItems.length === 0) return;
      const key = `ul-${blockKey++}`;
      elements.push(
        <ul key={key}>
          {listItems.map((item, i) => (
            <li key={`${key}-li-${i}`}>{renderInline(item, `${key}-li-${i}`)}</li>
          ))}
        </ul>
      );
      listItems = [];
    };

    const flushPara = () => {
      if (paraLines.length === 0) return;
      const key = `p-${blockKey++}`;
      elements.push(
        <p key={key}>
          {paraLines.map((ln, i) => (
            <Fragment key={`${key}-ln-${i}`}>
              {i > 0 && <br />}
              {renderInline(ln, `${key}-ln-${i}`)}
            </Fragment>
          ))}
        </p>
      );
      paraLines = [];
    };

    for (const line of lines) {
      if (line.startsWith('### ')) {
        flushList();
        flushPara();
        const key = `h3-${blockKey++}`;
        elements.push(<h3 key={key}>{renderInline(line.slice(4), key)}</h3>);
      } else if (line.startsWith('## ')) {
        flushList();
        flushPara();
        const key = `h2-${blockKey++}`;
        elements.push(<h2 key={key}>{renderInline(line.slice(3), key)}</h2>);
      } else if (line.startsWith('- ')) {
        flushPara();
        listItems.push(line.slice(2));
      } else {
        flushList();
        paraLines.push(line);
      }
    }

    flushList();
    flushPara();
  }

  return elements;
}

export function formatPostDate(iso) {
  if (!iso) return '';
  // The API sends UTC times without a zone suffix; mark them as UTC.
  const date = new Date(/(Z|[+-]\d\d:?\d\d)$/.test(iso) ? iso : `${iso}Z`);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}
