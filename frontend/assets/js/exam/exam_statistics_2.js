const $ = id => document.getElementById(id);
const esc = ACG.esc;
const teacher = ACG.user()?.role === 'teacher';
let exams = [];
const labels = {
    draft: '作答中',
    queued: '等待評分',
    grading: '評分中',
    failed: '評分失敗',
    review: '待專家複核',
    confirmed: '已確認'
};

function percentile(a, p) {
    const i = (a.length - 1) * p;
    const j = Math.floor(i);
    return a[j] + (a[Math.min(j + 1, a.length - 1)] - a[j]) * (i - j);
}

async function render() {
    try {
        const examUuid = $('exams').value;
        const e = exams.find(x => x.uuid === examUuid);
        if (!e) return;

        const { data } = await Portal.request('/exams/' + encodeURIComponent(examUuid) + '/results');
        const max = e.questions.reduce((s, q) => s + Number(q.points), 0);
        const a = data.filter(x => x.status === 'confirmed').map(x => Number(x.score)).sort((a, b) => a - b);
        const mean = a.reduce((s, v) => s + v, 0) / a.length;
        const f = n => Number.isFinite(n) ? n.toFixed(2) : '—';

        $('stats').innerHTML = teacher
            ? `<h2>滿分 ${max} · 已確認 ${a.length} / 已有作答紀錄 ${data.length}</h2>`
                + `<p>平均 ${f(mean)}　標準差 ${f(Math.sqrt(a.reduce((s, v) => s + (v - mean) ** 2, 0) / a.length))}</p>`
                + `<p>${[['頂標', .88], ['前標', .75], ['均標', .5], ['後標', .25], ['底標', .12]].map(([n, p]) => n + ' ' + f(percentile(a, p))).join('　')}</p>`
                + `<h3>成績分布</h3>`
                + Array.from({ length: 5 }, (_, i) => {
                    const n = a.filter(v => Math.min(4, Math.floor(v / max * 5)) === i).length;
                    return `<p>${i * 20}–${(i + 1) * 20}%：${n} 人 <progress max="${Math.max(1, a.length)}" value="${n}"></progress></p>`;
                }).join('')
            : '';

        $('rows').replaceChildren();
        for (const r of data) {
            const section = document.createElement('section');
            section.innerHTML = `<h3>${esc(r.username)} · ${labels[r.status] || esc(r.status)}</h3><p>最終成績：${r.score ?? '待確認'} / ${max}</p>`;

            if (r.result && (teacher || r.status === 'confirmed')) {
                const p = document.createElement('pre');
                p.textContent = JSON.stringify(r.result, null, 2);
                section.append(p);
            }
            if (teacher && r.status === 'review') {
                const pre = document.createElement('pre');
                pre.textContent = Object.entries(r.answers).map(([i, c]) => '第 ' + (+i + 1) + ' 題\n' + c).join('\n\n');
                section.append(pre);

                const input = document.createElement('input');
                input.type = 'number';
                input.min = 0;
                input.max = max;
                input.step = 'any';
                input.value = (r.result.gpt + r.result.gemini) / 2;

                const b = document.createElement('button');
                b.textContent = '確認複核分數';
                b.onclick = async () => {
                    try {
                        await Portal.request(
                            '/exams/' + encodeURIComponent(examUuid) + '/review/' + encodeURIComponent(r.user_uuid),
                            'POST',
                            { score: Number(input.value) }
                        );
                        render();
                    } catch (err) {
                        alert(err.message);
                    }
                };
                section.append(input, b);
            }
            if (teacher && r.status === 'failed') {
                const b = document.createElement('button');
                b.textContent = '重試雙 AI';
                b.onclick = async () => {
                    try {
                        await Portal.request(
                            '/exams/' + encodeURIComponent(examUuid) + '/review/' + encodeURIComponent(r.user_uuid),
                            'POST',
                            { retry: true }
                        );
                        render();
                    } catch (err) {
                        alert(err.message);
                    }
                };
                section.append(b);
            }
            $('rows').append(section);
        }
        $('status').textContent = '已更新 ' + new Date().toLocaleTimeString();
    } catch (e) {
        $('status').textContent = e.message;
    }
}

$('refresh').onclick = render;
$('exams').onchange = render;

Portal.request('/exams')
    .then(r => {
        exams = r.data.filter(e => e.status === 'published');
        for (const e of exams) {
            $('exams').add(new Option(e.title, e.uuid));
        }
        const examUuid = new URLSearchParams(location.search).get('exam');
        if (examUuid) $('exams').value = examUuid;
        render();
        setInterval(() => {
            if (!teacher) render();
        }, 15000);
    })
    .catch(e => {
        $('status').textContent = e.message;
    });
