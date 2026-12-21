// /student/grades - Real student grades (Formal Exams + Question Bank Grades) with expandable code viewer
if (ACG.user()?.role !== 'student') {
    location.replace('/login');
}

const $ = id => document.getElementById(id);

let questionGrades = [];
let examGradeCards = []; // [{ exam, attempt }]
const expandedExams = new Set();
const expandedGrades = new Set();
const codeCache = new Map(); // gradeUuid -> { loaded, hasSubmission, code, language, createdAt }

const EXAM_STATUS_LABEL = {
    confirmed: { text: '已確認', cls: 'pill-full' },
    review: { text: '待教師複核', cls: 'pill-pending' },
    grading: { text: '評分中', cls: 'pill-pending' },
    queued: { text: '排隊評分中', cls: 'pill-pending' },
    failed: { text: '評分異常', cls: 'pill-fail' },
    draft: { text: '作答中', cls: 'pill-neutral' },
};

// tier color by score ratio: 100% -> green, 70%~99% -> orange, <70% -> red
function getScoreTierClass(score, maxScore = 100) {
    const s = Number(score);
    const m = Number(maxScore);
    if (!Number.isFinite(s) || !Number.isFinite(m) || m <= 0) return 'pill-neutral';
    const ratio = s / m;
    if (ratio >= 1) return 'pill-full';
    if (ratio >= 0.7) return 'pill-mid';
    return 'pill-low';
}

// resolve max score for a formal exam attempt
function getExamMaxScore(exam, attempt) {
    const resultMax = attempt?.result?.max;
    if (resultMax !== null && resultMax !== undefined && resultMax !== '') {
        const m = Number(resultMax);
        if (Number.isFinite(m)) return m;
    }
    return (exam?.questions || []).reduce((sum, q) => sum + Number(q?.points || 0), 0);
}

// resolve max score for a question bank grade (fallback 100 when omitted)
function getQuestionGradeMaxScore(g) {
    const raw = g?.max_score ?? g?.maxScore ?? g?.question_max_score ?? 100;
    const m = Number(raw);
    return Number.isFinite(m) ? m : 0;
}

// check whether a record has finite numeric score and positive maxScore
function isValidScoredItem(score, maxScore) {
    if (score === null || score === undefined || score === '') return false;
    if (maxScore === null || maxScore === undefined || maxScore === '') return false;
    const s = Number(score);
    const m = Number(maxScore);
    return Number.isFinite(s) && Number.isFinite(m) && m > 0;
}

// percentage-based pass check: (score / maxScore) * 100 >= 60 with maxScore > 0
function isPassingScore(score, maxScore) {
    if (!isValidScoredItem(score, maxScore)) return false;
    return (Number(score) / Number(maxScore)) * 100 >= 60;
}

// compute pass rate across confirmed formal exams + valid question bank grades (zero-division safe)
function calculatePassRateSummary(examCards, qGrades) {
    const validItems = [];

    for (const entry of (examCards || [])) {
        const attempt = entry?.attempt;
        const exam = entry?.exam;
        // exclude failed / review / grading / queued / draft attempts
        if (!attempt || attempt.status !== 'confirmed') continue;
        const maxScore = getExamMaxScore(exam, attempt);
        if (!isValidScoredItem(attempt.score, maxScore)) continue;
        validItems.push({ score: Number(attempt.score), maxScore });
    }

    for (const g of (qGrades || [])) {
        if (!g) continue;
        if (g.status && g.status !== 'confirmed') continue;
        const maxScore = getQuestionGradeMaxScore(g);
        if (!isValidScoredItem(g.score, maxScore)) continue;
        validItems.push({ score: Number(g.score), maxScore });
    }

    if (!validItems.length) {
        return { totalCount: 0, passedCount: 0, passRate: null };
    }

    const passedCount = validItems.filter(item => isPassingScore(item.score, item.maxScore)).length;
    const passRate = Math.round((passedCount / validItems.length) * 100);
    return { totalCount: validItems.length, passedCount, passRate };
}

function renderKpis() {
    $('kpiExams').textContent = String(examGradeCards.length);
    $('kpiGrades').textContent = String(questionGrades.length);

    const validQuestionScores = questionGrades
        .filter(g => g && (!g.status || g.status === 'confirmed') && isValidScoredItem(g.score, getQuestionGradeMaxScore(g)))
        .map(g => Number(g.score));

    if (!validQuestionScores.length) {
        $('kpiAvg').textContent = '—';
    } else {
        const total = validQuestionScores.reduce((sum, s) => sum + s, 0);
        const avg = Math.round((total / validQuestionScores.length) * 10) / 10;
        $('kpiAvg').textContent = `${avg} 分`;
    }

    const { passRate } = calculatePassRateSummary(examGradeCards, questionGrades);
    $('kpiPassRate').textContent = passRate === null ? '—' : `${passRate}%`;
}

function renderExamGrades() {
    const container = $('examGradesList');
    container.replaceChildren();
    $('examGradesCount').textContent = `共 ${examGradeCards.length} 場測驗紀錄`;

    if (!examGradeCards.length) {
        const div = document.createElement('div');
        div.className = 'empty-msg';
        div.textContent = '目前尚無已參加的正式測驗成績紀錄。';
        container.append(div);
        return;
    }

    for (const entry of examGradeCards) {
        const { exam, attempt } = entry;
        const maxScore = getExamMaxScore(exam, attempt);
        const stInfo = EXAM_STATUS_LABEL[attempt.status] || { text: attempt.status, cls: 'pill-neutral' };
        const isOpen = expandedExams.has(exam.uuid);

        const card = document.createElement('article');
        card.className = 'grade-card';

        const head = document.createElement('div');
        head.className = 'grade-head is-exam-head';

        const title = document.createElement('div');
        title.className = 'grade-title';
        title.textContent = exam.title;

        const times = document.createElement('div');
        times.className = 'grade-times';
        for (const lineText of [
            `開始：${ACG.formatLocalDateTime(exam.start)}`,
            `結束：${ACG.formatLocalDateTime(exam.end)}`,
            `更新：${ACG.formatLocalDateTime(attempt.updated_at)}`,
        ]) {
            const line = document.createElement('div');
            line.className = 'grade-time-line';
            line.textContent = lineText;
            times.append(line);
        }

        const right = document.createElement('div');
        right.className = 'grade-actions flex flex-wrap items-center gap-2';

        const statusPill = document.createElement('span');
        if (attempt.status === 'failed') {
            statusPill.className = 'score-pill pill-fail';
            statusPill.textContent = '評分異常';
        } else if (attempt.status === 'confirmed' && attempt.score !== null && attempt.score !== undefined) {
            statusPill.className = `score-pill ${getScoreTierClass(attempt.score, maxScore)}`;
            statusPill.textContent = `${attempt.score} / ${maxScore}`;
        } else {
            statusPill.className = `score-pill ${stInfo.cls}`;
            statusPill.textContent = stInfo.text;
        }

        const toggleBtn = document.createElement('button');
        toggleBtn.type = 'button';
        toggleBtn.className = 'btn secondary';
        toggleBtn.textContent = isOpen ? '隱藏細節' : '顯示細節';
        toggleBtn.onclick = () => {
            if (expandedExams.has(exam.uuid)) expandedExams.delete(exam.uuid);
            else expandedExams.add(exam.uuid);
            renderExamGrades();
        };

        const statLink = document.createElement('a');
        statLink.className = 'btn secondary';
        statLink.textContent = '完整統計頁';
        statLink.href = '/exam/statistics?exam=' + encodeURIComponent(exam.uuid);

        right.append(statusPill, toggleBtn, statLink);
        head.append(title, times, right);
        card.append(head);

        if (isOpen) {
            const detail = document.createElement('div');
            detail.className = 'detail-block';

            const qs = exam.questions || [];
            const items = Array.isArray(attempt.result?.items) ? attempt.result.items : [];
            const qCount = Math.max(qs.length, items.length, Object.keys(attempt.answers || {}).length);

            for (let i = 0; i < qCount; i++) {
                const q = qs[i];
                const item = items[i];
                const subCard = document.createElement('div');
                subCard.className = 'sub-q-card';

                const qHead = document.createElement('div');
                qHead.className = 'flex flex-wrap items-center justify-between gap-2 mb-2';

                const qMax = Number(item?.max_points ?? q?.points ?? 0);
                const qTitle = document.createElement('strong');
                qTitle.className = 'text-sm text-indigo-200';
                qTitle.textContent = `Q${i + 1}. ${item?.title || q?.title || `第 ${i + 1} 題`}`;
                qHead.append(qTitle);

                // support sanitized student result (item.score) as well as fallback
                const qScoreVal = item?.score !== undefined && item?.score !== null ? Number(item.score) : null;
                if (qScoreVal !== null && Number.isFinite(qScoreVal)) {
                    const qScore = document.createElement('span');
                    qScore.className = `score-pill ${getScoreTierClass(qScoreVal, qMax)}`;
                    qScore.style.fontSize = '12.5px';
                    qScore.style.padding = '2px 10px';
                    qScore.textContent = `${qScoreVal} / ${qMax}`;
                    qHead.append(qScore);
                }
                subCard.append(qHead);

                const suggestionsText = String(item?.improvement_suggestions || '').trim();
                if (suggestionsText) {
                    const fb = document.createElement('div');
                    fb.className = 'comment-box';
                    const lbl = document.createElement('strong');
                    lbl.style.display = 'block';
                    lbl.style.marginBottom = '4px';
                    lbl.textContent = 'AI 程式碼修改建議';
                    const body = document.createElement('span');
                    body.textContent = suggestionsText;
                    fb.append(lbl, body);
                    subCard.append(fb);
                }

                // submitted code with shared Monaco-styled C/C++ syntax highlighting
                const code = attempt.answers?.[i] ?? '';
                subCard.append(ACGCode.createViewer(code, {
                    language: 'C/C++',
                    emptyText: '（本題未作答）',
                    maxHeight: '360px',
                }));

                detail.append(subCard);
            }

            card.append(detail);
        }

        container.append(card);
    }
}

async function fetchGradeSubmission(gradeUuid) {
    codeCache.set(gradeUuid, { loading: true });
    renderQuestionGrades();
    try {
        const res = await Portal.request('/grades/' + encodeURIComponent(gradeUuid) + '/submission');
        codeCache.set(gradeUuid, {
            loading: false,
            hasSubmission: Boolean(res.has_submission),
            code: res.data?.code ?? '',
            language: res.data?.language ?? 'C/C++',
            createdAt: res.data?.created_at ?? null,
        });
    } catch (err) {
        codeCache.set(gradeUuid, {
            loading: false,
            error: err.message,
        });
    }
    renderQuestionGrades();
}

async function toggleGradeCode(gradeUuid) {
    if (expandedGrades.has(gradeUuid)) {
        expandedGrades.delete(gradeUuid);
        renderQuestionGrades();
        return;
    }

    expandedGrades.add(gradeUuid);
    renderQuestionGrades();

    if (!codeCache.has(gradeUuid)) {
        await fetchGradeSubmission(gradeUuid);
    }
}

function renderQuestionGrades() {
    const container = $('questionGradesList');
    container.replaceChildren();

    const kw = $('gradeSearch').value.trim().toLowerCase();
    const filtered = questionGrades.filter(g => {
        if (!kw) return true;
        return `${g.question_title || ''} ${g.comment || ''}`.toLowerCase().includes(kw);
    });

    $('questionGradesCount').textContent = `顯示 ${filtered.length} / 共 ${questionGrades.length} 筆`;

    if (!filtered.length) {
        const div = document.createElement('div');
        div.className = 'empty-msg';
        div.textContent = questionGrades.length
            ? '沒有符合搜尋條件的成績紀錄。'
            : '目前尚無題庫或作業成績紀錄。';
        container.append(div);
        return;
    }

    for (const g of filtered) {
        const isOpen = expandedGrades.has(g.uuid);

        const card = document.createElement('article');
        card.className = 'grade-card';

        const head = document.createElement('div');
        head.className = 'grade-head is-question-head';

        const title = document.createElement('div');
        title.className = 'grade-title';
        title.textContent = g.question_title || `題目 (${g.question_uuid.slice(0, 8)})`;

        const times = document.createElement('div');
        times.className = 'grade-times';
        const createdLine = document.createElement('div');
        createdLine.className = 'grade-time-line';
        createdLine.textContent = `登錄：${ACG.formatLocalDateTime(g.created_at)}`;
        const updatedLine = document.createElement('div');
        updatedLine.className = 'grade-time-line';
        updatedLine.textContent = `更新：${ACG.formatLocalDateTime(g.updated_at || g.created_at)}`;
        times.append(createdLine, updatedLine);

        const right = document.createElement('div');
        right.className = 'grade-actions flex flex-wrap items-center gap-2';

        const maxScore = getQuestionGradeMaxScore(g);
        const pill = document.createElement('span');
        pill.className = `score-pill ${getScoreTierClass(g.score, maxScore)}`;
        pill.textContent = maxScore > 0 ? `${g.score} / ${maxScore}` : `${g.score}`;

        const codeBtn = document.createElement('button');
        codeBtn.type = 'button';
        codeBtn.className = 'btn secondary';
        codeBtn.textContent = isOpen ? '收合提交程式碼' : '檢視提交程式碼';
        codeBtn.onclick = () => toggleGradeCode(g.uuid);

        right.append(pill, codeBtn);
        head.append(title, times, right);
        card.append(head);

        if (g.comment && g.comment.trim()) {
            const comment = document.createElement('div');
            comment.className = 'comment-box';
            comment.textContent = `評語：${g.comment}`;
            card.append(comment);
        }

        if (isOpen) {
            const cached = codeCache.get(g.uuid);
            if (!cached || cached.loading) {
                const pre = document.createElement('pre');
                pre.className = 'code-viewer';
                pre.textContent = '載入提交程式碼中...';
                card.append(pre);
            } else if (cached.error) {
                const pre = document.createElement('pre');
                pre.className = 'code-viewer';
                pre.textContent = `無法載入程式碼：${cached.error}`;
                card.append(pre);
            } else if (!cached.hasSubmission) {
                const pre = document.createElement('pre');
                pre.className = 'code-viewer';
                pre.textContent = '（無程式提交紀錄，此筆可能為教師手動補登成績）';
                card.append(pre);
            } else {
                card.append(ACGCode.createViewer(cached.code || '', {
                    language: cached.language || 'C/C++',
                    emptyText: '（提交內容為空）',
                    maxHeight: '360px',
                }));
            }
        }

        container.append(card);
    }
}

async function loadAllGrades() {
    $('statusMsg').textContent = '載入最新成績中...';
    codeCache.clear();
    try {
        const [gradesRes, examsRes] = await Promise.all([
            Portal.request('/grades'),
            Portal.request('/exams'),
        ]);

        questionGrades = Array.isArray(gradesRes.data) ? gradesRes.data : [];
        const publishedExams = Array.isArray(examsRes.data) ? examsRes.data : [];

        // fetch student's own attempt for each published exam in parallel
        const examResultsSettled = await Promise.allSettled(
            publishedExams.map(async (ex) => {
                const r = await Portal.request('/exams/' + encodeURIComponent(ex.uuid) + '/results');
                const myAttempt = Array.isArray(r.data) ? r.data[0] : null;
                return myAttempt ? { exam: ex, attempt: myAttempt } : null;
            })
        );

        examGradeCards = examResultsSettled
            .filter(s => s.status === 'fulfilled' && s.value)
            .map(s => s.value);

        renderKpis();
        renderExamGrades();
        renderQuestionGrades();
        // Keep any user-expanded grade code panels open & reload their latest submission code
        for (const openGradeUuid of expandedGrades) {
            if (questionGrades.some(g => g.uuid === openGradeUuid) && !codeCache.has(openGradeUuid)) {
                fetchGradeSubmission(openGradeUuid);
            }
        }
        $('statusMsg').textContent = `已同步最新成績（${ACG.formatLocalDateTime(new Date())}）`;
    } catch (e) {
        $('statusMsg').textContent = `成績載入失敗：${e.message}`;
    }
}

$('gradeSearch').addEventListener('input', renderQuestionGrades);
$('refreshBtn').addEventListener('click', loadAllGrades);

loadAllGrades();
