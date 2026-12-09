const $ = id => document.getElementById(id), esc = ACG.esc;
let exams = [], seq = 0;
const reviewOnly = location.pathname.endsWith('/teacher_expert_review.html');
const labels = { draft: '作答中', queued: '等待評分', grading: '評分中', failed: '評分失敗', review: '待專家複核', confirmed: '已確認' };
const f = n => Number.isFinite(n) ? Number(n.toFixed(2)).toString() : '—';
function pr(a, p) { if (!a.length)
    return NaN; const i = (a.length - 1) * p, j = Math.floor(i); return a[j] + (a[Math.min(j + 1, a.length - 1)] - a[j]) * (i - j); }
function metric(n, v) { return `<div class="metric"><small>${n}</small><strong>${v}</strong></div>`; }
async function render() { const token = ++seq; const e = exams.find(x => String(x.id) === $('exams').value); $('stats').replaceChildren(); $('rows').replaceChildren(); if (!e) {
    $('status').textContent = '尚無已發布考試';
    return;
} try {
    const { data } = await Portal.request('/exams/' + encodeURIComponent(e.id) + '/results');
    if (token !== seq)
        return;
    const max = e.questions.reduce((s, q) => s + Number(q.points), 0), a = data.filter(x => x.status === 'confirmed' && x.score != null).map(x => Number(x.score)).filter(Number.isFinite).sort((a, b) => a - b), mean = a.length ? a.reduce((s, v) => s + v, 0) / a.length : NaN, sd = Math.sqrt(a.reduce((s, v) => s + (v - mean) ** 2, 0) / a.length), pending = data.filter(x => x.status === 'review').length, failed = data.filter(x => x.status === 'failed').length;
    const bar = (n, total) => `<div class="track"><span style="width:${total ? 100 * n / total : 0}%"></span></div>`;
    if (!reviewOnly) {
        $('stats').innerHTML = `<section><h2>${esc(e.title)}</h2><p>滿分 ${max} 分 · 自動雙 AI 評分 · 已確認 ${a.length}/${data.length} 筆作答</p><a class="btn" href="teacher_expert_review.html?exam=${encodeURIComponent(e.id)}">查看待複核 (${pending})</a></section><div class="metrics">${metric('平均分數', f(mean))}${metric('標準差', f(sd))}${metric('最高分', f(a.at(-1)))}${[['頂標 PR88', .88], ['前標 PR75', .75], ['均標 PR50', .5], ['後標 PR25', .25], ['底標 PR12', .12]].map(([n, p]) => metric(n, f(pr(a, p)))).join('')}</div><section><h2>班級成績分布</h2>${Array.from({ length: 5 }, (_, i) => { const l = i * max / 5, h = (i + 1) * max / 5, n = a.filter(v => v >= l && (i === 4 ? v <= h : v < h)).length; return `<div class="spread"><small>${f(l)}–${f(h)} 分</small><span>${n} 人</span></div>${bar(n, a.length)}`; }).join('')}<small>區間不重複計數，最後一組包含滿分。僅統計已確認成績。</small></section><section><h2>評分處理進度</h2>${bar(a.length, data.length)}<p>已確認 ${a.length} · 待複核 ${pending} · 評分失敗 ${failed} · 其他 ${data.length - a.length - pending - failed}</p></section>`;
    }
    const list = reviewOnly ? data.filter(r => r.status === 'review' || r.status === 'failed') : data;
    for (const r of list) {
        const section = document.createElement('section');
        section.innerHTML = `<h2>${esc(r.username)} · ${labels[r.status] || esc(r.status)}</h2><p>最終成績：${r.score == null ? '待確認' : esc(r.score)} / ${max}</p>`;
        if (reviewOnly && r.status === 'review') {
            const result = r.result || {};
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
            b.textContent = '確認複核分數';
            b.onclick = async () => { if (input.value === '' || !input.checkValidity())
                return alert('請輸入有效分數'); b.disabled = true; try {
                await Portal.request('/exams/' + encodeURIComponent(e.id) + '/review/' + encodeURIComponent(r.user_id), 'POST', { score: Number(input.value) });
                render();
            }
            catch (err) {
                alert(err.message);
                b.disabled = false;
            } };
            section.append(input, b);
        }
        if (reviewOnly && r.status === 'failed') {
            const b = document.createElement('button');
            b.textContent = '重試評分';
            b.onclick = async () => { b.disabled = true; try {
                await Portal.request('/exams/' + encodeURIComponent(e.id) + '/review/' + encodeURIComponent(r.user_id), 'POST', { retry: true });
                render();
            }
            catch (err) {
                alert(err.message);
                b.disabled = false;
            } };
            section.append(b);
        }
        $('rows').append(section);
    }
    if (!list.length)
        $('rows').textContent = reviewOnly ? '目前沒有待複核或評分失敗的作答' : '尚無作答紀錄';
    $('status').textContent = '更新時間：' + new Date().toLocaleTimeString();
}
catch (err) {
    if (token === seq)
        $('status').textContent = err.message;
} }
$('refresh').onclick = render;
$('exams').onchange = render;
if (ACG.user()?.role !== 'teacher')
    location.replace('Login Interface.html');
else
    Portal.request('/exams').then(r => { exams = r.data.filter(e => e.status === 'published'); for (const e of exams)
        $('exams').add(new Option(e.title, e.id)); const id = new URLSearchParams(location.search).get('exam'); if (exams.some(e => String(e.id) === id))
        $('exams').value = id; render(); }).catch(e => $('status').textContent = e.message);
