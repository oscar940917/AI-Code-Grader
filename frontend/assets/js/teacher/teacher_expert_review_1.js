const $ = id => document.getElementById(id);
const esc = ACG.esc;
let exams = [];
let currentExam = null;
let attemptRecords = [];
let seq = 0;
const retryingUsers = new Set();

const reviewOnly = location.pathname.replace(/\/+$/, '') === '/teacher/expert/review';
const labels = {
    draft: '作答中',
    queued: '等待評分',
    grading: '評分中',
    failed: '評分失敗',
    review: '待專家複核',
    confirmed: '已確認'
};
const f = n => Number.isFinite(n) ? Number(n.toFixed(2)).toString() : '—';

function metric(n, v) {
    return `<div class="metric"><small>${n}</small><strong>${v}</strong></div>`;
}

function upsertAttemptRecord(userUuid, nextRecord) {
    const idx = attemptRecords.findIndex(r => r.user_uuid === userUuid);
    if (idx >= 0) {
        attemptRecords[idx] = nextRecord;
    } else {
        attemptRecords.push(nextRecord);
    }
}

// isolated single-student retry using /regrade/:userUuid so partial results & errors stay visible
async function regradeSingleStudent(examUuid, userUuid) {
    const existing = attemptRecords.find(r => r.user_uuid === userUuid);
    if (existing) {
        upsertAttemptRecord(userUuid, { ...existing, status: 'grading', _error: null });
        drawCurrentExam();
    }

    retryingUsers.add(userUuid);
    try {
        const res = await fetch(
            '/api/v1/exams/' + encodeURIComponent(examUuid) + '/regrade/' + encodeURIComponent(userUuid),
            { method: 'POST', credentials: 'include' }
        );
        let payload = null;
        try {
            payload = await res.json();
        } catch {
            payload = null;
        }

        if (res.ok && payload?.success && payload.data) {
            upsertAttemptRecord(userUuid, { ...payload.data, _error: null });
            drawCurrentExam();
            return { ok: true, userUuid };
        }

        const errMsg = payload?.message || payload?.error || ('重試失敗 (HTTP ' + res.status + ')');
        if (payload?.data) {
            upsertAttemptRecord(userUuid, { ...payload.data, _error: errMsg });
        } else if (existing) {
            upsertAttemptRecord(userUuid, { ...existing, status: 'failed', _error: errMsg });
        }
        drawCurrentExam();
        throw new Error(errMsg);
    } catch (err) {
        const latest = attemptRecords.find(r => r.user_uuid === userUuid);
        if (latest && latest.status === 'grading') {
            upsertAttemptRecord(userUuid, { ...latest, status: 'failed', _error: err.message || '重試失敗' });
            drawCurrentExam();
        }
        throw err;
    } finally {
        retryingUsers.delete(userUuid);
        drawCurrentExam();
    }
}

function drawCurrentExam() {
    $('stats').replaceChildren();
    $('rows').replaceChildren();

    const e = currentExam;
    if (!e) {
        $('status').textContent = '尚無已發布考試';
        return;
    }

    const max = e.questions.reduce((s, q) => s + Number(q.points), 0);
    const list = reviewOnly
        ? attemptRecords.filter(r => r.status === 'review' || r.status === 'failed' || r.status === 'grading')
        : attemptRecords;

    for (const r of list) {
        const section = document.createElement('section');
        section.innerHTML = `<h2>${esc(r.username)} · ${labels[r.status] || esc(r.status)}</h2><p>最終成績：${r.score == null ? '待確認' : esc(r.score)} / ${max}</p>`;

        const result = r.result || {};
        if (r.status === 'review') {
            section.innerHTML += `<div class="metrics">${metric('GPT', f(Number(result.gpt)))}${metric('Gemini', f(Number(result.gemini)))}${metric('差距', f(Number(result.diff)))}</div>`;
            const pre = document.createElement('pre');
            pre.textContent = Object.entries(r.answers || {}).map(([i, c]) => '第 ' + (+i + 1) + ' 題\n' + c).join('\n\n');

            const details = document.createElement('details');
            const summary = document.createElement('summary');
            summary.textContent = '雙 AI 評分細節';
            const raw = document.createElement('pre');
            raw.textContent = JSON.stringify(result, null, 2);
            details.append(summary, raw);
            section.append(pre, details);

            const input = document.createElement('input');
            input.type = 'number';
            input.min = 0;
            input.max = max;
            input.step = 'any';
            input.value = (Number(result.gpt) + Number(result.gemini)) / 2;

            const b = document.createElement('button');
            b.type = 'button';
            b.textContent = '確認複核分數';
            b.onclick = async () => {
                if (input.value === '' || !input.checkValidity()) return alert('請輸入有效分數');
                b.disabled = true;
                try {
                    await Portal.request(
                        '/exams/' + encodeURIComponent(e.uuid) + '/review/' + encodeURIComponent(r.user_uuid),
                        'POST',
                        { score: Number(input.value) }
                    );
                    render();
                } catch (err) {
                    alert(err.message);
                    b.disabled = false;
                }
            };
            section.append(input, b);
        }

        if (r.status === 'failed') {
            const errP = document.createElement('p');
            errP.style.color = '#f87171';
            errP.textContent = r._error || result.error || '雙 AI 評分失敗';
            section.append(errP);

            if (result.gpt != null || result.gemini != null || Array.isArray(result.errors) && result.errors.length) {
                const metricsDiv = document.createElement('div');
                metricsDiv.className = 'metrics';
                metricsDiv.innerHTML =
                    metric('GPT', result.gpt != null ? f(Number(result.gpt)) : '失敗')
                    + metric('Gemini', result.gemini != null ? f(Number(result.gemini)) : '失敗');
                section.append(metricsDiv);

                const details = document.createElement('details');
                const summary = document.createElement('summary');
                summary.textContent = '查看錯誤詳情與已保留的模型結果';
                const raw = document.createElement('pre');
                raw.textContent = JSON.stringify(result, null, 2);
                details.append(summary, raw);
                section.append(details);
            }

            const b = document.createElement('button');
            b.type = 'button';
            b.textContent = retryingUsers.has(r.user_uuid) ? '重試中...' : '單筆重試';
            b.disabled = retryingUsers.has(r.user_uuid);
            b.onclick = async () => {
                $('status').textContent = `正在重試 ${r.username} 的評分...`;
                try {
                    await regradeSingleStudent(e.uuid, r.user_uuid);
                    $('status').textContent = `${r.username} 單筆重試成功`;
                } catch (err) {
                    $('status').textContent = `${r.username} 重試失敗：${err.message}`;
                }
            };
            section.append(b);
        }

        $('rows').append(section);
    }

    if (!list.length) {
        $('rows').textContent = '目前沒有待複核或評分失敗的作答';
    }
}

async function render() {
    const token = ++seq;
    currentExam = exams.find(x => String(x.uuid) === $('exams').value) || null;
    attemptRecords = [];
    if (!currentExam) {
        drawCurrentExam();
        return;
    }
    try {
        const { data } = await Portal.request('/exams/' + encodeURIComponent(currentExam.uuid) + '/results');
        if (token !== seq) return;
        attemptRecords = data || [];
        drawCurrentExam();
        $('status').textContent = '更新時間：' + new Date().toLocaleTimeString();
    } catch (err) {
        if (token === seq) $('status').textContent = err.message;
    }
}

$('refresh').onclick = render;
$('exams').onchange = render;

if (ACG.user()?.role !== 'teacher') {
    location.replace('/login');
} else {
    Portal.request('/exams')
        .then(r => {
            exams = r.data.filter(e => e.status === 'published');
            for (const e of exams) {
                $('exams').add(new Option(e.title, e.uuid));
            }
            const examUuid = new URLSearchParams(location.search).get('exam');
            if (exams.some(e => String(e.uuid) === examUuid)) {
                $('exams').value = examUuid;
            }
            render();
        })
        .catch(e => {
            $('status').textContent = e.message;
        });
}
