lucide.createIcons();
// 學生寫的 C++ 程式碼
let studentCppCode = "";
let selectedSubmission = null, selectedQuestion = null, lastAI = null;
// 初始化渲染程式碼並標註行號
function renderCode() {
    const codeBlock = document.getElementById('codeBlock');
    const lines = studentCppCode.split('\n');
    codeBlock.innerHTML = '';
    lines.forEach((lineText, index) => {
        const lineNum = index + 1;
        const lineDiv = document.createElement('div');
        lineDiv.id = `line-${lineNum}`;
        lineDiv.className = 'flex items-start px-2 py-0.5 rounded transition-colors duration-300';
        lineDiv.innerHTML = `
                    <span class="w-10 text-slate-600 text-right pr-4 select-none text-xs font-mono">${lineNum}</span>
                    <span class="flex-1 whitespace-pre">${escapeHtml(lineText)}</span>
                `;
        codeBlock.appendChild(lineDiv);
    });
}
// HTML 轉義避免 XSS
function escapeHtml(text) {
    return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
// 新增規則橫列
function addRubricRow() {
    const container = document.getElementById('rubricContainer');
    const newRow = document.createElement('div');
    newRow.className = 'flex items-center space-x-2 rubric-row';
    newRow.innerHTML = `
                <input type="text" placeholder="輸入評分條件..." class="flex-1 bg-slate-900 border border-slate-700 px-3 py-1.5 rounded-lg text-xs text-white focus:outline-none focus:border-indigo-500 rubric-name">
                <input type="number" min="0" step="1" value="10" class="w-16 bg-slate-900 border border-slate-700 px-2 py-1.5 rounded-lg text-xs text-white text-center focus:outline-none focus:border-indigo-500 rubric-score">
                <span class="text-xs text-slate-400">分</span>
                <button onclick="removeRubricRow(this)" class="text-slate-500 hover:text-red-400 p-1">
                    <i data-lucide="trash-2" class="w-4 h-4"></i>
                </button>
            `;
    container.appendChild(newRow);
    const scoreInput = newRow.querySelector('.rubric-score');
    if (scoreInput && window.ScoreStepper) {
        window.ScoreStepper.attach(scoreInput, { min: 0 });
    }
    lucide.createIcons();
}
// 刪除規則橫列
function removeRubricRow(btn) {
    btn.closest('.rubric-row').remove();
}
// 呼叫 FastAPI 後端 API 進行真實 OpenAI 部分給分
async function simulateAIGrading() {
    if (!selectedQuestion)
        return alert("尚未載入提交");
    const resultsContainer = document.getElementById('aiEvaluationResults');
    const aiTotalScoreEl = document.getElementById('aiTotalScore');
    // 1. 讀取當前老師設定的所有規則
    const rows = document.querySelectorAll('.rubric-row');
    const rubrics = [];
    rows.forEach(row => {
        const name = row.querySelector('.rubric-name').value;
        const maxScore = parseInt(row.querySelector('.rubric-score').value) || 0;
        if (name.trim())
            rubrics.push({ name: name, max_score: maxScore });
    });
    if (rubrics.length === 0) {
        alert("請至少設定一項評分規則！");
        return;
    }
    const rubricKey = JSON.stringify(readRules());
    lastAI = null;
    resetFinal();
    document.getElementById("aiTotalScore").textContent = "--";
    // 2. 顯示 Loading 狀態
    resultsContainer.innerHTML = `
                <div class="flex items-center justify-center py-8 text-amber-400 space-x-2">
                    <i data-lucide="loader-2" class="w-5 h-5 animate-spin"></i>
                    <span class="text-xs font-semibold">AI 正在仔細分析程式碼與評分中，請稍候...</span>
                </div>
            `;
    lucide.createIcons();
    try {
        // 3. 發送 POST 請求到 FastAPI 後端 API（經由 /api/grading 代理）
        const response = await fetch('/api/grading/rubric-evaluate', {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                problem_title: selectedQuestion.title + "\n" + selectedQuestion.description,
                student_code: studentCppCode,
                rubrics: rubrics
            })
        });
        if (!response.ok) {
            const errData = await response.json();
            throw new Error(errData.detail || "伺服器回應錯誤");
        }
        const data = await response.json();
        // 4. 渲染 AI 回傳結果
        if (rubricKey !== JSON.stringify(readRules()))
            throw new Error("規則已變更，請重新評分");
        renderAIEvaluationResults(data);
    }
    catch (error) {
        console.error("API 呼叫失敗:", error);
        resultsContainer.innerHTML = `
                    <div class="p-3 bg-red-900/30 border border-red-700/50 rounded-lg text-red-300 text-xs space-y-1">
                        <div class="font-bold flex items-center space-x-1">
                            <i data-lucide="alert-circle" class="w-4 h-4 text-red-400"></i>
                            <span>評分呼叫失敗</span>
                        </div>
                        <p class="text-[11px] text-red-300/80">${escapeHtml(String(error.message))}</p>
                        <p class="text-[10px] text-slate-400 pt-1">請確認 FastAPI 後端已啟動 (uvicorn app:app --reload)，且 .env 檔中已填寫有效的 OPENAI_API_KEY。</p>
                    </div>
                `;
        lucide.createIcons();
    }
}
// 渲染 AI 評分結果與計算總分
function readRules() { return [...document.querySelectorAll('.rubric-row')].map(r => ({ name: r.querySelector('.rubric-name').value.trim(), max_score: Number(r.querySelector('.rubric-score').value) })); }
let gemini = null, finalRules = [], mode = '';
function validRules() { if (!selectedQuestion)
    throw Error("尚未載入提交"); const r = readRules(); if (!r.length || r.some(x => !x.name || !Number.isFinite(x.max_score) || x.max_score <= 0))
    throw Error('請填寫有效的規則與配分'); return r; }
function resetFinal() { finalRules = []; mode = ''; document.getElementById('finalRows').replaceChildren(); document.getElementById('finalTotal').textContent = '--'; document.getElementById('gradeMode').textContent = '尚未選擇評分方式'; }
function invalidate() { lastAI = null; gemini = null; resetFinal(); for (const id of ['aiEvaluationResults', 'geminiResults'])
    document.getElementById(id).replaceChildren(); for (const id of ['aiTotalScore', 'geminiTotal'])
    document.getElementById(id).textContent = '--'; document.querySelectorAll('.highlight-line').forEach(e => e.classList.remove('highlight-line')); }
function drawResults(id, totalId, items) { const box = document.getElementById(id); box.replaceChildren(); for (const r of items) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'block w-full text-left p-3 bg-slate-900 border border-slate-700 rounded-lg hover:border-indigo-500';
    const title = document.createElement('div');
    title.className = 'font-bold text-xs text-slate-200';
    title.textContent = `${r.rule_name} — ${r.earned_score} / ${r.max_score}`;
    const comment = document.createElement('p');
    comment.className = 'text-xs text-slate-400 mt-1';
    comment.textContent = r.comment || '無詳細評語';
    const hint = document.createElement('p');
    hint.className = 'text-xs text-indigo-400 mt-1';
    const n = studentCppCode.split('\n').length;
    const has = Number.isInteger(r.start_line) && Number.isInteger(r.end_line) && r.start_line >= 1 && r.end_line >= r.start_line && r.end_line <= n;
    hint.textContent = has ? `查看第 ${r.start_line} ~ ${r.end_line} 行` : '無有效對應行號';
    card.onclick = () => { if (has)
        highlightLines(r.start_line, r.end_line);
    else
        document.querySelectorAll('.highlight-line').forEach(e => e.classList.remove('highlight-line')); };
    card.append(title, comment, hint);
    box.append(card);
} document.getElementById(totalId).textContent = items.reduce((a, r) => a + r.earned_score, 0) + ' / ' + items.reduce((a, r) => a + r.max_score, 0); }
function renderAIEvaluationResults(data) { const rules = validRules(), items = data.rubric_evaluations; if (!Array.isArray(items) || items.length !== rules.length)
    throw Error('GPT 回傳項目數不符'); const normalized = items.map((r, i) => { const rule = rules[i], name = r.rule_name || r.rubric_name; if (name !== rule.name || Number(r.max_score) !== rule.max_score || r.earned_score == null || !Number.isFinite(Number(r.earned_score)) || Number(r.earned_score) < 0 || Number(r.earned_score) > rule.max_score)
    throw Error('GPT 回傳規則或分數不符'); return { ...r, rule_name: rule.name, max_score: rule.max_score, earned_score: Number(r.earned_score) }; }); lastAI = { rubric_evaluations: normalized, ai_total_score: normalized.reduce((a, r) => a + r.earned_score, 0) }; drawResults('aiEvaluationResults', 'aiTotalScore', normalized); resetFinal(); }
async function mockGemini() { if (!selectedQuestion)
    return alert('尚未載入提交'); gemini = null; resetFinal(); const box = document.getElementById('geminiResults'); box.textContent = 'Gemini 評分中...'; document.getElementById('geminiTotal').textContent = '--'; try {
    const rules = validRules();
    const key = JSON.stringify(rules);
    const { data } = await Portal.request('/submissions/' + encodeURIComponent(selectedSubmission.uuid) + '/gemini', 'POST', {});
    if (key !== JSON.stringify(readRules()))
        throw Error('規則已變更');
    if (!Array.isArray(data.breakdown) || data.breakdown.length !== rules.length)
        throw Error('Gemini 回傳項目數不符');
    gemini = data.breakdown.map((r, i) => { if (r.rule_index !== i || r.max_score !== rules[i].max_score || !Number.isFinite(r.earned_score) || r.earned_score < 0 || r.earned_score > r.max_score)
        throw Error('Gemini 分數格式不符'); return { rule_name: rules[i].name, max_score: r.max_score, earned_score: r.earned_score, comment: r.reason, start_line: null, end_line: null }; });
    drawResults('geminiResults', 'geminiTotal', gemini);
    resetFinal();
}
catch (e) {
    gemini = null;
    box.textContent = e.message;
} }
function adopt(type) { try {
    const rules = validRules(), g = lastAI?.rubric_evaluations;
    if ((type === 'gpt' || type === 'average') && !g)
        throw Error('請先取得 GPT 評分');
    if ((type === 'gemini' || type === 'average') && !gemini)
        throw Error('請先執行 Gemini 評分');
    mode = type;
    finalRules = rules;
    const box = document.getElementById('finalRows');
    box.replaceChildren();
    document.getElementById('gradeMode').textContent = ({ gpt: '採用 GPT', gemini: '採用 Gemini', average: '採用平均', manual: '教師自行評分' })[type];
    rules.forEach((r, i) => { const row = document.createElement('label'); row.className = 'flex items-center gap-2 text-xs'; const label = document.createElement('span'); label.className = 'flex-1'; label.textContent = r.name; const input = document.createElement('input'); input.type = 'number'; input.min = 0; input.max = r.max_score; input.step = 'any'; input.className = 'final-score w-20 bg-slate-900 border border-slate-700 rounded p-2'; input.value = type === 'manual' ? '' : type === 'gpt' ? g[i].earned_score : type === 'gemini' ? gemini[i].earned_score : (g[i].earned_score + gemini[i].earned_score) / 2; input.oninput = updateTotal; const max = document.createElement('span'); max.textContent = '/ ' + r.max_score; row.append(label, input, max); box.append(row); });
    updateTotal();
}
catch (e) {
    alert(e.message);
} }
function updateTotal() { const inputs = [...document.querySelectorAll('.final-score')]; const valid = inputs.length && inputs.every((x, i) => x.value !== '' && Number.isFinite(Number(x.value)) && Number(x.value) >= 0 && Number(x.value) <= finalRules[i].max_score); document.getElementById('finalTotal').textContent = valid ? inputs.reduce((a, x) => a + Number(x.value), 0) + ' / ' + finalRules.reduce((a, r) => a + r.max_score, 0) : '請完成有效評分'; return valid ? inputs.map(x => Number(x.value)) : null; }
document.getElementById('rubricContainer').addEventListener('input', invalidate);
new MutationObserver(invalidate).observe(document.getElementById('rubricContainer'), { childList: true });
// 點擊高亮並滾動到指定程式碼行數
function highlightLines(startLine, endLine) {
    // 清除之前的所有高亮
    document.querySelectorAll('.highlight-line').forEach(el => {
        el.classList.remove('highlight-line');
    });
    // 高亮新範圍並自動捲動
    const firstTarget = document.getElementById(`line-${startLine}`);
    if (firstTarget) {
        firstTarget.scrollIntoView({ behavior: 'smooth', block: 'center' });
        for (let i = startLine; i <= endLine; i++) {
            const lineEl = document.getElementById(`line-${i}`);
            if (lineEl) {
                lineEl.classList.add('highlight-line');
            }
        }
    }
}
// 初始化
window.onload = function () {
    renderCode();
    if (window.ScoreStepper) {
        document.querySelectorAll('#rubricContainer .rubric-score').forEach((inp) => {
            window.ScoreStepper.attach(inp, { min: 0 });
        });
    }
};
