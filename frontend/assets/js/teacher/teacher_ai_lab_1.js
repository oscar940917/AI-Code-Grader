if (ACG.user()?.role !== 'teacher') {
    location.replace('/login');
}
const $ = id => document.getElementById(id);
let submissions = [];
let results = [];
let busy = false;
let stopped = false;

async function py(path, body) {
    const r = await fetch('/api/grading/' + path, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(65000)
    });
    const d = await r.json();
    if (!r.ok) throw Error(typeof d.detail === 'string' ? d.detail : 'API 失敗');
    return d;
}

$('load').onclick = async () => {
    try {
        const d = await Portal.request('/submissions');
        submissions = d.data;
        $('question').replaceChildren(new Option('全部題目', ''));
        for (const [qUuid, title] of new Map(submissions.map(s => [s.question_uuid, s.question_title]))) {
            $('question').add(new Option(title, qUuid));
        }
        $('status').textContent = '已載入 ' + submissions.length + ' 筆';
    } catch (e) {
        $('status').textContent = e.message;
    }
};

function draw() {
    $('rows').replaceChildren();
    for (const r of results) {
        const tr = document.createElement('tr');
        for (const v of [r.uuid, r.round, r.model, r.score ?? '—', r.ms, r.error || '成功']) {
            const td = document.createElement('td');
            td.textContent = v;
            tr.append(td);
        }
        tr.onclick = () => {
            $('detail').textContent = JSON.stringify(r.detail, null, 2);
        };
        $('rows').append(tr);
    }

    const ok = results.filter(r => r.score != null);
    const groups = new Map();
    for (const r of ok) {
        const k = r.uuid + ' ' + r.model;
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(r.score);
    }

    const gaps = [];
    for (const r of ok.filter(r => r.model === 'GPT')) {
        const other = ok.find(x => x.uuid === r.uuid && x.round === r.round && x.model === 'Gemini');
        if (other) gaps.push(Math.abs(r.score - other.score));
    }

    $('stats').textContent = `成功 ${ok.length}/${results.length}；平均雙模型差距 ${gaps.length ? (gaps.reduce((a, b) => a + b, 0) / gaps.length).toFixed(2) : '無'}；`
        + [...groups].map(([k, v]) => {
            const m = v.reduce((a, b) => a + b, 0) / v.length;
            return `${k}: 平均 ${m.toFixed(2)}, 標準差 ${Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length).toFixed(2)}`;
        }).join('；');
}

$('start').onclick = async () => {
    if (busy) return;
    const list = submissions.filter(s => !$('question').value || String(s.question_uuid) === $('question').value);
    const n = Number($('rounds').value);
    const models = $('model').value === 'both' ? ['GPT', 'Gemini'] : [$('model').value === 'gpt' ? 'GPT' : 'Gemini'];

    if (!list.length || !Number.isInteger(n) || n < 1 || n > 5) {
        return alert('請載入提交並設定 1–5 次');
    }
    const count = list.length * n * models.length;
    if (count > 100) return alert('單次最多 100 次 API 呼叫，請縮小範圍');
    if (!confirm(`將呼叫最多 ${count} 次 AI API，可能收費。繼續？`)) return;

    busy = true;
    stopped = false;
    results = [];
    draw();
    $('start').disabled = $('load').disabled = true;

    try {
        outer: for (const s of list) {
            for (let round = 1; round <= n; round++) {
                for (const model of models) {
                    if (stopped) break outer;
                    const t = performance.now();
                    const r = { uuid: s.uuid, round, model };
                    try {
                        const { data: sub } = await Portal.request('/submissions/' + encodeURIComponent(s.uuid));
                        const q = await Portal.question(s.question_uuid);
                        const g = typeof q.grades === 'string' ? JSON.parse(q.grades) : q.grades;
                        const rubrics = g.rules.map(x => {
                            const m = x.match(/^(.*)[：:]\s*(\d+)\s*分\s*$/);
                            if (!m) throw Error('規準格式不符');
                            return { name: m[1], max_score: Number(m[2]) };
                        });
                        const d = model === 'GPT'
                            ? await py('rubric-evaluate', {
                                problem_title: q.title + '\n' + q.description,
                                student_code: sub.code,
                                rubrics
                            })
                            : (await Portal.request('/submissions/' + encodeURIComponent(s.uuid) + '/gemini', 'POST', {})).data;

                        const items = model === 'GPT' ? d.rubric_evaluations : d.breakdown;
                        if (
                            !Array.isArray(items)
                            || items.length !== rubrics.length
                            || items.some((x, i) =>
                                !Number.isFinite(x.earned_score)
                                || x.earned_score < 0
                                || x.earned_score > rubrics[i].max_score
                                || x.max_score !== rubrics[i].max_score
                                || (model === 'GPT' ? (x.rule_name || x.rubric_name) !== rubrics[i].name : x.rule_index !== i)
                            )
                        ) {
                            throw Error('評分格式不符');
                        }
                        r.score = items.reduce((a, b) => a + b.earned_score, 0);
                        r.detail = d;
                    } catch (e) {
                        r.error = e.message;
                    }
                    r.ms = Math.round(performance.now() - t);
                    results.push(r);
                    draw();
                    $('status').textContent = `已處理 ${results.length}/${count}`;
                }
            }
        }
    } finally {
        busy = false;
        $('start').disabled = $('load').disabled = false;
        $('status').textContent += stopped ? '（已停止）' : '（完成）';
    }
};

$('stop').onclick = () => {
    stopped = true;
};
$('export').onclick = () => {
    const csv = '\ufeff提交UUID,輪次,模型,分數,耗時ms,狀態\n'
        + results.map(r => [r.uuid, r.round, r.model, r.score ?? '', r.ms, r.error ? '失敗' : '成功'].join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = 'ai-research.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
$('generate').onclick = async () => {
    if (!$('topic').value.trim()) return alert('請輸入知識點');
    if (!confirm('將呼叫 GPT API，可能收費。')) return;
    $('generate').disabled = true;
    try {
        $('practice').textContent = JSON.stringify(
            await py('generate-practice', { topic: $('topic').value, difficulty: $('difficulty').value }),
            null,
            2
        );
    } catch (e) {
        $('practice').textContent = e.message;
    } finally {
        $('generate').disabled = false;
    }
};
