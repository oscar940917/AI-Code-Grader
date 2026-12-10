const $ = id => document.getElementById(id);
const esc = ACG.esc;
let exams = [];
let currentExam = null;
let attemptRecords = [];
let seq = 0;
let batchBusy = false;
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

function pr(a, p) {
    if (!a.length) return NaN;
    const i = (a.length - 1) * p;
    const j = Math.floor(i);
    return a[j] + (a[Math.min(j + 1, a.length - 1)] - a[j]) * (i - j);
}

function metric(n, v) {
    return `<div class="metric"><small>${n}</small><strong>${v}</strong></div>`;
}

// update one student's attempt record in place without wiping other students' data
function upsertAttemptRecord(userUuid, nextRecord) {
    const idx = attemptRecords.findIndex(r => r.user_uuid === userUuid);
    if (idx >= 0) {
        attemptRecords[idx] = nextRecord;
    } else {
        attemptRecords.push(nextRecord);
    }
}

// isolated single-student regrade request (keeps partial model scores even on HTTP 502)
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

        const errMsg = payload?.message || payload?.error || ('重新評分失敗 (HTTP ' + res.status + ')');
        if (payload?.data) {
            // backend saved partial AI result + failed_models; preserve it in UI
            upsertAttemptRecord(userUuid, { ...payload.data, _error: errMsg });
        } else if (existing) {
            upsertAttemptRecord(userUuid, { ...existing, status: 'failed', _error: errMsg });
        }
        drawCurrentExam();
        throw new Error(errMsg);
    } catch (err) {
        const latest = attemptRecords.find(r => r.user_uuid === userUuid);
        if (latest && latest.status === 'grading') {
            upsertAttemptRecord(userUuid, {
                ...latest,
                status: 'failed',
                _error: err.message || '重新評分失敗'
            });
            drawCurrentExam();
        }
        throw err;
    } finally {
        retryingUsers.delete(userUuid);
        drawCurrentExam();
    }
}

// render currentExam + attemptRecords from local state
function drawCurrentExam() {
    $('stats').replaceChildren();
    $('rows').replaceChildren();

    const e = currentExam;
    if (!e) {
        $('status').textContent = '尚無已發布考試';
        if ($('regradeAll')) $('regradeAll').disabled = true;
        return;
    }

    const data = attemptRecords;
    const max = e.questions.reduce((s, q) => s + Number(q.points), 0);
    const a = data
        .filter(x => x.status === 'confirmed' && x.score != null)
        .map(x => Number(x.score))
        .filter(Number.isFinite)
        .sort((x, y) => x - y);
    const mean = a.length ? a.reduce((s, v) => s + v, 0) / a.length : NaN;
    const sd = Math.sqrt(a.reduce((s, v) => s + (v - mean) ** 2, 0) / a.length);
    const pending = data.filter(x => x.status === 'review').length;
    const failed = data.filter(x => x.status === 'failed').length;
    const bar = (n, total) => `<div class="track"><span style="width:${total ? 100 * n / total : 0}%"></span></div>`;

    if ($('regradeAll')) {
        const regradableCount = data.filter(r => r.status !== 'draft').length;
        $('regradeAll').disabled = batchBusy || !regradableCount;
    }

    if (!reviewOnly) {
        $('stats').innerHTML = `<section><h2>${esc(e.title)}</h2><p>滿分 ${max} 分 · 自動雙 AI 評分 · 已確認 ${a.length}/${data.length} 筆作答</p><a class="btn" href="/teacher/expert/review?exam=${encodeURIComponent(e.uuid)}">查看待複核 (${pending})</a></section><div class="metrics">${metric('平均分數', f(mean))}${metric('標準差', f(sd))}${metric('最高分', f(a.at(-1)))}${[['頂標 PR88', .88], ['前標 PR75', .75], ['均標 PR50', .5], ['後標 PR25', .25], ['底標 PR12', .12]].map(([n, p]) => metric(n, f(pr(a, p)))).join('')}</div><section><h2>班級成績分布</h2>${Array.from({ length: 5 }, (_, i) => { const l = i * max / 5, h = (i + 1) * max / 5, n = a.filter(v => v >= l && (i === 4 ? v <= h : v < h)).length; return `<div class="spread"><small>${f(l)}–${f(h)} 分</small><span>${n} 人</span></div>${bar(n, a.length)}`; }).join('')}<small>區間不重複計數，最後一組包含滿分。僅統計已確認成績。</small></section><section><h2>評分處理進度</h2>${bar(a.length, data.length)}<p>已確認 ${a.length} · 待複核 ${pending} · 評分失敗 ${failed} · 其他 ${data.length - a.length - pending - failed}</p></section>`;
    }

    const list = reviewOnly ? data.filter(r => r.status === 'review' || r.status === 'failed') : data;
    for (const r of list) {
        const section = document.createElement('section');
        section.innerHTML = `<h2>${esc(r.username)} · ${labels[r.status] || esc(r.status)}</h2><p>最終成績：${r.score == null ? '待確認' : esc(r.score)} / ${max}</p>`;

        const result = r.result || {};
        // show partial AI scores & specific failed model info whenever an attempt failed
        if (r.status === 'failed') {
            const errText = r._error || result.error || 'AI 評分異常，請點擊單筆重試';
            const errP = document.createElement('p');
            errP.style.color = '#f87171';
            errP.textContent = errText;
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

            const retryBtn = document.createElement('button');
            retryBtn.type = 'button';
            retryBtn.textContent = retryingUsers.has(r.user_uuid) ? '重試中...' : '單筆重試';
            retryBtn.disabled = batchBusy || retryingUsers.has(r.user_uuid);
            retryBtn.onclick = async () => {
                $('status').textContent = `正在重試 ${r.username} 的評分...`;
                try {
                    await regradeSingleStudent(e.uuid, r.user_uuid);
                    $('status').textContent = `${r.username} 單筆重試成功（${new Date().toLocaleTimeString()}）`;
                } catch (err) {
                    $('status').textContent = `${r.username} 重試失敗：${err.message}`;
                }
            };
            section.append(retryBtn);
        }

        if (reviewOnly && r.status === 'review') {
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

        $('rows').append(section);
    }

    if (!list.length) {
        $('rows').textContent = reviewOnly ? '目前沒有待複核或評分失敗的作答' : '尚無作答紀錄';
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

// batch regrade all submitted attempts using Promise.allSettled for strict error isolation
async function regradeAllStudents() {
    if (batchBusy || !currentExam) return;
    const targets = attemptRecords.filter(r => r.status !== 'draft');
    if (!targets.length) return alert('沒有可重新評分的已繳交作答');
    if (!confirm(`確定要對 ${targets.length} 位學生執行全部重新評分？`)) return;

    batchBusy = true;
    drawCurrentExam();
    $('status').textContent = `正在對 ${targets.length} 筆作答執行重新評分...`;

    try {
        const settled = await Promise.allSettled(
            targets.map(r => regradeSingleStudent(currentExam.uuid, r.user_uuid))
        );
        const okCount = settled.filter(s => s.status === 'fulfilled').length;
        const failCount = settled.length - okCount;
        $('status').textContent = failCount
            ? `批次重評完成：成功 ${okCount} 筆，失敗 ${failCount} 筆（失敗項目可單筆重試）`
            : `批次重評完成：全部 ${okCount} 筆皆成功（${new Date().toLocaleTimeString()}）`;
    } finally {
        batchBusy = false;
        drawCurrentExam();
    }
}

$('refresh').onclick = render;
$('exams').onchange = render;
if ($('regradeAll')) {
    $('regradeAll').onclick = regradeAllStudents;
}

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
