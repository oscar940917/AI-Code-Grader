// /exam/statistics - Clean structured grade report (never dumps raw JSON to students)
const $ = id => document.getElementById(id);
const teacher = ACG.user()?.role === 'teacher';
let exams = [];

const STATUS_META = {
    draft: { label: '作答中', badgeCls: 'badge-pending' },
    queued: { label: '等待評分', badgeCls: 'badge-pending' },
    grading: { label: '評分中', badgeCls: 'badge-pending' },
    failed: { label: '評分異常', badgeCls: 'badge-failed' },
    review: { label: '待教師複核', badgeCls: 'badge-pending' },
    confirmed: { label: '已確認', badgeCls: 'badge-confirmed' },
};

function getScoreTier(score, maxScore) {
    const s = Number(score);
    const m = Number(maxScore);
    if (!Number.isFinite(s) || !Number.isFinite(m) || m <= 0) return 'pending';
    const ratio = s / m;
    if (ratio >= 1) return 'full';
    if (ratio >= 0.7) return 'mid';
    return 'low';
}

function renderStudentCard(record, exam, maxScore) {
    const st = STATUS_META[record.status] || { label: record.status || '未知', badgeCls: 'badge-pending' };
    const isConfirmed = record.status === 'confirmed' && record.score !== null && record.score !== undefined;
    const tier = isConfirmed ? getScoreTier(record.score, maxScore) : 'pending';
    const pct = isConfirmed && maxScore > 0
        ? Math.min(100, Math.max(0, (Number(record.score) / maxScore) * 100))
        : 0;

    const card = document.createElement('article');
    card.className = 'report-card';

    // Header: student name + status badge
    const header = document.createElement('div');
    header.className = 'report-header';

    const left = document.createElement('div');
    const h2 = document.createElement('h2');
    h2.className = 'report-student';
    h2.textContent = record.username || '我的成績';

    const meta = document.createElement('p');
    meta.className = 'report-meta';
    meta.textContent = `測驗：${exam.title} · 更新時間：${ACG.formatLocalDateTime(record.updated_at)}`;
    left.append(h2, meta);

    const badge = document.createElement('span');
    badge.className = `report-badge ${st.badgeCls}`;
    badge.textContent = st.label;

    header.append(left, badge);
    card.append(header);

    // Total score banner
    const banner = document.createElement('div');
    banner.className = 'report-total-banner';

    const totalLbl = document.createElement('span');
    totalLbl.className = 'report-total-label';
    totalLbl.textContent = '最終成績';

    const totalVal = document.createElement('strong');
    totalVal.className = `report-total-value is-${tier}`;
    totalVal.textContent = isConfirmed
        ? `${record.score} / ${maxScore}`
        : (record.status === 'failed' ? '評分異常' : `${st.label}`);

    banner.append(totalLbl, totalVal);

    if (isConfirmed) {
        const prog = document.createElement('div');
        prog.className = 'report-progress';
        const bar = document.createElement('div');
        bar.className = `report-progress-bar is-${tier}`;
        bar.style.width = `${pct}%`;
        prog.append(bar);
        banner.append(prog);
    }
    card.append(banner);

    // Per-question structured items (sanitized server response; never raw JSON)
    const items = Array.isArray(record.result?.items) ? record.result.items : [];
    const questions = Array.isArray(exam.questions) ? exam.questions : [];
    const qCount = Math.max(items.length, questions.length);

    if (isConfirmed && qCount > 0) {
        const qList = document.createElement('div');
        qList.className = 'report-questions';

        for (let i = 0; i < qCount; i++) {
            const item = items[i] || null;
            const q = questions[i] || null;
            const qMax = Number(item?.max_points ?? q?.points ?? 0);
            const qScore = item?.score !== undefined && item?.score !== null ? Number(item.score) : null;
            const qTier = qScore !== null ? getScoreTier(qScore, qMax) : 'pending';

            const qCard = document.createElement('div');
            qCard.className = 'report-q-item';

            const qHead = document.createElement('div');
            qHead.className = 'report-q-head';

            const qTitle = document.createElement('div');
            qTitle.className = 'report-q-title';
            qTitle.textContent = `第 ${i + 1} 題 · ${item?.title || q?.title || '未命名題目'}`;
            qHead.append(qTitle);

            if (qScore !== null && Number.isFinite(qScore)) {
                const pill = document.createElement('span');
                pill.className = `report-badge tier-${qTier}`;
                pill.textContent = `${qScore} / ${qMax}`;
                qHead.append(pill);
            }
            qCard.append(qHead);

            if (item?.feedback && String(item.feedback).trim()) {
                const fb = document.createElement('div');
                fb.className = 'report-q-feedback';
                fb.textContent = String(item.feedback).trim();
                qCard.append(fb);
            }

            const code = record.answers?.[i];
            if (typeof code === 'string') {
                const details = document.createElement('details');
                details.className = 'report-code-details';
                const sum = document.createElement('summary');
                sum.textContent = '檢視我提交的程式碼';
                const viewer = ACGCode.createViewer(code, {
                    language: 'C/C++',
                    emptyText: '（本題未作答）',
                    maxHeight: '320px',
                });
                details.append(sum, viewer);
                qCard.append(details);
            }

            qList.append(qCard);
        }

        card.append(qList);
    } else if (!isConfirmed) {
        const note = document.createElement('p');
        note.className = 'report-meta';
        note.style.marginTop = '14px';
        note.textContent = record.status === 'failed'
            ? '本場測驗評分發生異常，請靜候教師處理後重新查看。'
            : '成績尚未最終確認，確認後將在此顯示各題得分與回饋。';
        card.append(note);
    }

    return card;
}

async function render() {
    try {
        const examUuid = $('exams').value;
        const exam = exams.find(x => x.uuid === examUuid);
        if (!exam) return;

        const { data } = await Portal.request('/exams/' + encodeURIComponent(examUuid) + '/results');
        const maxScore = (exam.questions || []).reduce((s, q) => s + Number(q.points || 0), 0);

        $('rows').replaceChildren();
        if (!data || !data.length) {
            const empty = document.createElement('div');
            empty.className = 'report-empty';
            empty.textContent = '目前尚未有這場測驗的作答或成績紀錄。';
            $('rows').append(empty);
        } else {
            for (const record of data) {
                $('rows').append(renderStudentCard(record, exam, maxScore));
            }
        }
        $('status').textContent = '最後更新：' + ACG.formatLocalDateTime(new Date());
    } catch (e) {
        $('status').textContent = e.message;
    }
}

$('refresh').onclick = render;
$('exams').onchange = () => {
    const url = new URL(location.href);
    url.searchParams.set('exam', $('exams').value);
    history.replaceState(null, '', url.pathname + url.search);
    render();
};

Portal.request('/exams')
    .then(r => {
        exams = (r.data || []).filter(e => e.status === 'published');
        $('exams').replaceChildren();
        if (!exams.length) {
            $('exams').add(new Option('尚無已發布測驗', ''));
            $('status').textContent = '目前沒有可查詢的測驗。';
            return;
        }
        for (const e of exams) {
            $('exams').add(new Option(e.title, e.uuid));
        }
        const examUuid = new URLSearchParams(location.search).get('exam');
        if (examUuid && exams.some(e => e.uuid === examUuid)) {
            $('exams').value = examUuid;
        }
        render();
        setInterval(() => {
            if (!teacher) render();
        }, 15000);
    })
    .catch(e => {
        $('status').textContent = e.message;
    });
