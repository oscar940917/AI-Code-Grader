const $ = id => document.getElementById(id);
let data = [];
const expandedUuids = new Set();

function parseKeywords(raw) {
    return String(raw ?? '')
        .split(/[,，]/)
        .map(s => s.trim())
        .filter(Boolean);
}

function getCreatedTimestamp(q) {
    const ms = ACG.parseUtcMs(q?.created_at);
    return Number.isFinite(ms) ? ms : null;
}

function sortQuestions(rows, mode = 'newest') {
    const list = rows.slice();
    if (mode === 'title') {
        list.sort((a, b) =>
            String(a.title ?? '').localeCompare(String(b.title ?? ''), 'zh-Hant', {
                numeric: true,
                sensitivity: 'base',
            })
        );
        return list;
    }

    const dir = mode === 'oldest' ? 1 : -1;
    list.sort((a, b) => {
        const ta = getCreatedTimestamp(a);
        const tb = getCreatedTimestamp(b);
        if (ta !== null && tb !== null && ta !== tb) {
            return (ta - tb) * dir;
        }
        if (ta !== null && tb === null) return -1;
        if (ta === null && tb !== null) return 1;
        // fallback to original API order (API returns newest first)
        return mode === 'oldest'
            ? (b._orderIndex - a._orderIndex)
            : (a._orderIndex - b._orderIndex);
    });
    return list;
}

// Compute viewport-clamped position so the floating keyword popover never overflows right or bottom edges
function computePopoverPosition(triggerRect, popRect, viewportW, viewportH, margin = 12, gap = 6) {
    let left = triggerRect.left;
    if (left + popRect.width > viewportW - margin) {
        left = viewportW - popRect.width - margin;
    }
    if (left < margin) {
        left = margin;
    }

    let top = triggerRect.bottom + gap;
    if (top + popRect.height > viewportH - margin) {
        const aboveTop = triggerRect.top - popRect.height - gap;
        if (aboveTop >= margin) {
            top = aboveTop;
        } else {
            top = Math.max(margin, viewportH - popRect.height - margin);
        }
    }

    return { left: Math.round(left), top: Math.round(top) };
}

let kwPopoverEl = null;
function getKeywordPopover() {
    if (!kwPopoverEl) {
        kwPopoverEl = document.createElement('div');
        kwPopoverEl.className = 'q-kw-popover';
        kwPopoverEl.setAttribute('role', 'tooltip');
        document.body.append(kwPopoverEl);
    }
    return kwPopoverEl;
}

function hideKeywordPopover() {
    if (!kwPopoverEl) return;
    kwPopoverEl.style.display = 'none';
}

function showKeywordPopover(triggerEl, keywords) {
    const pop = getKeywordPopover();
    pop.replaceChildren();
    for (const kw of keywords) {
        const item = document.createElement('span');
        item.className = 'q-kw-popover-item';
        item.textContent = kw;
        pop.append(item);
    }

    // Measure off-screen without flicker before placing within viewport bounds
    pop.style.visibility = 'hidden';
    pop.style.display = 'flex';
    pop.style.left = '0px';
    pop.style.top = '0px';

    const triggerRect = triggerEl.getBoundingClientRect();
    const popRect = pop.getBoundingClientRect();
    const { left, top } = computePopoverPosition(
        triggerRect,
        popRect,
        window.innerWidth,
        window.innerHeight
    );

    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
    pop.style.visibility = 'visible';
}

window.addEventListener('scroll', hideKeywordPopover, true);
window.addEventListener('resize', hideKeywordPopover);

function render() {
    hideKeywordPopover();

    const filtered = data.filter(q =>
        (!$('chapter').value || q.grades?.chapter === $('chapter').value)
        && (!$('difficulty').value || q.grades?.difficulty === $('difficulty').value)
        && [q.title, q.description, q.grades?.keywords]
            .join(' ')
            .toLowerCase()
            .includes($('keyword').value.toLowerCase())
    );

    const sortMode = $('sortOrder')?.value || 'newest';
    const rows = sortQuestions(filtered, sortMode);

    $('pick').replaceChildren(new Option('請選擇題目', ''));
    $('list').replaceChildren();
    $('count').textContent = `共 ${rows.length} 道題目`;

    for (const q of rows) {
        $('pick').add(new Option(q.title, q.uuid));
        const tr = $('list').insertRow();

        // 1. UUID cell: collapsed to first 8 chars by default, click to toggle full UUID
        const uuidTd = tr.insertCell();
        const uuidBtn = document.createElement('button');
        uuidBtn.type = 'button';
        const isExpanded = expandedUuids.has(q.uuid);
        uuidBtn.className = 'q-uuid-btn' + (isExpanded ? ' is-expanded' : '');
        const shortUuid = String(q.uuid || '').length > 8
            ? `${String(q.uuid).slice(0, 8)}...`
            : String(q.uuid || '');
        uuidBtn.textContent = isExpanded ? q.uuid : shortUuid;
        uuidBtn.title = isExpanded ? '點擊收合 UUID' : `點擊展開完整 UUID：${q.uuid}`;
        uuidBtn.setAttribute('aria-expanded', String(isExpanded));
        uuidBtn.onclick = () => {
            if (expandedUuids.has(q.uuid)) expandedUuids.delete(q.uuid);
            else expandedUuids.add(q.uuid);
            render();
        };
        uuidTd.append(uuidBtn);

        // 2-4. Title, Chapter, Difficulty
        for (const v of [
            q.title,
            q.grades?.chapter || '未分類',
            q.grades?.difficulty || '未設定',
        ]) {
            tr.insertCell().textContent = v;
        }

        // 5. Keywords cell: first keyword + "+N", hover/focus shows full list one per line
        const kwTd = tr.insertCell();
        const keywords = parseKeywords(q.grades?.keywords);
        if (!keywords.length) {
            kwTd.textContent = '—';
        } else if (keywords.length === 1) {
            kwTd.textContent = keywords[0];
        } else {
            const trigger = document.createElement('span');
            trigger.className = 'q-kw-trigger';
            trigger.tabIndex = 0;
            trigger.setAttribute('aria-label', `關鍵字：${keywords.join('、')}`);

            const firstSpan = document.createElement('span');
            firstSpan.className = 'q-kw-first';
            firstSpan.textContent = keywords[0];

            const moreBadge = document.createElement('span');
            moreBadge.className = 'q-kw-more';
            moreBadge.textContent = `+${keywords.length - 1}`;

            trigger.append(firstSpan, moreBadge);
            trigger.addEventListener('mouseenter', () => showKeywordPopover(trigger, keywords));
            trigger.addEventListener('mouseleave', hideKeywordPopover);
            trigger.addEventListener('focusin', () => showKeywordPopover(trigger, keywords));
            trigger.addEventListener('focusout', hideKeywordPopover);
            kwTd.append(trigger);
        }

        // 6. Actions cell: unified button styling for 檢視 & 下載 JSON
        const actions = document.createElement('div');
        actions.className = 'q-action-group';

        const a = document.createElement('a');
        a.className = 'btn q-action-btn';
        a.href = '/questions?uuid=' + encodeURIComponent(q.uuid);
        a.textContent = '檢視';

        const dlBtn = document.createElement('button');
        dlBtn.type = 'button';
        dlBtn.className = 'btn q-action-btn';
        dlBtn.textContent = '下載 JSON';
        dlBtn.onclick = () => {
            try {
                const { filename } = QuestionJson.download(q);
                $('status').textContent = `已下載題目 JSON：${filename}`;
            } catch (err) {
                $('status').textContent = `下載失敗：${err.message}`;
            }
        };

        actions.append(a, dlBtn);
        tr.insertCell().append(actions);
    }
}

for (const k of ['chapter', 'difficulty', 'keyword', 'sortOrder']) {
    const el = $(k);
    if (!el) continue;
    el.oninput = render;
    el.onchange = render;
}
$('pick').onchange = () => {
    if ($('pick').value) {
        location.href = '/questions?uuid=' + encodeURIComponent($('pick').value);
    }
};

if (!['teacher', 'admin'].includes(ACG.user()?.role)) {
    location.replace('/login');
} else {
    Portal.request('/questions')
        .then(r => {
            data = (r.data || []).map((q, idx) => ({
                ...q,
                _orderIndex: idx,
                grades: typeof q.grades === 'string' ? JSON.parse(q.grades) : q.grades
            }));
            for (const c of new Set(data.map(q => q.grades?.chapter).filter(Boolean))) {
                $('chapter').add(new Option(c, c));
            }
            render();
        })
        .catch(e => {
            $('status').textContent = e.message;
        });
}
