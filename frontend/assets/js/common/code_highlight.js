// Shared read-only C/C++ syntax highlighter aligned with Monaco vs-dark / vs palette
// Uses a strict single-pass tokenizer so comments/strings never get mangled by later rules.
(function (root) {
    'use strict';

    const CPP_CONTROL_KEYWORDS = new Set([
        'if', 'else', 'switch', 'case', 'default', 'for', 'while', 'do',
        'break', 'continue', 'return', 'goto', 'try', 'catch', 'throw',
        'co_await', 'co_return', 'co_yield',
    ]);

    const CPP_KEYWORDS = new Set([
        'alignas', 'alignof', 'and', 'and_eq', 'asm', 'auto', 'bitand', 'bitor',
        'class', 'compl', 'concept', 'const', 'consteval', 'constexpr', 'constinit',
        'const_cast', 'decltype', 'delete', 'dynamic_cast', 'enum', 'explicit',
        'export', 'extern', 'false', 'friend', 'inline', 'mutable', 'namespace',
        'new', 'noexcept', 'not', 'not_eq', 'nullptr', 'operator', 'or', 'or_eq',
        'private', 'protected', 'public', 'register', 'reinterpret_cast', 'requires',
        'sizeof', 'static', 'static_assert', 'static_cast', 'struct', 'template',
        'this', 'thread_local', 'true', 'typedef', 'typeid', 'typename', 'union',
        'using', 'virtual', 'volatile', 'xor', 'xor_eq', 'NULL',
    ]);

    const CPP_TYPES = new Set([
        'bool', 'char', 'char8_t', 'char16_t', 'char32_t', 'double', 'float',
        'int', 'long', 'short', 'signed', 'unsigned', 'void', 'wchar_t',
        'size_t', 'ssize_t', 'ptrdiff_t', 'int8_t', 'int16_t', 'int32_t', 'int64_t',
        'uint8_t', 'uint16_t', 'uint32_t', 'uint64_t', 'string', 'wstring',
        'vector', 'map', 'unordered_map', 'set', 'unordered_set', 'multiset',
        'multimap', 'pair', 'tuple', 'queue', 'priority_queue', 'stack', 'deque',
        'list', 'array', 'bitset', 'istream', 'ostream', 'ifstream', 'ofstream',
        'stringstream', 'std', 'cout', 'cin', 'cerr', 'clog', 'endl',
    ]);

    // Single-pass C/C++ regex ordered strictly by precedence:
    // 1. Block comment (closed or unclosed to EOF, unaffected by /m flag)
    // 2. Line comment  3. String literal  4. Char literal
    // 5. Preprocessor directive (with optional <header>)  6. Number  7. Identifier
    const TOKEN_REGEX =
        /(\/\*[\s\S]*?\*\/|\/\*[\s\S]*)|(\/\/[^\n]*)|("(?:\\[\s\S]|[^"\\\n])*")|('(?:\\[\s\S]|[^'\\\n])*')|(^[ \t]*#[ \t]*[a-zA-Z_]\w*)([ \t]*<[^>\n]+>)?|(\b(?:0[xX][0-9a-fA-F']+|[0-9]+(?:\.[0-9]*)?(?:[eE][+-]?[0-9]+)?|\.[0-9]+(?:[eE][+-]?[0-9]+)?)[uUlLfF]*\b)|(\b[a-zA-Z_]\w*\b)/gm;

    function escapeHtml(str) {
        return String(str ?? '').replace(/[&<>"']/g, ch => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;',
        }[ch]));
    }

    function tokenizeCpp(source) {
        const normalized = String(source ?? '').replace(/\r\n?/g, '\n');
        const tokens = [];
        TOKEN_REGEX.lastIndex = 0;
        let lastIndex = 0;
        let match;

        while ((match = TOKEN_REGEX.exec(normalized)) !== null) {
            if (match.index > lastIndex) {
                tokens.push({ type: 'plain', text: normalized.slice(lastIndex, match.index) });
            }

            if (match[1] !== undefined) {
                tokens.push({ type: 'comment', text: match[1] });
            } else if (match[2] !== undefined) {
                tokens.push({ type: 'comment', text: match[2] });
            } else if (match[3] !== undefined) {
                tokens.push({ type: 'string', text: match[3] });
            } else if (match[4] !== undefined) {
                tokens.push({ type: 'string', text: match[4] });
            } else if (match[5] !== undefined) {
                tokens.push({ type: 'preproc', text: match[5] });
                if (match[6] !== undefined) {
                    const headerMatch = match[6].match(/^([ \t]*)(<[^>\n]+>)$/);
                    if (headerMatch) {
                        if (headerMatch[1]) tokens.push({ type: 'plain', text: headerMatch[1] });
                        tokens.push({ type: 'string', text: headerMatch[2] });
                    } else {
                        tokens.push({ type: 'string', text: match[6] });
                    }
                }
            } else if (match[7] !== undefined) {
                tokens.push({ type: 'number', text: match[7] });
            } else if (match[8] !== undefined) {
                const word = match[8];
                let type = 'plain';
                if (CPP_CONTROL_KEYWORDS.has(word)) {
                    type = 'control';
                } else if (CPP_KEYWORDS.has(word)) {
                    type = 'keyword';
                } else if (CPP_TYPES.has(word)) {
                    type = 'type';
                } else {
                    // Look ahead for function call '(' without consuming characters
                    const after = normalized.slice(TOKEN_REGEX.lastIndex);
                    if (/^[ \t]*\(/.test(after)) {
                        type = 'function';
                    }
                }
                tokens.push({ type, text: word });
            }

            lastIndex = TOKEN_REGEX.lastIndex;
        }

        if (lastIndex < normalized.length) {
            tokens.push({ type: 'plain', text: normalized.slice(lastIndex) });
        }

        return tokens;
    }

    // Split token stream into per-line HTML fragments so multi-line comments/strings stay valid on every line
    function highlightLines(source) {
        const tokens = tokenizeCpp(source);
        const lines = [''];

        for (const tok of tokens) {
            const parts = tok.text.split('\n');
            for (let i = 0; i < parts.length; i++) {
                if (i > 0) lines.push('');
                const chunk = parts[i];
                if (!chunk) continue;
                const safe = escapeHtml(chunk);
                lines[lines.length - 1] += tok.type === 'plain'
                    ? safe
                    : `<span class="acg-tok-${tok.type}">${safe}</span>`;
            }
        }

        return lines;
    }

    function highlightHtml(source) {
        return highlightLines(source).join('\n');
    }

    function sanitizeLineNumbers(rawLines) {
        const src = Array.isArray(rawLines)
            ? rawLines
            : (rawLines !== undefined && rawLines !== null && rawLines !== '' ? [rawLines] : []);
        const uniq = new Set();
        for (const item of src) {
            if (typeof item === 'boolean' || item === null || item === undefined) continue;
            const n = Number(item);
            if (Number.isInteger(n) && n >= 1) {
                uniq.add(n);
            }
        }
        return [...uniq].sort((a, b) => a - b);
    }

    // Frontend fallback parser for compiler stderr diagnostics (e.g. main.cpp:12:5: error:)
    function extractCompileErrorLines(stderr) {
        const text = String(stderr ?? '');
        if (!text.trim()) return [];
        const found = [];
        const errorRegex = /(?:^|[\s"'`(\[])(?:[\w./\\-]+\.(?:cpp|cc|cxx|c|h|hpp)):(\d+)(?::\d+)?\s*:\s*(?:fatal\s+)?error\b/gim;
        let m;
        while ((m = errorRegex.exec(text)) !== null) {
            found.push(Number(m[1]));
        }
        if (!found.length) {
            const fallbackRegex = /\bmain\.(?:cpp|cc|c):(\d+)\b/gi;
            while ((m = fallbackRegex.exec(text)) !== null) {
                found.push(Number(m[1]));
            }
        }
        return sanitizeLineNumbers(found);
    }

    function formatLineBadge(lines) {
        const clean = sanitizeLineNumbers(lines);
        if (!clean.length) return '';
        if (clean.length <= 3) return `第 ${clean.join('、')} 行`;
        return `第 ${clean.slice(0, 3).join('、')} 等 ${clean.length} 行`;
    }

    function clearViewerHighlights(viewer) {
        if (!viewer || typeof viewer.querySelectorAll !== 'function') return;
        viewer.querySelectorAll('.acg-code-line.is-error-line').forEach(el => {
            el.classList.remove('is-error-line');
        });
    }

    function highlightViewerLines(viewer, lines, options = {}) {
        const { scroll = true } = options;
        if (!viewer || typeof viewer.querySelectorAll !== 'function') return [];
        clearViewerHighlights(viewer);

        const clean = sanitizeLineNumbers(lines);
        if (!clean.length) return [];

        const matched = [];
        let firstEl = null;
        for (const lineNum of clean) {
            const row = viewer.querySelector(`.acg-code-line[data-line="${lineNum}"]`);
            if (row) {
                row.classList.add('is-error-line');
                matched.push(lineNum);
                if (!firstEl) firstEl = row;
            }
        }

        if (scroll && firstEl) {
            const scrollBox = viewer.querySelector('.acg-code-scroll');
            if (scrollBox && typeof scrollBox.scrollTo === 'function') {
                const targetTop = Math.max(
                    0,
                    firstEl.offsetTop - Math.max(0, (scrollBox.clientHeight - firstEl.offsetHeight) / 2)
                );
                scrollBox.scrollTo({ top: targetTop, behavior: 'smooth' });
            } else if (typeof firstEl.scrollIntoView === 'function') {
                firstEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }
        }

        return matched;
    }

    async function copyToClipboard(text) {
        if (navigator?.clipboard?.writeText) {
            await navigator.clipboard.writeText(text);
            return;
        }
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.append(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
    }

    // Create a complete Monaco-styled read-only code viewer DOM element
    function createViewer(code, options = {}) {
        const {
            language = 'C/C++',
            emptyText = '（無程式碼內容）',
            maxHeight = '360px',
            showHeader = true,
            className = '',
        } = options;

        const raw = typeof code === 'string' ? code : '';
        const wrap = document.createElement('div');
        wrap.className = 'acg-code-viewer' + (className ? ` ${className}` : '');

        // Instance methods for interactive error-line highlighting
        wrap.highlightLines = (targetLines, opts) => highlightViewerLines(wrap, targetLines, opts);
        wrap.clearHighlights = () => clearViewerHighlights(wrap);

        if (!raw.trim()) {
            const empty = document.createElement('div');
            empty.className = 'acg-code-empty';
            empty.textContent = emptyText;
            wrap.append(empty);
            return wrap;
        }

        const lines = highlightLines(raw);

        if (showHeader) {
            const header = document.createElement('div');
            header.className = 'acg-code-header';

            const meta = document.createElement('span');
            meta.className = 'acg-code-lang';
            meta.textContent = `${language || 'C/C++'} · ${lines.length} 行`;

            const copyBtn = document.createElement('button');
            copyBtn.type = 'button';
            copyBtn.className = 'acg-code-copy';
            copyBtn.textContent = '複製程式碼';
            copyBtn.onclick = async () => {
                try {
                    await copyToClipboard(raw);
                    copyBtn.textContent = '已複製';
                    copyBtn.classList.add('is-copied');
                    setTimeout(() => {
                        copyBtn.textContent = '複製程式碼';
                        copyBtn.classList.remove('is-copied');
                    }, 1500);
                } catch {
                    copyBtn.textContent = '複製失敗';
                    setTimeout(() => { copyBtn.textContent = '複製程式碼'; }, 1500);
                }
            };

            header.append(meta, copyBtn);
            wrap.append(header);
        }

        const body = document.createElement('div');
        body.className = 'acg-code-scroll';
        if (maxHeight) body.style.maxHeight = maxHeight;

        const table = document.createElement('div');
        table.className = 'acg-code-lines';

        const frag = document.createDocumentFragment();
        for (let i = 0; i < lines.length; i++) {
            const row = document.createElement('div');
            row.className = 'acg-code-line';
            row.dataset.line = String(i + 1);

            const ln = document.createElement('span');
            ln.className = 'acg-code-ln';
            ln.textContent = String(i + 1);
            ln.setAttribute('aria-hidden', 'true');

            const content = document.createElement('span');
            content.className = 'acg-code-text';
            // Every piece inside lines[i] is already HTML-escaped by highlightLines
            content.innerHTML = lines[i] || ' ';

            row.append(ln, content);
            frag.append(row);
        }

        table.append(frag);
        body.append(table);
        wrap.append(body);
        return wrap;
    }

    function renderInto(container, code, options = {}) {
        if (!container) return null;
        container.replaceChildren();
        const viewer = createViewer(code, options);
        container.append(viewer);
        return viewer;
    }

    // Bind clickable rule rows & error boxes to a viewer instance with toggle & auto-highlight-first support
    function createLineBinder(viewer, options = {}) {
        const { onBeforeHighlight } = options;
        let activeEl = null;
        let firstEntry = null;

        function deactivate() {
            if (activeEl) {
                activeEl.classList.remove('is-line-selected');
                activeEl.setAttribute('aria-pressed', 'false');
                activeEl = null;
            }
            if (viewer && typeof viewer.clearHighlights === 'function') {
                viewer.clearHighlights();
            }
        }

        function activate(el, lines, { scroll = true, triggerBefore = true } = {}) {
            if (activeEl && activeEl !== el) {
                activeEl.classList.remove('is-line-selected');
                activeEl.setAttribute('aria-pressed', 'false');
            }
            activeEl = el;
            el.classList.add('is-line-selected');
            el.setAttribute('aria-pressed', 'true');
            if (triggerBefore && typeof onBeforeHighlight === 'function') {
                onBeforeHighlight();
            }
            if (viewer && typeof viewer.highlightLines === 'function') {
                viewer.highlightLines(lines, { scroll });
            }
        }

        function bind(el, rawLines, { badgeTarget = null } = {}) {
            const lines = sanitizeLineNumbers(rawLines);
            if (!el || !lines.length) return false;

            el.classList.add('acg-line-clickable');
            el.tabIndex = 0;
            el.setAttribute('aria-pressed', 'false');
            const badgeText = formatLineBadge(lines);
            el.title = `點擊定位程式碼${badgeText}（再次點擊取消高亮）`;

            if (badgeTarget) {
                const badge = document.createElement('span');
                badge.className = 'acg-line-badge';
                badge.textContent = badgeText;
                badgeTarget.append(badge);
            }

            const toggle = () => {
                if (activeEl === el) {
                    deactivate();
                } else {
                    activate(el, lines, { scroll: true, triggerBefore: true });
                }
            };

            el.addEventListener('click', toggle);
            el.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    toggle();
                }
            });

            if (!firstEntry) {
                firstEntry = { el, lines };
            }
            return true;
        }

        function selectFirst({ scroll = false, triggerBefore = false } = {}) {
            if (!firstEntry || activeEl) return false;
            activate(firstEntry.el, firstEntry.lines, { scroll, triggerBefore });
            return true;
        }

        return {
            bind,
            selectFirst,
            clear: deactivate,
            hasItems: () => Boolean(firstEntry),
        };
    }

    const api = {
        tokenizeCpp,
        highlightLines,
        highlightHtml,
        sanitizeLineNumbers,
        extractCompileErrorLines,
        formatLineBadge,
        highlightErrorLines: highlightViewerLines,
        clearHighlights: clearViewerHighlights,
        createLineBinder,
        createViewer,
        renderInto,
    };

    root.ACGCode = api;
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
    }
})(typeof window !== 'undefined' ? window : globalThis);
