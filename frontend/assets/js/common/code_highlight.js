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
        viewer.querySelectorAll('.acg-code-line.is-error-line, .acg-code-line.is-positive-line').forEach(el => {
            el.classList.remove('is-error-line', 'is-positive-line');
        });
    }

    function highlightViewerLines(viewer, lines, options = {}) {
        const { scroll = true, mode = 'error' } = options;
        if (!viewer || typeof viewer.querySelectorAll !== 'function') return [];
        clearViewerHighlights(viewer);

        const clean = sanitizeLineNumbers(lines);
        if (!clean.length) return [];

        const lineClass = mode === 'positive' ? 'is-positive-line' : 'is-error-line';
        const matched = [];
        let firstEl = null;
        for (const lineNum of clean) {
            const row = viewer.querySelector(`.acg-code-line[data-line="${lineNum}"]`);
            if (row) {
                row.classList.add(lineClass);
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

    // Resolve rule line highlight with strict priority:
    // 1. error_lines (error mode) -> 2. compile error fallback on deducted rule (error mode) -> 3. highlight_lines / matched_lines (positive mode)
    function resolveRuleHighlight(ruleItem, fallbackCompileLines = []) {
        if (!ruleItem || typeof ruleItem !== 'object') {
            return { lines: [], mode: 'error' };
        }
        const errLines = sanitizeLineNumbers(ruleItem.error_lines);
        if (errLines.length) {
            return { lines: errLines, mode: 'error' };
        }
        const earned = Number(ruleItem.earned_score);
        const max = Number(ruleItem.max_score);
        const hasDeduction = Number.isFinite(earned) && Number.isFinite(max) && max > 0 && earned < max;
        const fallbackErr = hasDeduction ? sanitizeLineNumbers(fallbackCompileLines) : [];
        if (fallbackErr.length) {
            return { lines: fallbackErr, mode: 'error' };
        }
        const posLines = sanitizeLineNumbers(ruleItem.highlight_lines ?? ruleItem.matched_lines);
        if (posLines.length) {
            return { lines: posLines, mode: 'positive' };
        }
        return { lines: [], mode: 'error' };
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

    // Bind clickable rule rows & error boxes to a viewer instance with error/positive dual-mode highlight
    function createLineBinder(viewer, options = {}) {
        const { onBeforeHighlight, onSelectionChange } = options;
        let activeEntry = null;
        let firstErrorEntry = null;
        let firstAnyEntry = null;
        const entriesByKey = new Map();

        function clearActiveClasses(entry) {
            if (!entry) return;
            entry.el.classList.remove('is-line-selected', 'is-line-selected-positive');
            entry.el.setAttribute('aria-pressed', 'false');
        }

        function deactivate() {
            clearActiveClasses(activeEntry);
            activeEntry = null;
            if (viewer && typeof viewer.clearHighlights === 'function') {
                viewer.clearHighlights();
            }
            if (typeof onSelectionChange === 'function') {
                onSelectionChange(null);
            }
        }

        function activate(entry, { scroll = true, triggerBefore = true } = {}) {
            if (!entry) return;
            if (activeEntry && activeEntry !== entry) {
                clearActiveClasses(activeEntry);
            }
            activeEntry = entry;
            entry.el.classList.add(entry.mode === 'positive' ? 'is-line-selected-positive' : 'is-line-selected');
            entry.el.setAttribute('aria-pressed', 'true');
            if (triggerBefore && typeof onBeforeHighlight === 'function') {
                onBeforeHighlight();
            }
            if (viewer && typeof viewer.highlightLines === 'function') {
                viewer.highlightLines(entry.lines, { scroll, mode: entry.mode });
            }
            if (typeof onSelectionChange === 'function') {
                onSelectionChange(entry.key ?? null);
            }
        }

        function bind(el, rawLines, { mode = 'error', badgeTarget = null, key = null } = {}) {
            const lines = sanitizeLineNumbers(rawLines);
            if (!el || !lines.length) return false;

            const normalizedMode = mode === 'positive' ? 'positive' : 'error';
            el.classList.add('acg-line-clickable');
            if (normalizedMode === 'positive') {
                el.classList.add('is-positive-rule');
            }
            el.tabIndex = 0;
            el.setAttribute('aria-pressed', 'false');

            const badgeText = formatLineBadge(lines);
            el.title = normalizedMode === 'positive'
                ? `點擊定位對應程式碼${badgeText}（再次點擊取消高亮）`
                : `點擊定位問題程式碼${badgeText}（再次點擊取消高亮）`;

            if (badgeTarget) {
                const badge = document.createElement('span');
                badge.className = 'acg-line-badge' + (normalizedMode === 'positive' ? ' is-positive' : '');
                badge.textContent = badgeText;
                badgeTarget.append(badge);
            }

            const entry = { el, lines, mode: normalizedMode, key };
            if (key !== null && key !== undefined) {
                entriesByKey.set(key, entry);
            }

            const toggle = () => {
                if (activeEntry === entry) {
                    deactivate();
                } else {
                    activate(entry, { scroll: true, triggerBefore: true });
                }
            };

            el.addEventListener('click', toggle);
            el.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    toggle();
                }
            });

            if (!firstAnyEntry) firstAnyEntry = entry;
            if (normalizedMode === 'error' && !firstErrorEntry) firstErrorEntry = entry;
            return true;
        }

        function selectFirst({ scroll = false, triggerBefore = false, includePositiveFallback = false } = {}) {
            if (activeEntry) return false;
            const target = firstErrorEntry || (includePositiveFallback ? firstAnyEntry : null);
            if (!target) return false;
            activate(target, { scroll, triggerBefore });
            return true;
        }

        function selectByKey(key, { scroll = false, triggerBefore = false } = {}) {
            const entry = entriesByKey.get(key);
            if (!entry) return false;
            activate(entry, { scroll, triggerBefore });
            return true;
        }

        return {
            bind,
            selectFirst,
            selectByKey,
            clear: deactivate,
            hasItems: () => Boolean(firstAnyEntry),
            hasErrorItems: () => Boolean(firstErrorEntry),
        };
    }

    // Build a VS Code-style syntax-highlighted unified Diff viewer for B vs A / B vs C / A vs C
    function createDiffViewer(diffEntries, options = {}) {
        const {
            leftLabel = '原程式碼 (B)',
            rightLabel = '目標程式碼',
            badgeText = '',
            emptyText = '（目前無可比對的差異內容）',
            maxHeight = '520px',
        } = options;

        const entries = Array.isArray(diffEntries) ? diffEntries : [];
        const wrap = document.createElement('div');
        wrap.className = 'acg-code-viewer acg-diff-viewer';

        const header = document.createElement('div');
        header.className = 'acg-code-header acg-diff-header';

        const titleWrap = document.createElement('span');
        titleWrap.className = 'acg-code-lang';
        const addedCount = entries.filter((e) => e?.type === 'add' || e?.type === 'masked').length;
        const removedCount = entries.filter((e) => e?.type === 'remove').length;
        titleWrap.textContent = `${leftLabel} ↔ ${rightLabel}`;

        const statsWrap = document.createElement('div');
        statsWrap.className = 'acg-diff-stats';
        if (badgeText) {
            const b = document.createElement('span');
            b.className = 'acg-diff-stat-pill is-mode';
            b.textContent = badgeText;
            statsWrap.append(b);
        }
        const addPill = document.createElement('span');
        addPill.className = 'acg-diff-stat-pill is-add';
        addPill.textContent = `+${addedCount}`;
        const delPill = document.createElement('span');
        delPill.className = 'acg-diff-stat-pill is-del';
        delPill.textContent = `-${removedCount}`;
        statsWrap.append(addPill, delPill);

        header.append(titleWrap, statsWrap);
        wrap.append(header);

        if (!entries.length) {
            const empty = document.createElement('div');
            empty.className = 'acg-code-empty';
            empty.textContent = emptyText;
            wrap.append(empty);
            return wrap;
        }

        const scroll = document.createElement('div');
        scroll.className = 'acg-code-scroll';
        if (maxHeight) scroll.style.maxHeight = maxHeight;

        const table = document.createElement('div');
        table.className = 'acg-code-table acg-diff-table';

        entries.forEach((entry) => {
            const type = entry?.type || 'equal';
            const row = document.createElement('div');
            row.className = `acg-code-line acg-diff-line is-${type}`;

            if (type === 'collapse' || type === 'info') {
                const g1 = document.createElement('span');
                g1.className = 'acg-code-ln acg-diff-ln';
                g1.textContent = '⋯';
                const g2 = document.createElement('span');
                g2.className = 'acg-code-ln acg-diff-ln';
                g2.textContent = '⋯';
                const g3 = document.createElement('span');
                g3.className = 'acg-diff-sign';
                g3.textContent = '';
                const fullCell = document.createElement('span');
                fullCell.className = 'acg-code-text acg-diff-banner-cell';
                fullCell.textContent = String(entry.text || '');
                row.append(g1, g2, g3, fullCell);
                table.append(row);
                return;
            }

            const lnLeft = document.createElement('span');
            lnLeft.className = 'acg-code-ln acg-diff-ln';
            lnLeft.textContent = entry.left_line !== null && entry.left_line !== undefined ? String(entry.left_line) : '';

            const lnRight = document.createElement('span');
            lnRight.className = 'acg-code-ln acg-diff-ln';
            lnRight.textContent = entry.right_line !== null && entry.right_line !== undefined ? String(entry.right_line) : '';

            const sign = document.createElement('span');
            sign.className = 'acg-diff-sign';
            sign.textContent = type === 'add' ? '+' : (type === 'remove' ? '-' : (type === 'masked' ? '~' : ' '));

            const codeCell = document.createElement('span');
            codeCell.className = 'acg-code-text acg-diff-text';
            const lineHtml = highlightLines(String(entry.text ?? ''))[0] || '';
            codeCell.innerHTML = lineHtml || ' ';

            row.append(lnLeft, lnRight, sign, codeCell);
            table.append(row);
        });

        scroll.append(table);
        wrap.append(scroll);
        return wrap;
    }

    const api = {
        tokenizeCpp,
        highlightLines,
        highlightHtml,
        sanitizeLineNumbers,
        extractCompileErrorLines,
        formatLineBadge,
        resolveRuleHighlight,
        highlightErrorLines: highlightViewerLines,
        clearHighlights: clearViewerHighlights,
        createLineBinder,
        createViewer,
        createDiffViewer,
        renderInto,
    };

    root.ACGCode = api;
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
    }
})(typeof window !== 'undefined' ? window : globalThis);
