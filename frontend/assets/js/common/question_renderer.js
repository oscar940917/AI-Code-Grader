// Shared safe HTML sanitizer + KaTeX LaTeX renderer for question descriptions (browser + Node testable)
(function (root) {
  'use strict';

  const ALLOWED_TAGS = new Set([
    'div', 'section', 'article', 'header', 'footer', 'main', 'aside',
    'p', 'br', 'hr',
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'strong', 'b', 'em', 'i', 'u', 's', 'del', 'ins', 'sub', 'sup', 'mark', 'small', 'span',
    'ul', 'ol', 'li', 'dl', 'dt', 'dd',
    'blockquote', 'pre', 'code', 'kbd', 'samp',
    'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'caption', 'colgroup', 'col',
    'figure', 'figcaption', 'img', 'a', 'details', 'summary',
  ]);

  const FORBIDDEN_TAGS = new Set([
    'script', 'style', 'iframe', 'object', 'embed', 'applet',
    'form', 'input', 'button', 'textarea', 'select', 'option',
    'meta', 'link', 'base', 'title', 'head', 'noscript', 'template',
    'svg', 'math', 'audio', 'video', 'source', 'canvas', 'portal',
  ]);

  const GLOBAL_ALLOWED_ATTRS = new Set([
    'class', 'title', 'dir', 'lang',
    'data-acg-doc', 'data-block-type', 'data-display-mode', 'data-width',
  ]);

  const TAG_ALLOWED_ATTRS = Object.freeze({
    img: new Set(['src', 'alt', 'width', 'height', 'loading', 'style']),
    a: new Set(['href', 'target', 'rel', 'style']),
    th: new Set(['colspan', 'rowspan', 'align', 'scope', 'style']),
    td: new Set(['colspan', 'rowspan', 'align', 'style']),
    col: new Set(['span', 'style']),
    ol: new Set(['start', 'type', 'style']),
    details: new Set(['open', 'style']),
    figure: new Set(['style']),
    div: new Set(['style']),
    section: new Set(['style']),
    p: new Set(['style']),
    span: new Set(['style']),
    table: new Set(['style']),
    pre: new Set(['style']),
    code: new Set(['style']),
    blockquote: new Set(['style']),
  });

  const ALLOWED_CSS_PROPS = new Set([
    'width', 'max-width', 'min-width', 'height', 'max-height',
    'text-align', 'color', 'background-color',
    'margin', 'margin-top', 'margin-bottom', 'margin-left', 'margin-right',
    'padding', 'padding-top', 'padding-bottom', 'padding-left', 'padding-right',
    'border', 'border-radius', 'font-weight', 'font-size', 'display',
  ]);

  // Match known HTML block/inline tags so C++ plain text like "#include <iostream>" or "vector<int>" is NOT mistaken for HTML
  const HTML_TAG_DETECT_RE = /<\/?(?:div|section|article|p|br|hr|h[1-6]|strong|b|em|i|u|s|del|ins|sub|sup|mark|small|span|ul|ol|li|dl|dt|dd|blockquote|pre|code|kbd|samp|table|thead|tbody|tfoot|tr|th|td|figure|figcaption|img|a|details|summary)(?:\s[^>]*)?\/?>/i;

  function looksLikeHtml(raw) {
    if (typeof raw !== 'string') return false;
    return HTML_TAG_DETECT_RE.test(raw);
  }

  function isSafeUrl(url, { allowMailto = false, allowHash = false } = {}) {
    const trimmed = String(url ?? '').trim();
    if (!trimmed) return false;
    // strip control characters & whitespace before protocol check
    const normalized = trimmed.replace(/[\u0000-\u0020]+/g, '').toLowerCase();
    if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return true;
    if (allowHash && trimmed.startsWith('#')) return true;
    if (normalized.startsWith('https://') || normalized.startsWith('http://')) return true;
    if (allowMailto && normalized.startsWith('mailto:')) return true;
    return false;
  }

  function sanitizeStyleValue(rawStyle) {
    if (typeof rawStyle !== 'string' || !rawStyle.trim()) return '';
    const cleaned = [];
    for (const decl of rawStyle.split(';')) {
      const colonIdx = decl.indexOf(':');
      if (colonIdx === -1) continue;
      const prop = decl.slice(0, colonIdx).trim().toLowerCase();
      const val = decl.slice(colonIdx + 1).trim();
      if (!ALLOWED_CSS_PROPS.has(prop) || !val) continue;
      if (/url\s*\(|expression\s*\(|javascript:|@import|behavior\s*:/i.test(val)) continue;
      cleaned.push(`${prop}: ${val}`);
    }
    return cleaned.join('; ');
  }

  function sanitizeNodeTree(containerDoc, sourceParent, targetParent) {
    for (const child of Array.from(sourceParent.childNodes)) {
      if (child.nodeType === 3) {
        // TEXT_NODE
        targetParent.appendChild(containerDoc.createTextNode(child.nodeValue || ''));
        continue;
      }
      if (child.nodeType !== 1) {
        // Skip comments and non-element nodes
        continue;
      }
      const tag = child.tagName.toLowerCase();
      if (FORBIDDEN_TAGS.has(tag)) {
        // Drop forbidden elements and all their descendants completely
        continue;
      }
      if (!ALLOWED_TAGS.has(tag)) {
        // Unwrap unknown non-dangerous wrapper tags while keeping safe child text/elements
        sanitizeNodeTree(containerDoc, child, targetParent);
        continue;
      }

      const cleanEl = containerDoc.createElement(tag);
      const tagExtraAttrs = TAG_ALLOWED_ATTRS[tag] || null;

      for (const attr of Array.from(child.attributes)) {
        const name = attr.name.toLowerCase();
        const value = attr.value;
        // Never allow inline event handlers or srcdoc/formaction
        if (name.startsWith('on') || name === 'srcdoc' || name === 'formaction') continue;
        if (!GLOBAL_ALLOWED_ATTRS.has(name) && !(tagExtraAttrs && tagExtraAttrs.has(name))) continue;

        if (name === 'src') {
          if (!isSafeUrl(value)) continue;
          cleanEl.setAttribute('src', value.trim());
        } else if (name === 'href') {
          if (!isSafeUrl(value, { allowMailto: true, allowHash: true })) continue;
          cleanEl.setAttribute('href', value.trim());
        } else if (name === 'style') {
          const safeStyle = sanitizeStyleValue(value);
          if (safeStyle) cleanEl.setAttribute('style', safeStyle);
        } else if (name === 'loading') {
          if (value === 'lazy' || value === 'eager') cleanEl.setAttribute('loading', value);
        } else {
          cleanEl.setAttribute(name, value);
        }
      }

      if (tag === 'a') {
        const href = cleanEl.getAttribute('href') || '';
        if (href && !href.startsWith('#')) {
          cleanEl.setAttribute('target', '_blank');
          cleanEl.setAttribute('rel', 'noopener noreferrer');
        }
      }
      if (tag === 'img' && !cleanEl.getAttribute('loading')) {
        cleanEl.setAttribute('loading', 'lazy');
      }

      sanitizeNodeTree(containerDoc, child, cleanEl);
      targetParent.appendChild(cleanEl);
    }
  }

  // Fallback regex sanitizer strictly for non-DOM environments (Node unit tests)
  function sanitizeHtmlFallback(rawHtml) {
    let s = String(rawHtml ?? '');
    s = s.replace(/<\s*(script|style|iframe|object|embed|applet|form|svg|math|noscript|template)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '');
    s = s.replace(/<\s*(script|style|iframe|object|embed|applet|meta|link|base|input|button|textarea|select)\b[^>]*\/?>/gi, '');
    s = s.replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
    s = s.replace(/\s(href|src)\s*=\s*(?:"\s*(?:javascript|vbscript|data):[^"]*"|'\s*(?:javascript|vbscript|data):[^']*')/gi, '');
    return s;
  }

  function sanitizeHtml(rawHtml) {
    const str = String(rawHtml ?? '');
    if (!str) return '';
    if (typeof DOMParser === 'undefined' || typeof document === 'undefined') {
      return sanitizeHtmlFallback(str);
    }
    try {
      const parser = new DOMParser();
      const parsed = parser.parseFromString(str, 'text/html');
      const outDoc = document.implementation.createHTMLDocument('');
      const wrapper = outDoc.createElement('div');
      sanitizeNodeTree(outDoc, parsed.body, wrapper);
      return wrapper.innerHTML;
    } catch {
      return sanitizeHtmlFallback(str);
    }
  }

  const DEFAULT_IGNORED_TAGS = ['script', 'noscript', 'style', 'textarea', 'pre', 'code', 'option'];

  const KATEX_DELIMITERS = Object.freeze([
    { left: '$$', right: '$$', display: true },
    { left: '\\[', right: '\\]', display: true },
    { left: '$', right: '$', display: false },
    { left: '\\(', right: '\\)', display: false },
  ]);

  const pendingMathContainers = new Set();
  let mathLoadHookAttached = false;

  function flushPendingMath() {
    if (typeof window === 'undefined' || typeof window.renderMathInElement !== 'function') return;
    for (const el of pendingMathContainers) {
      if (el.isConnected) {
        renderMath(el);
      }
    }
    pendingMathContainers.clear();
  }

  function renderMath(container) {
    if (!container || typeof window === 'undefined') return false;
    if (typeof window.renderMathInElement === 'function') {
      try {
        const selfTag = String(container.tagName || '').toLowerCase();
        // Never let ignoredTags skip the target container itself
        const ignoredTags = DEFAULT_IGNORED_TAGS.filter((t) => t !== selfTag);
        window.renderMathInElement(container, {
          delimiters: KATEX_DELIMITERS,
          throwOnError: false,
          strict: false,
          ignoredTags,
        });
        return true;
      } catch (err) {
        console.warn('[ACGQuestionRenderer] KaTeX auto-render warning:', err?.message || err);
        return false;
      }
    }
    // Queue retry if KaTeX auto-render script hasn't finished loading yet
    pendingMathContainers.add(container);
    if (!mathLoadHookAttached) {
      mathLoadHookAttached = true;
      document.addEventListener('DOMContentLoaded', flushPendingMath);
      window.addEventListener('load', flushPendingMath);
    }
    return false;
  }

  function render(container, rawContent, { emptyText = '' } = {}) {
    if (!container) return;
    container.replaceChildren();
    container.classList.add('acg-q-rendered');

    const text = String(rawContent ?? '');
    if (!text.trim()) {
      if (emptyText) {
        const empty = document.createElement('p');
        empty.className = 'acg-q-empty';
        empty.textContent = emptyText;
        container.append(empty);
      }
      return;
    }

    if (looksLikeHtml(text)) {
      container.innerHTML = sanitizeHtml(text);
    } else {
      const plain = document.createElement('div');
      plain.className = 'acg-q-plaintext';
      plain.textContent = text;
      container.append(plain);
    }

    renderMath(container);
  }

  function toPlainText(rawContent) {
    const str = String(rawContent ?? '');
    if (!str) return '';
    if (!looksLikeHtml(str)) return str;
    if (typeof DOMParser !== 'undefined') {
      try {
        const parsed = new DOMParser().parseFromString(sanitizeHtml(str), 'text/html');
        return (parsed.body.textContent || '').replace(/\s+/g, ' ').trim();
      } catch {}
    }
    return str.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  }

  const api = {
    looksLikeHtml,
    isSafeUrl,
    sanitizeHtml,
    renderMath,
    render,
    toPlainText,
  };

  root.QuestionRenderer = api;
  root.ACGQuestionRenderer = api;
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
