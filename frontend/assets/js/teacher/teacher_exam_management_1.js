const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
}[c]));

let serverExams = [];
const exams = () => serverExams;

function setStatus(msg, isError = false) {
    const el = $('statusMsg');
    if (!el) return;
    el.textContent = msg || '';
    el.style.color = isError ? '#fca5a5' : '#93c5fd';
}

function formatExamTime(isoStr) {
    return ACG.formatLocalDateTime(isoStr);
}

function getExamTotalPoints(exam) {
    return (exam?.questions || []).reduce((sum, q) => sum + (Number(q?.points) || 0), 0);
}

function getExamDurationLabel(exam) {
    const startMs = ACG.parseUtcMs(exam?.start);
    const endMs = ACG.parseUtcMs(exam?.end);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return '未設定';
    const mins = Math.round((endMs - startMs) / 60000);
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    if (h > 0 && m > 0) return `${h} 小時 ${m} 分鐘`;
    if (h > 0) return `${h} 小時`;
    return `${m} 分鐘`;
}

function getExamStatusBadge(exam) {
    if (exam.status === 'draft') {
        return { label: '草稿', cls: 'exam-status-draft', phase: 'draft' };
    }
    const phase = ACG.getExamPhase(exam);
    if (phase === 'upcoming') {
        return { label: '尚未開始', cls: 'exam-status-upcoming', phase };
    }
    if (phase === 'active') {
        return { label: '進行中', cls: 'exam-status-active', phase };
    }
    if (phase === 'ended') {
        return { label: '已結束', cls: 'exam-status-ended', phase };
    }
    return { label: '已發布', cls: 'exam-status-published', phase: 'published' };
}

function switchDetailTab(tabName) {
    const isPreview = tabName === 'preview';
    $('examDetailTeacherPane')?.classList.toggle('hidden', isPreview);
    $('examDetailPreviewPane')?.classList.toggle('hidden', !isPreview);
    document.querySelectorAll('[data-detail-tab]').forEach(btn => {
        const active = btn.dataset.detailTab === tabName;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-selected', String(active));
    });
}

function renderTeacherDetailPane(exam) {
    const st = getExamStatusBadge(exam);
    const totalPoints = getExamTotalPoints(exam);
    const duration = getExamDurationLabel(exam);
    const descText = String(exam.description ?? exam.desc ?? '').trim();
    const aiCfg = exam.ai_grading_config || {};
    const modeLabel = exam.mode === 'percent' ? `百分比（${exam.threshold}%）` : `分數（${exam.threshold} 分）`;
    const attemptCount = Number(exam.attempt_count || 0);

    const questionsHtml = (exam.questions || []).length
        ? exam.questions.map((q, idx) => {
            const rules = Array.isArray(q.grading_rules) && q.grading_rules.length
                ? q.grading_rules.map(r => ({
                    type: r.type === 'auto_test' ? '自動測資' : 'AI 評斷',
                    text: r.rule,
                    pts: r.points,
                    visible: r.visible_to_student !== false,
                }))
                : (Array.isArray(q.rubrics) ? q.rubrics.map(r => ({
                    type: 'AI 評斷',
                    text: r.name,
                    pts: r.score,
                    visible: r.visible_to_student !== false,
                })) : []);
            const rulesHtml = rules.length
                ? `<ul class="exam-rule-chip-list">` + rules.map(r =>
                    `<li>[${esc(r.type)}] ${esc(r.text)}（${esc(r.pts)} 分）${r.visible ? '' : '<span class="exam-rule-hidden-tag">僅教師可見</span>'}</li>`
                ).join('') + `</ul>`
                : `<p style="margin:6px 0 0;font-size:12px;color:#94a3b8">未設定自訂評分規則（沿用題庫預設）</p>`;
            return `
              <div class="exam-q-preview-item">
                <div class="exam-q-preview-head">
                  <span>第 ${idx + 1} 題 · ${esc(q.title || '未命名題目')}</span>
                  <span>${esc(q.points)} 分</span>
                </div>
                ${rulesHtml}
              </div>
            `;
        }).join('')
        : '<p style="font-size:13px;color:#94a3b8">尚未納入任何題目。</p>';

    return `
      <div class="exam-detail-grid">
        <div class="exam-detail-kpi"><span>狀態</span><strong>${esc(st.label)}</strong></div>
        <div class="exam-detail-kpi"><span>題數／滿分</span><strong>${exam.questions.length} 題 · ${totalPoints} 分</strong></div>
        <div class="exam-detail-kpi"><span>測驗時長</span><strong>${esc(duration)}</strong></div>
        <div class="exam-detail-kpi"><span>已作答人數</span><strong>${attemptCount} 人</strong></div>
      </div>
      <div class="exam-detail-section">
        <h3>開放時間與評分設定</h3>
        <div style="font-size:13px;line-height:1.7">
          <div>開始時間：${esc(formatExamTime(exam.start))}</div>
          <div>結束時間：${esc(formatExamTime(exam.end))}</div>
          <div>專家複核門檻：${esc(modeLabel)}</div>
          <div>部分給分策略：編譯失敗（${aiCfg.allow_partial_on_compile_error !== false ? '允許' : '禁止'}）／測資未過（${aiCfg.allow_partial_on_test_fail !== false ? '允許' : '禁止'}），上限 ${esc(aiCfg.partial_score_cap_percent ?? 50)}%</div>
        </div>
      </div>
      <div class="exam-detail-section">
        <h3>完整考試說明／注意事項</h3>
        <div class="exam-detail-desc">${descText ? esc(descText) : '（未填寫說明）'}</div>
      </div>
      <div class="exam-detail-section">
        <h3>試卷題目與評分規準（僅教師可見完整資訊）</h3>
        ${questionsHtml}
      </div>
    `;
}

function renderStudentPreExamPreviewPane(preview) {
    const descText = String(preview.description ?? preview.desc ?? '').trim();
    const duration = Number.isFinite(Number(preview.duration_minutes)) && Number(preview.duration_minutes) > 0
        ? (preview.duration_minutes >= 60
            ? `${Math.floor(preview.duration_minutes / 60)} 小時${preview.duration_minutes % 60 ? ` ${preview.duration_minutes % 60} 分鐘` : ''}`
            : `${preview.duration_minutes} 分鐘`)
        : '未設定';
    const summaryList = Array.isArray(preview.questions_summary) && preview.questions_summary.length
        ? preview.questions_summary.map(q =>
            `<div class="exam-q-preview-item"><div class="exam-q-preview-head"><span>第 ${esc(q.index)} 題（題目內容於開考後開放檢視）</span><span>${esc(q.points)} 分</span></div></div>`
        ).join('')
        : '<p style="font-size:13px;color:#94a3b8">尚未設定題目配分。</p>';
    const rulesHtml = Array.isArray(preview.answering_rules) && preview.answering_rules.length
        ? `<ul class="exam-rule-chip-list">` + preview.answering_rules.map(r => `<li>${esc(r)}</li>`).join('') + `</ul>`
        : '';

    return `
      <div class="exam-preview-notice">
        以下為學生於<strong>考試開始前</strong>透過考前預覽看到的公開資訊：包含名稱、完整注意事項、開放時間、總題數、總配分與配分結構，<strong>不會提前洩漏題目標題、敘述、測資或隱藏評分規準</strong>。
      </div>
      <div class="exam-detail-grid">
        <div class="exam-detail-kpi"><span>總題數</span><strong>${esc(preview.question_count)} 題</strong></div>
        <div class="exam-detail-kpi"><span>總配分</span><strong>${esc(preview.total_points)} 分</strong></div>
        <div class="exam-detail-kpi"><span>測驗時長</span><strong>${esc(duration)}</strong></div>
        <div class="exam-detail-kpi"><span>開放時間</span><strong>${esc(formatExamTime(preview.start))}</strong></div>
      </div>
      <div class="exam-detail-section">
        <h3>考試說明與注意事項</h3>
        <div class="exam-detail-desc">${descText ? esc(descText) : '（本測驗未填寫額外考前說明）'}</div>
      </div>
      <div class="exam-detail-section">
        <h3>配分結構（不公開題目內容）</h3>
        ${summaryList}
      </div>
      <div class="exam-detail-section">
        <h3>作答規則提示</h3>
        ${rulesHtml}
      </div>
    `;
}

async function openExamDetailModal(examUuid, initialTab = 'teacher') {
    const exam = exams().find(e => e.uuid === examUuid);
    if (!exam) return;

    $('examDetailTitle').textContent = exam.title || '考試詳細資訊';
    $('examDetailSub').textContent = `UUID：${exam.uuid}`;
    $('modalEditExamLink').href = `/teacher/exam/create?uuid=${encodeURIComponent(exam.uuid)}`;
    $('examDetailTeacherPane').innerHTML = renderTeacherDetailPane(exam);
    $('examDetailPreviewPane').innerHTML = '<p style="font-size:13px;color:#94a3b8">載入學生考前預覽畫面中...</p>';

    switchDetailTab(initialTab);
    $('examDetailModal').classList.remove('hidden');

    try {
        const res = await Portal.request(`/exams/${encodeURIComponent(exam.uuid)}/preview`);
        $('examDetailPreviewPane').innerHTML = renderStudentPreExamPreviewPane(res.data);
    } catch (err) {
        $('examDetailPreviewPane').innerHTML = `<p style="color:#fca5a5;font-size:13px">載入考前預覽失敗：${esc(err.message)}</p>`;
    }
}

function closeExamDetailModal() {
    $('examDetailModal')?.classList.add('hidden');
}

async function deleteExamByUuid(examUuid) {
    const exam = exams().find(e => e.uuid === examUuid);
    if (!exam) return;

    const attemptCount = Number(exam.attempt_count || 0);
    const firstMsg = attemptCount > 0
        ? `確定要刪除考試「${exam.title}」嗎？\n\n注意：此考試已有 ${attemptCount} 位學生的作答與評分紀錄，刪除考試將同步清除這些考試作答紀錄（不會刪除題庫題目）。`
        : `確定要刪除考試「${exam.title}」嗎？此操作無法復原（題庫題目不會被刪除）。`;
    if (!window.confirm(firstMsg)) return;

    if (exam.status === 'published' || attemptCount > 0) {
        const secondMsg = `再次確認：確定永久刪除已發布考試「${exam.title}」嗎？`;
        if (!window.confirm(secondMsg)) return;
    }

    setStatus(`正在刪除考試「${exam.title}」...`);
    try {
        await Portal.request(`/exams/${encodeURIComponent(exam.uuid)}`, 'DELETE');
        setStatus(`已成功刪除考試「${exam.title}」`);
        await loadExams();
    } catch (err) {
        setStatus(`刪除考試失敗：${err.message}`, true);
    }
}

function render() {
    const kw = $('search').value.trim().toLowerCase();
    const filterVal = $('filter').value;

    const tbody = $('list');
    tbody.replaceChildren();

    const filtered = exams().filter(e => {
        const titleText = String(e.title || '').toLowerCase();
        const descText = String(e.description ?? e.desc ?? '').toLowerCase();
        if (kw && !titleText.includes(kw) && !descText.includes(kw)) return false;
        if (!filterVal) return true;
        if (filterVal === 'draft' || filterVal === 'published') return e.status === filterVal;
        return e.status === 'published' && ACG.getExamPhase(e) === filterVal;
    });

    if (!filtered.length) {
        tbody.innerHTML = '<tr><td colspan="5" class="exam-empty-row">沒有符合的考試</td></tr>';
        return;
    }

    for (const e of filtered) {
        const st = getExamStatusBadge(e);
        const totalPoints = getExamTotalPoints(e);
        const descText = String(e.description ?? e.desc ?? '').trim();

        const tr = document.createElement('tr');

        // 1. Title + description
        const tdTitle = document.createElement('td');
        tdTitle.className = 'exam-title-cell';
        const titleDiv = document.createElement('div');
        titleDiv.className = 'exam-title-main';
        titleDiv.textContent = e.title;
        tdTitle.append(titleDiv);
        if (descText) {
            const descDiv = document.createElement('div');
            descDiv.className = 'exam-title-desc';
            descDiv.textContent = descText;
            tdTitle.append(descDiv);
        }

        // 2. Question count / total score
        const tdCount = document.createElement('td');
        tdCount.className = 'exam-count-cell';
        tdCount.textContent = `${e.questions.length} 題 / ${totalPoints} 分`;

        // 3. Status badge
        const tdStatus = document.createElement('td');
        const badge = document.createElement('span');
        badge.className = `exam-status-badge ${st.cls}`;
        badge.textContent = st.label;
        tdStatus.append(badge);

        // 4. Time stack
        const tdTime = document.createElement('td');
        const stack = document.createElement('div');
        stack.className = 'exam-time-stack';
        const sLine = document.createElement('span');
        sLine.className = 'exam-time-line';
        sLine.textContent = `開始：${formatExamTime(e.start)}`;
        const eLine = document.createElement('span');
        eLine.className = 'exam-time-line';
        eLine.textContent = `結束：${formatExamTime(e.end)}`;
        stack.append(sLine, eLine);
        tdTime.append(stack);

        // 5. Actions: 詳細資訊 / 考前預覽 / 編輯 / (統計 & AI 評斷) / 刪除
        const tdActions = document.createElement('td');
        const actWrap = document.createElement('div');
        actWrap.className = 'exam-actions-cell';

        const detailBtn = document.createElement('button');
        detailBtn.type = 'button';
        detailBtn.className = 'btn secondary exam-action-btn';
        detailBtn.textContent = '詳細資訊';
        detailBtn.onclick = () => openExamDetailModal(e.uuid, 'teacher');
        actWrap.append(detailBtn);

        const previewBtn = document.createElement('button');
        previewBtn.type = 'button';
        previewBtn.className = 'btn secondary exam-action-btn';
        previewBtn.textContent = '考前預覽';
        previewBtn.onclick = () => openExamDetailModal(e.uuid, 'preview');
        actWrap.append(previewBtn);

        const editA = document.createElement('a');
        editA.className = 'btn exam-action-btn';
        editA.href = `/teacher/exam/create?uuid=${encodeURIComponent(e.uuid)}`;
        editA.textContent = e.status === 'draft' ? '編輯 / 發布' : '編輯';
        actWrap.append(editA);

        if (e.status === 'published') {
            const statA = document.createElement('a');
            statA.className = 'btn secondary exam-action-btn';
            statA.href = `/exam/statistics?exam=${encodeURIComponent(e.uuid)}`;
            statA.textContent = '成績統計';
            const aiA = document.createElement('a');
            aiA.className = 'btn secondary exam-action-btn';
            aiA.href = `/teacher/ai/review?exam=${encodeURIComponent(e.uuid)}`;
            aiA.textContent = 'AI 評斷';
            actWrap.append(statA, aiA);
        }

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'btn danger exam-action-btn';
        delBtn.textContent = '刪除';
        delBtn.onclick = () => deleteExamByUuid(e.uuid);
        actWrap.append(delBtn);

        tdActions.append(actWrap);
        tr.append(tdTitle, tdCount, tdStatus, tdTime, tdActions);
        tbody.append(tr);
    }
}

window.render = render;

document.querySelectorAll('[data-detail-tab]').forEach(btn => {
    btn.addEventListener('click', () => switchDetailTab(btn.dataset.detailTab));
});
$('closeExamDetailBtn')?.addEventListener('click', closeExamDetailModal);
$('modalCloseFooterBtn')?.addEventListener('click', closeExamDetailModal);
$('examDetailModal')?.addEventListener('click', (e) => {
    if (e.target === $('examDetailModal')) closeExamDetailModal();
});
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && $('examDetailModal') && !$('examDetailModal').classList.contains('hidden')) {
        closeExamDetailModal();
    }
});

async function loadExams() {
    const r = await Portal.request('/exams');
    serverExams = r.data || [];
    render();
}

(async () => {
    const u = ['teacher', 'admin'].includes(ACG.user()?.role)
        ? ACG.user()
        : await ACG.ensureSession(['teacher', 'admin']);
    if (!u) return;
    try {
        await loadExams();
    } catch (e) {
        setStatus(e.message, true);
    }
})();
