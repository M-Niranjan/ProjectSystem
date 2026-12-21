/**
 * Browser-native HTML & Rich-Text Sanitizer (XSS Defense-in-Depth)
 * Uses an inert DOMParser document so scripts/event handlers never execute while stripping unsafe elements and attributes.
 */

const ALLOWED_TAGS = new Set([
  'a',
  'b',
  'blockquote',
  'br',
  'code',
  'del',
  'div',
  'em',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'hr',
  'i',
  'img',
  'input',
  'li',
  'ol',
  'p',
  'pre',
  's',
  'span',
  'strong',
  'sub',
  'sup',
  'table',
  'tbody',
  'td',
  'tfoot',
  'th',
  'thead',
  'tr',
  'u',
  'ul',
]);

const STRIP_WITH_CONTENT_TAGS = new Set([
  'base',
  'embed',
  'form',
  'iframe',
  'link',
  'math',
  'meta',
  'noscript',
  'object',
  'script',
  'style',
  'svg',
  'template',
  'textarea',
]);

const ALLOWED_GLOBAL_ATTRS = new Set(['class', 'title', 'aria-label', 'data-placeholder']);

const SAFE_DATA_IMAGE_REGEX = /^data:image\/(?:png|jpeg|jpg|gif|webp);base64,[a-zA-Z0-9+/=\s]+$/i;

export function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isSafeUrl(url: string, allowDataImage: boolean): boolean {
  const cleaned = Array.from(url)
    .filter((ch) => ch.charCodeAt(0) > 0x20)
    .join('')
    .trim();
  if (!cleaned) return false;
  if (cleaned.startsWith('#') || cleaned.startsWith('/')) return true;
  if (allowDataImage && SAFE_DATA_IMAGE_REGEX.test(cleaned)) return true;

  try {
    const parsed = new URL(cleaned, 'https://localhost');
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:';
  } catch {
    return false;
  }
}

function sanitizeNodeTree(parent: Element | DocumentFragment) {
  const children = Array.from(parent.childNodes);

  for (const node of children) {
    if (node.nodeType === Node.COMMENT_NODE) {
      node.parentNode?.removeChild(node);
      continue;
    }

    if (node.nodeType !== Node.ELEMENT_NODE) {
      continue;
    }

    const el = node as Element;
    const tag = el.tagName.toLowerCase();

    if (STRIP_WITH_CONTENT_TAGS.has(tag)) {
      el.parentNode?.removeChild(el);
      continue;
    }

    if (!ALLOWED_TAGS.has(tag)) {
      // Unwrap unknown non-dangerous formatting tags into plain children
      sanitizeNodeTree(el);
      const frag = document.createDocumentFragment();
      while (el.firstChild) {
        frag.appendChild(el.firstChild);
      }
      el.parentNode?.replaceChild(frag, el);
      continue;
    }

    // Special case: <input> allowed strictly for task checklists
    if (tag === 'input' && el.getAttribute('type')?.toLowerCase() !== 'checkbox') {
      el.parentNode?.removeChild(el);
      continue;
    }

    // Filter attributes
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      const val = attr.value;

      if (name.startsWith('on') || name === 'style' || name === 'srcdoc' || name === 'formaction') {
        el.removeAttribute(attr.name);
        continue;
      }

      if (tag === 'a' && name === 'href') {
        if (!isSafeUrl(val, false)) {
          el.removeAttribute(attr.name);
        } else {
          el.setAttribute('rel', 'noopener noreferrer');
          el.setAttribute('target', '_blank');
        }
        continue;
      }

      if (tag === 'img' && (name === 'src' || name === 'alt' || name === 'width' || name === 'height')) {
        if (name === 'src' && !isSafeUrl(val, true)) {
          el.removeAttribute(attr.name);
        }
        continue;
      }

      if (tag === 'input' && (name === 'type' || name === 'checked' || name === 'disabled')) {
        continue;
      }

      if ((tag === 'td' || tag === 'th') && (name === 'colspan' || name === 'rowspan')) {
        continue;
      }

      if (tag === 'a' && (name === 'rel' || name === 'target')) {
        continue;
      }

      if (!ALLOWED_GLOBAL_ATTRS.has(name)) {
        el.removeAttribute(attr.name);
      }
    }

    sanitizeNodeTree(el);
  }
}

export function sanitizeHtml(dirtyHtml?: string): string {
  const input = String(dirtyHtml || '');
  if (!input.trim()) return '';

  if (typeof window !== 'undefined' && typeof DOMParser !== 'undefined') {
    const parser = new DOMParser();
    const doc = parser.parseFromString(input, 'text/html');
    sanitizeNodeTree(doc.body);
    return doc.body.innerHTML;
  }

  // Fallback regex strip outside browser DOM
  return input
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '')
    .replace(/<(iframe|object|embed|svg|math|form|base|meta|link)\b[^>]*>.*?<\/\1>/gi, '')
    .replace(/\son\w+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, '');
}
