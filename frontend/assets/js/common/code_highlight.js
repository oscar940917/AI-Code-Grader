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

    // =========================================================
    // Shared Invisible Character Visualization Helper (ACGInvisible)
    // All visual markers use CSS ::before / ::after + user-select: none
    // so browser selection & Ctrl+C copy strictly original plain text.
    // =========================================================
    const INVIS_STORAGE_KEYS = {
        io: 'acg_show_invis_io',
        code: 'acg_show_invis_code',
    };

    const INVIS_DEFAULTS = {
        io: true,
        code: false,
    };

    const ZERO_WIDTH_META = {
        0x200B: { label: 'ZWSP', kind: 'zw', title: '零寬空格 ZWSP (U+200B)' },
        0x200C: { label: 'ZWNJ', kind: 'zw', title: '零寬不連字元 ZWNJ (U+200C)' },
        0x200D: { label: 'ZWJ', kind: 'zw', title: '零寬連字元 ZWJ (U+200D)' },
        0xFEFF: { label: 'BOM', kind: 'zw', title: '位元組順序記號 BOM / 零寬不換行空格 (U+FEFF)' },
        0x00AD: { label: 'SHY', kind: 'zw', title: '軟連字號 SHY (U+00AD)' },
        0x200E: { label: 'LRM', kind: 'zw', title: '由左至右標記 LRM (U+200E)' },
        0x200F: { label: 'RLM', kind: 'zw', title: '由右至左標記 RLM (U+200F)' },
        0x2060: { label: 'WJ', kind: 'zw', title: '字詞連接符 WJ (U+2060)' },
        0x2028: { label: 'LS', kind: 'zw', title: '行分隔符 LS (U+2028)' },
        0x2029: { label: 'PS', kind: 'zw', title: '段落分隔符 PS (U+2029)' },
    };

    const SPECIAL_SPACE_META = {
        0x00A0: { label: 'NBSP', kind: 'space-special', title: '不換行空格 NBSP (U+00A0)' },
        0x3000: { label: 'IDSP', kind: 'space-special', title: '全形空格 IDSP (U+3000)' },
    };

    const ASCII_CTRL_NAMES = {
        0x00: 'NUL', 0x01: 'SOH', 0x02: 'STX', 0x03: 'ETX',
        0x04: 'EOT', 0x05: 'ENQ', 0x06: 'ACK', 0x07: 'BEL',
        0x08: 'BS',  0x0B: 'VT',  0x0C: 'FF',  0x0E: 'SO',
        0x0F: 'SI',  0x10: 'DLE', 0x11: 'DC1', 0x12: 'DC2',
        0x13: 'DC3', 0x14: 'DC4', 0x15: 'NAK', 0x16: 'SYN',
        0x17: 'ETB', 0x18: 'CAN', 0x19: 'EM',  0x1A: 'SUB',
        0x1B: 'ESC', 0x1C: 'FS',  0x1D: 'GS',  0x1E: 'RS',
        0x1F: 'US',  0x7F: 'DEL',
    };

    const NL_META = {
        '\r\n': { cls: 'is-crlf', glyph: '␍↵', title: 'Windows 換行 CRLF (U+000D U+000A)' },
        '\n': { cls: 'is-lf', glyph: '↵', title: '換行 LF (U+000A)' },
        '\r': { cls: 'is-cr', glyph: '␍', title: '歸位字元 CR (U+000D)' },
    };

    function formatUnicodeHex(codePoint) {
        return codePoint.toString(16).toUpperCase().padStart(4, '0');
    }

    function getSpecialCharInfo(codePoint) {
        if (ZERO_WIDTH_META[codePoint]) return ZERO_WIDTH_META[codePoint];
        if (SPECIAL_SPACE_META[codePoint]) return SPECIAL_SPACE_META[codePoint];
        if (
            (codePoint >= 0x2000 && codePoint <= 0x200A)
            || codePoint === 0x202F
            || codePoint === 0x205F
        ) {
            const hex4 = formatUnicodeHex(codePoint);
            return {
                label: `U+${hex4}`,
                kind: 'space-special',
                title: `特殊空白字元 (U+${hex4})`,
            };
        }
        if (
            (codePoint >= 0x00 && codePoint <= 0x1F && codePoint !== 0x09 && codePoint !== 0x0A && codePoint !== 0x0D)
            || codePoint === 0x7F
        ) {
            const hex2 = codePoint.toString(16).toUpperCase().padStart(2, '0');
            const hex4 = formatUnicodeHex(codePoint);
            const ctrlName = ASCII_CTRL_NAMES[codePoint] || 'CTRL';
            return {
                label: `\\x${hex2}`,
                kind: 'ctrl',
                title: `控制字元 ${ctrlName} (U+${hex4} / \\x${hex2})`,
            };
        }
        return null;
    }

    function inspectInvisibleText(text) {
        const str = String(text ?? '');
        const summary = {
            spaces: 0,
            tabs: 0,
            lf: 0,
            crlf: 0,
            cr: 0,
            zeroWidth: 0,
            specialSpaces: 0,
            controlChars: 0,
            specialTotal: 0,
        };
        for (let i = 0; i < str.length; i++) {
            const ch = str[i];
            if (ch === '\r') {
                if (str[i + 1] === '\n') {
                    summary.crlf++;
                    i++;
                } else {
                    summary.cr++;
                }
            } else if (ch === '\n') {
                summary.lf++;
            } else if (ch === ' ') {
                summary.spaces++;
            } else if (ch === '\t') {
                summary.tabs++;
            } else {
                const info = getSpecialCharInfo(str.charCodeAt(i));
                if (info) {
                    if (info.kind === 'zw') summary.zeroWidth++;
                    else if (info.kind === 'space-special') summary.specialSpaces++;
                    else if (info.kind === 'ctrl') summary.controlChars++;
                    summary.specialTotal++;
                }
            }
        }
        return summary;
    }

    function createNewlineMarkerElement(eol) {
        const meta = NL_META[eol];
        if (!meta) return null;
        const marker = document.createElement('span');
        marker.className = `acg-iv-nl ${meta.cls}`;
        marker.dataset.ivGlyph = meta.glyph;
        marker.title = meta.title;
        marker.setAttribute('aria-hidden', 'true');
        return marker;
    }

    function buildNewlineMarkerHtml(eol) {
        const meta = NL_META[eol];
        if (!meta) return '';
        return `<span class="acg-iv-nl ${meta.cls}" data-iv-glyph="${meta.glyph}" title="${escapeHtml(meta.title)}" aria-hidden="true"></span>`;
    }

    // Build a DocumentFragment preserving exact raw characters in text nodes
    // while attaching non-selectable CSS ::before/::after markers.
    function renderInvisibleToFragment(text, options = {}) {
        const { includeLineBreaks = true } = options;
        const str = String(text ?? '');
        const frag = document.createDocumentFragment();
        let plainBuf = '';
        let spaceRun = 0;

        const flushPlain = () => {
            if (!plainBuf) return;
            frag.append(document.createTextNode(plainBuf));
            plainBuf = '';
        };

        for (let i = 0; i < str.length; i++) {
            const ch = str[i];
            const code = str.charCodeAt(i);

            if (ch === ' ') {
                flushPlain();
                const sp = document.createElement('span');
                sp.className = spaceRun % 2 === 1 ? 'acg-iv-sp is-alt' : 'acg-iv-sp';
                sp.title = '半形空格 (U+0020)';
                sp.textContent = ' ';
                frag.append(sp);
                spaceRun++;
                continue;
            }

            spaceRun = 0;

            if (ch === '\t') {
                flushPlain();
                const tab = document.createElement('span');
                tab.className = 'acg-iv-tab';
                tab.title = 'Tab 定位字元 (U+0009)';
                tab.textContent = '\t';
                frag.append(tab);
                continue;
            }

            if (includeLineBreaks && (ch === '\r' || ch === '\n')) {
                flushPlain();
                let eol = ch;
                if (ch === '\r' && str[i + 1] === '\n') {
                    eol = '\r\n';
                    i++;
                }
                const marker = createNewlineMarkerElement(eol);
                if (marker) frag.append(marker);
                frag.append(document.createTextNode(eol));
                continue;
            }

            const special = getSpecialCharInfo(code);
            if (special) {
                flushPlain();
                const badge = document.createElement('span');
                badge.className = `acg-iv-special is-${special.kind}`;
                badge.dataset.ivLabel = special.label;
                badge.title = special.title;
                badge.textContent = ch;
                frag.append(badge);
                continue;
            }

            plainBuf += ch;
        }

        flushPlain();
        return frag;
    }

    function renderInvisibleToHtml(text, options = {}) {
        const { includeLineBreaks = true } = options;
        const str = String(text ?? '');
        let out = '';
        let spaceRun = 0;

        for (let i = 0; i < str.length; i++) {
            const ch = str[i];
            const code = str.charCodeAt(i);

            if (ch === ' ') {
                const cls = spaceRun % 2 === 1 ? 'acg-iv-sp is-alt' : 'acg-iv-sp';
                out += `<span class="${cls}" title="半形空格 (U+0020)"> </span>`;
                spaceRun++;
                continue;
            }

            spaceRun = 0;

            if (ch === '\t') {
                out += '<span class="acg-iv-tab" title="Tab 定位字元 (U+0009)">\t</span>';
                continue;
            }

            if (includeLineBreaks && (ch === '\r' || ch === '\n')) {
                let eol = ch;
                if (ch === '\r' && str[i + 1] === '\n') {
                    eol = '\r\n';
                    i++;
                }
                out += buildNewlineMarkerHtml(eol) + eol;
                continue;
            }

            const special = getSpecialCharInfo(code);
            if (special) {
                const safeCh = code === 0x00 ? '' : escapeHtml(ch);
                out += `<span class="acg-iv-special is-${special.kind}" data-iv-label="${escapeHtml(special.label)}" title="${escapeHtml(special.title)}">${safeCh}</span>`;
                continue;
            }

            out += escapeHtml(ch);
        }

        return out;
    }

    function renderIntoPre(preEl, value, options = {}) {
        if (!preEl) return null;
        const {
            emptyText = '',
            emptyClass = 'is-muted',
            includeLineBreaks = true,
        } = options;

        preEl.replaceChildren();
        if (value === null || value === undefined || value === '') {
            if (emptyClass) preEl.classList.add(emptyClass);
            preEl.classList.remove('acg-iv-pre');
            preEl.textContent = emptyText;
            return null;
        }

        const raw = String(value);
        if (emptyClass) preEl.classList.remove(emptyClass);
        preEl.classList.add('acg-iv-pre');
        preEl.append(renderInvisibleToFragment(raw, { includeLineBreaks }));
        return inspectInvisibleText(raw);
    }

    function normalizeScope(scope) {
        return scope === 'code' ? 'code' : 'io';
    }

    function getInvisiblePreference(scope = 'io') {
        const keyName = normalizeScope(scope);
        const fallback = INVIS_DEFAULTS[keyName];
        try {
            const stored = typeof localStorage !== 'undefined'
                ? localStorage.getItem(INVIS_STORAGE_KEYS[keyName])
                : null;
            if (stored === '1' || stored === 'true') return true;
            if (stored === '0' || stored === 'false') return false;
        } catch {
            // Ignore storage access failures in restricted environments
        }
        return fallback;
    }

    function syncButtonVisual(btn, enabled) {
        if (!btn) return;
        const active = Boolean(enabled);
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', String(active));
        const baseLabel = btn.dataset.acgInvisLabel || '顯示不可見字元';
        const stateText = active ? '已開啟不可見字元顯示（點擊切換為乾淨檢視）' : '已關閉不可見字元顯示（點擊開啟除錯檢視）';
        const warnCount = Number(btn.dataset.acgInvisSpecialCount || 0);
        btn.title = warnCount > 0
            ? `${stateText}｜偵測到 ${warnCount} 個零寬度／特殊控制字元`
            : stateText;
        const textNode = btn.querySelector('.acg-iv-toggle-label');
        if (textNode) {
            textNode.textContent = baseLabel;
        }
    }

    function syncScopeElements(scope, enabled) {
        if (typeof document === 'undefined') return;
        const keyName = normalizeScope(scope);
        const stateVal = enabled ? 'on' : 'off';
        document.querySelectorAll(`[data-acg-invis-scope="${keyName}"]`).forEach((el) => {
            el.dataset.acgInvis = stateVal;
        });
        document.querySelectorAll(`[data-acg-invis-toggle="${keyName}"]`).forEach((btn) => {
            syncButtonVisual(btn, enabled);
        });
    }

    function setInvisiblePreference(scope = 'io', enabled = true) {
        const keyName = normalizeScope(scope);
        const active = Boolean(enabled);
        try {
            if (typeof localStorage !== 'undefined') {
                localStorage.setItem(INVIS_STORAGE_KEYS[keyName], active ? '1' : '0');
            }
        } catch {
            // Ignore storage write failures
        }
        syncScopeElements(keyName, active);
        if (typeof document !== 'undefined' && typeof CustomEvent === 'function') {
            document.dispatchEvent(new CustomEvent('acg-invis-change', {
                detail: { scope: keyName, enabled: active },
            }));
        }
        return active;
    }

    function bindContainer(container, scope = 'io') {
        if (!container) return false;
        const keyName = normalizeScope(scope);
        const enabled = getInvisiblePreference(keyName);
        container.dataset.acgInvisScope = keyName;
        container.dataset.acgInvis = enabled ? 'on' : 'off';
        return enabled;
    }

    function createToggleButton(options = {}) {
        const {
            scope = 'io',
            label = '顯示不可見字元',
            specialCount = 0,
            compact = false,
            className = '',
        } = options;
        const keyName = normalizeScope(scope);
        const enabled = getInvisiblePreference(keyName);

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'acg-iv-toggle'
            + (compact ? ' is-compact' : '')
            + (specialCount > 0 ? ' has-special-alert' : '')
            + (className ? ` ${className}` : '');
        btn.dataset.acgInvisToggle = keyName;
        btn.dataset.acgInvisLabel = label;
        if (specialCount > 0) {
            btn.dataset.acgInvisSpecialCount = String(specialCount);
        }

        const icon = document.createElement('span');
        icon.className = 'acg-iv-toggle-icon';
        icon.setAttribute('aria-hidden', 'true');
        icon.textContent = '¶';

        const lbl = document.createElement('span');
        lbl.className = 'acg-iv-toggle-label';
        lbl.textContent = label;

        btn.append(icon, lbl);

        if (specialCount > 0) {
            const countBadge = document.createElement('span');
            countBadge.className = 'acg-iv-toggle-alert';
            countBadge.textContent = String(specialCount);
            countBadge.title = `偵測到 ${specialCount} 個特殊／零寬度／控制字元`;
            btn.append(countBadge);
        }

        syncButtonVisual(btn, enabled);

        btn.addEventListener('click', () => {
            const next = !getInvisiblePreference(keyName);
            setInvisiblePreference(keyName, next);
        });

        return btn;
    }

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        window.addEventListener('storage', (e) => {
            if (e.key === INVIS_STORAGE_KEYS.io) {
                syncScopeElements('io', getInvisiblePreference('io'));
            } else if (e.key === INVIS_STORAGE_KEYS.code) {
                syncScopeElements('code', getInvisiblePreference('code'));
            }
        });
    }

    function extractLineEndings(source) {
        const raw = String(source ?? '');
        const eols = [];
        const re = /\r\n|\n|\r/g;
        let m;
        while ((m = re.exec(raw)) !== null) {
            eols.push(m[0]);
        }
        eols.push('');
        return eols;
    }

    // Build per-line DocumentFragments preserving C++ syntax token classes
    // AND exact invisible-char text nodes (including U+0000 and exact line endings).
    function buildCodeLineFragments(source) {
        const raw = String(source ?? '');
        const tokens = tokenizeCpp(raw);
        const lineEols = extractLineEndings(raw);
        const lineFrags = [document.createDocumentFragment()];

        for (const tok of tokens) {
            const parts = tok.text.split('\n');
            for (let i = 0; i < parts.length; i++) {
                if (i > 0) lineFrags.push(document.createDocumentFragment());
                const chunk = parts[i];
                if (!chunk) continue;
                const innerFrag = renderInvisibleToFragment(chunk, { includeLineBreaks: false });
                if (tok.type === 'plain') {
                    lineFrags[lineFrags.length - 1].append(innerFrag);
                } else {
                    const tokSpan = document.createElement('span');
                    tokSpan.className = `acg-tok-${tok.type}`;
                    tokSpan.append(innerFrag);
                    lineFrags[lineFrags.length - 1].append(tokSpan);
                }
            }
        }

        for (let i = 0; i < lineFrags.length; i++) {
            const eol = lineEols[i] || '';
            if (eol) {
                const nlMarker = createNewlineMarkerElement(eol);
                if (nlMarker) lineFrags[i].append(nlMarker);
            }
        }

        return lineFrags;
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
            showInvisibleToggle = true,
            className = '',
        } = options;

        const raw = typeof code === 'string' ? code : '';
        const wrap = document.createElement('div');
        wrap.className = 'acg-code-viewer' + (className ? ` ${className}` : '');
        bindContainer(wrap, 'code');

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

        const lineFrags = buildCodeLineFragments(raw);
        const invisStats = inspectInvisibleText(raw);

        if (showHeader) {
            const header = document.createElement('div');
            header.className = 'acg-code-header';

            const meta = document.createElement('span');
            meta.className = 'acg-code-lang';
            meta.textContent = `${language || 'C/C++'} · ${lineFrags.length} 行`;

            const actions = document.createElement('div');
            actions.className = 'acg-code-actions';

            if (showInvisibleToggle) {
                const invisBtn = createToggleButton({
                    scope: 'code',
                    label: '顯示不可見字元',
                    specialCount: invisStats.specialTotal,
                    compact: true,
                });
                actions.append(invisBtn);
            }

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

            actions.append(copyBtn);
            header.append(meta, actions);
            wrap.append(header);
        }

        const body = document.createElement('div');
        body.className = 'acg-code-scroll';
        if (maxHeight) body.style.maxHeight = maxHeight;

        const table = document.createElement('div');
        table.className = 'acg-code-lines';

        const frag = document.createDocumentFragment();
        for (let i = 0; i < lineFrags.length; i++) {
            const row = document.createElement('div');
            row.className = 'acg-code-line';
            row.dataset.line = String(i + 1);

            const ln = document.createElement('span');
            ln.className = 'acg-code-ln';
            ln.textContent = String(i + 1);
            ln.setAttribute('aria-hidden', 'true');

            const content = document.createElement('span');
            content.className = 'acg-code-text';
            content.append(lineFrags[i]);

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

    const invisibleApi = {
        getSpecialCharInfo,
        inspect: inspectInvisibleText,
        renderToFragment: renderInvisibleToFragment,
        renderToHtml: renderInvisibleToHtml,
        renderIntoPre,
        getPreference: getInvisiblePreference,
        setPreference: setInvisiblePreference,
        bindContainer,
        createToggleButton,
        syncScopeElements,
    };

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
        renderInto,
        invisible: invisibleApi,
    };

    root.ACGCode = api;
    root.ACGInvisible = invisibleApi;
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
    }
})(typeof window !== 'undefined' ? window : globalThis);
