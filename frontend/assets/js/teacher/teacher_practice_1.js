const $ = id => document.getElementById(id);
let data = [];

async function copyTextToClipboard(text) {
    const str = String(text ?? '');
    if (navigator?.clipboard?.writeText) {
        try {
            await navigator.clipboard.writeText(str);
            return true;
        } catch {
            // Fall through to execCommand fallback for non-HTTPS intranet contexts
        }
    }
    const ta = document.createElement('textarea');
    ta.value = str;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.left = '-9999px';
    ta.style.opacity = '0';
    document.body.append(ta);
    ta.focus();
    ta.select();
    let ok = false;
    try {
        ok = document.execCommand('copy');
    } finally {
        ta.remove();
    }
    if (!ok) {
        throw new Error('瀏覽器未允許存取剪貼簿');
    }
    return true;
}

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

    const visVal = $('visibilityFilter')?.value || '';
    const filtered = data.filter(q => {
        const isPub = q.is_public !== false;
        if (visVal === 'public' && !isPub) return false;
        if (visVal === 'exam_only' && isPub) return false;
        const plainDesc = window.QuestionRenderer
            ? window.QuestionRenderer.toPlainText(q.description)
            : (q.description || '');
        return (!$('chapter').value || q.grades?.chapter === $('chapter').value)
            && (!$('difficulty').value || q.grades?.difficulty === $('difficulty').value)
            && [q.title, plainDesc, q.grades?.keywords]
                .join(' ')
                .toLowerCase()
                .includes($('keyword').value.toLowerCase());
    });

    const sortMode = $('sortOrder')?.value || 'newest';
    const rows = sortQuestions(filtered, sortMode);

    $('pick').replaceChildren(new Option('請選擇題目', ''));
    $('list').replaceChildren();
    $('count').textContent = `共 ${rows.length} 道題目`;

    for (const q of rows) {
        $('pick').add(new Option(q.title, q.uuid));
        const tr = $('list').insertRow();

        // 1. UUID cell: compact 8-char display; click copies full 36-char UUID with instant feedback
        const uuidTd = tr.insertCell();
        const uuidBtn = document.createElement('button');
        uuidBtn.type = 'button';
        uuidBtn.className = 'q-uuid-btn';
        const fullUuid = String(q.uuid || '');
        const shortUuid = fullUuid.length > 8 ? `${fullUuid.slice(0, 8)}...` : fullUuid;
        uuidBtn.textContent = shortUuid;
        uuidBtn.title = `點擊複製完整 UUID：${fullUuid}`;
        uuidBtn.setAttribute('aria-label', `複製題目 UUID ${fullUuid}`);

        let resetTimer = null;
        uuidBtn.onclick = async () => {
            try {
                await copyTextToClipboard(fullUuid);
                if (resetTimer) clearTimeout(resetTimer);
                uuidBtn.textContent = '已複製 ✓';
                uuidBtn.classList.add('is-copied');
                $('status').textContent = `已複製完整 UUID：${fullUuid}`;
                resetTimer = setTimeout(() => {
                    uuidBtn.textContent = shortUuid;
                    uuidBtn.classList.remove('is-copied');
                    resetTimer = null;
                }, 1500);
            } catch (err) {
                $('status').textContent = `複製失敗：${err.message}`;
            }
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

        // 6. Visibility toggle switch (公開 / 僅限考試)
        const visTd = tr.insertCell();
        const isPublic = q.is_public !== false;
        const visBtn = document.createElement('button');
        visBtn.type = 'button';
        visBtn.className = `q-vis-switch ${isPublic ? 'is-public' : 'is-exam-only'}`;
        visBtn.setAttribute('role', 'switch');
        visBtn.setAttribute('aria-checked', String(isPublic));
        visBtn.title = isPublic
            ? '目前公開於一般練習題庫，點擊切換為「僅限考試」'
            : '目前僅限考試作答（學生於一般題庫不可見），點擊切換為「公開」';

        const track = document.createElement('span');
        track.className = 'q-vis-track';
        const thumb = document.createElement('span');
        thumb.className = 'q-vis-thumb';
        track.append(thumb);

        const visLabel = document.createElement('span');
        visLabel.className = 'q-vis-label';
        visLabel.textContent = isPublic ? '公開' : '僅限考試';

        visBtn.append(track, visLabel);
        visBtn.onclick = async () => {
            const currentVal = q.is_public !== false;
            const nextVal = !currentVal;
            visBtn.disabled = true;
            $('status').textContent = `正在切換「${q.title}」可見度...`;
            try {
                const res = await Portal.request(
                    '/questions/' + encodeURIComponent(q.uuid) + '/visibility',
                    'PATCH',
                    { is_public: nextVal }
                );
                q.is_public = res?.data?.is_public ?? nextVal;
                $('status').textContent = `已將「${q.title}」設為：${q.is_public ? '公開（一般題庫可見）' : '僅限考試（一般題庫隱藏）'}`;
                render();
            } catch (err) {
                visBtn.disabled = false;
                $('status').textContent = `切換可見度失敗：${err.message}`;
            }
        };
        visTd.append(visBtn);

        // 7. Actions cell: unified button styling for 檢視、編輯 & 下載 JSON
        const actions = document.createElement('div');
        actions.className = 'q-action-group';

        const a = document.createElement('a');
        a.className = 'btn q-action-btn';
        a.href = '/questions?uuid=' + encodeURIComponent(q.uuid);
        a.textContent = '檢視';

        const editA = document.createElement('a');
        editA.className = 'btn q-action-btn';
        editA.href = '/teacher/questions/edit?uuid=' + encodeURIComponent(q.uuid);
        editA.textContent = '編輯';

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

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'btn q-action-btn danger';
        delBtn.textContent = '刪除';
        delBtn.onclick = async () => {
            if (!window.confirm(`確定要刪除題目「${q.title}」嗎？此操作無法復原。`)) {
                return;
            }
            delBtn.disabled = true;
            $('status').textContent = `正在刪除「${q.title}」...`;
            try {
                try {
                    await Portal.request('/questions/' + encodeURIComponent(q.uuid), 'DELETE');
                } catch (err) {
                    if (err?.status === 409 && err?.payload?.requires_force) {
                        const forceOk = window.confirm(`${err.message}\n\n是否仍要強制刪除題目並清除相關作答與成績紀錄？`);
                        if (!forceOk) {
                            $('status').textContent = '已取消刪除題目';
                            delBtn.disabled = false;
                            return;
                        }
                        await Portal.request('/questions/' + encodeURIComponent(q.uuid) + '?force=true', 'DELETE');
                    } else {
                        throw err;
                    }
                }
                $('status').textContent = `已刪除題目「${q.title}」`;
                await loadQuestions();
            } catch (err) {
                delBtn.disabled = false;
                $('status').textContent = `刪除失敗：${err.message}`;
            }
        };

        actions.append(a, editA, dlBtn, delBtn);
        tr.insertCell().append(actions);
    }
}

function populateChapterFilter() {
    const select = $('chapter');
    if (!select) return;
    const prev = select.value;
    select.replaceChildren(new Option('全部章節', ''));
    const chapters = [...new Set(data.map(q => q.grades?.chapter).filter(Boolean))];
    for (const c of chapters) {
        select.add(new Option(c, c));
    }
    if (prev && chapters.includes(prev)) {
        select.value = prev;
    }
}

async function loadQuestions() {
    const r = await Portal.request('/questions');
    data = (r.data || []).map((q, idx) => ({
        ...q,
        _orderIndex: idx,
        grades: typeof q.grades === 'string' ? JSON.parse(q.grades) : q.grades
    }));
    populateChapterFilter();
    render();
}

for (const k of ['chapter', 'difficulty', 'keyword', 'visibilityFilter', 'sortOrder']) {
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

// Batch JSON Import Modal
(() => {
    const modal = $('batchImportModal');
    const openBtn = $('openBatchImportBtn');
    const closeBtn = $('closeBatchModalBtn');
    const cancelBtn = $('cancelBatchBtn');
    const fileInput = $('batchFileInput');
    const policySelect = $('batchDuplicatePolicy');
    const statusEl = $('batchModalStatus');
    const previewWrap = $('batchPreviewWrap');
    const previewBody = $('batchPreviewBody');
    const submitBtn = $('submitBatchBtn');
    if (!modal || !openBtn) return;

    let parsedItems = [];

    const setBatchStatus = (msg, isError = false) => {
        statusEl.textContent = msg || '';
        statusEl.style.color = isError ? '#fca5a5' : '#6ee7b7';
    };

    const renderBatchPreview = (serverResults = null) => {
        previewBody.replaceChildren();
        if (!parsedItems.length) {
            previewWrap.hidden = true;
            submitBtn.disabled = true;
            return;
        }
        previewWrap.hidden = false;

        const existingTitleSet = new Set(data.map(q => String(q.title || '').trim().toLowerCase()));
        const resultByIndex = new Map();
        if (Array.isArray(serverResults)) {
            for (const r of serverResults) resultByIndex.set(Number(r.index), r);
        }

        const seenInBatch = new Set();
        parsedItems.forEach((item) => {
            const tr = document.createElement('tr');
            const tdIdx = document.createElement('td');
            tdIdx.textContent = String(item.index);

            const tdTitle = document.createElement('td');
            const titleMain = document.createElement('div');
            titleMain.style.fontWeight = '600';
            titleMain.textContent = item.title || `第 ${item.index} 筆`;
            tdTitle.append(titleMain);
            if (item.sourceFile) {
                const fileSub = document.createElement('div');
                fileSub.className = 'muted';
                fileSub.style.fontSize = '12px';
                fileSub.textContent = `來源：${item.sourceFile}`;
                tdTitle.append(fileSub);
            }

            const tdMeta = document.createElement('td');
            const g = item.data?.grades || {};
            tdMeta.textContent = item.ok
                ? `${g.chapter || '未分類'} / ${g.difficulty || '未設定'}`
                : '—';

            const tdCounts = document.createElement('td');
            tdCounts.textContent = item.ok
                ? `${(g.tests || []).length} 測資 · ${(g.rubrics || []).length} 規則`
                : '—';

            const tdStatus = document.createElement('td');
            const badge = document.createElement('span');
            const srv = resultByIndex.get(item.index);

            if (srv) {
                if (srv.status === 'created') {
                    badge.className = 'q-batch-badge is-ok';
                    badge.textContent = '建立成功';
                } else if (srv.status === 'updated') {
                    badge.className = 'q-batch-badge is-info';
                    badge.textContent = '已覆蓋更新';
                } else if (srv.status === 'skipped') {
                    badge.className = 'q-batch-badge is-warn';
                    badge.textContent = '已略過重複';
                } else {
                    badge.className = 'q-batch-badge is-err';
                    badge.textContent = '建立失敗';
                }
                tdStatus.append(badge);
                if (srv.reason) {
                    const note = document.createElement('div');
                    note.className = 'muted';
                    note.style.cssText = 'font-size:12px;margin-top:3px';
                    note.textContent = srv.reason;
                    tdStatus.append(note);
                }
            } else if (!item.ok) {
                badge.className = 'q-batch-badge is-err';
                badge.textContent = item.fileError ? '檔案解析失敗' : '格式錯誤';
                const note = document.createElement('div');
                note.style.cssText = 'font-size:12px;margin-top:3px;color:#fca5a5';
                note.textContent = item.error;
                tdStatus.append(badge, note);
            } else {
                const key = item.title.trim().toLowerCase();
                if (existingTitleSet.has(key)) {
                    badge.className = 'q-batch-badge is-warn';
                    badge.textContent = '題庫已有同名題目';
                } else if (seenInBatch.has(key)) {
                    badge.className = 'q-batch-badge is-warn';
                    badge.textContent = '批次內標題重複';
                } else {
                    seenInBatch.add(key);
                    badge.className = 'q-batch-badge is-ok';
                    badge.textContent = '格式正確，待建立';
                }
                tdStatus.append(badge);
            }

            tr.append(tdIdx, tdTitle, tdMeta, tdCounts, tdStatus);
            previewBody.append(tr);
        });

        submitBtn.disabled = !parsedItems.some(i => i.ok);
    };

    const openModal = () => {
        parsedItems = [];
        fileInput.value = '';
        setBatchStatus('');
        renderBatchPreview();
        modal.hidden = false;
    };
    const closeModal = () => { modal.hidden = true; };

    openBtn.addEventListener('click', openModal);
    closeBtn?.addEventListener('click', closeModal);
    cancelBtn?.addEventListener('click', closeModal);
    modal.addEventListener('click', (e) => {
        if (e.target === modal) closeModal();
    });

    fileInput.addEventListener('change', async () => {
        const files = Array.from(fileInput.files || []);
        if (!files.length) return;
        try {
            const fileEntries = await Promise.all(
                files.map(async (f) => {
                    try {
                        return { name: f.name, text: await f.text() };
                    } catch (readErr) {
                        return { name: f.name, text: '', readError: readErr.message };
                    }
                })
            );
            const parsed = QuestionJson.parseBatchFiles(fileEntries);
            if (!parsed.ok) {
                parsedItems = [];
                renderBatchPreview();
                setBatchStatus(`解析失敗：${parsed.error}`, true);
                return;
            }
            parsedItems = parsed.items;
            const validCount = parsedItems.filter(i => i.ok).length;
            const invalidCount = parsedItems.length - validCount;
            renderBatchPreview();
            setBatchStatus(
                `已讀取 ${parsed.fileCount} 個檔案，共 ${parsedItems.length} 筆（有效 ${validCount} 筆${invalidCount ? `、解析／格式錯誤 ${invalidCount} 筆，將略過不影響其他合法檔案` : ''}），確認後點擊「開始批量建立」。`,
                validCount === 0
            );
        } catch (err) {
            parsedItems = [];
            renderBatchPreview();
            setBatchStatus(`讀取檔案失敗：${err.message}`, true);
        }
    });

    submitBtn.addEventListener('click', async () => {
        const validItems = parsedItems.filter(i => i.ok);
        if (!validItems.length) return;
        const payloadList = validItems.map(i => i.data);
        const onDuplicate = policySelect.value || 'skip';
        submitBtn.disabled = true;
        submitBtn.textContent = '批量建立中...';
        setBatchStatus('正在逐筆驗證並建立題目...');
        try {
            const res = await Portal.request('/questions/batch', 'POST', {
                questions: payloadList,
                on_duplicate: onDuplicate,
            });
            const s = res.summary || {};
            const mappedResults = (res.results || []).map((r, pos) => ({
                ...r,
                index: validItems[pos]?.index ?? r.index,
            }));
            const localErrors = parsedItems
                .filter(i => !i.ok)
                .map(i => ({ index: i.index, title: i.title, status: 'failed', reason: i.error }));
            renderBatchPreview([...mappedResults, ...localErrors]);
            const totalFailed = (s.failed ?? 0) + localErrors.length;
            setBatchStatus(
                `批量匯入完成：共 ${parsedItems.length} 筆（成功建立 ${s.created ?? 0}、覆蓋更新 ${s.updated ?? 0}、略過重複 ${s.skipped ?? 0}、失敗 ${totalFailed}）。`,
                totalFailed > 0 && (s.created ?? 0) === 0 && (s.updated ?? 0) === 0
            );
            await loadQuestions();
        } catch (err) {
            setBatchStatus(`批量匯入失敗：${err.message}`, true);
        } finally {
            submitBtn.disabled = !parsedItems.some(i => i.ok);
            submitBtn.textContent = '開始批量建立';
        }
    });
})();

(async () => {
    const u = ['teacher', 'admin'].includes(ACG.user()?.role)
        ? ACG.user()
        : await ACG.ensureSession(['teacher', 'admin']);
    if (!u) return;
    try {
        await loadQuestions();
    } catch (e) {
        $('status').textContent = e.message;
    }
})();
