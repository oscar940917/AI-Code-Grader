const diffPanel = document.createElement('section');
diffPanel.className = 'p-4 m-4 bg-slate-800 rounded';
document.querySelector('.acg-content').append(diffPanel);
function showDiff() { const g = lastAI?.rubric_evaluations; if (!g || !gemini || g.length !== gemini.length) {
    diffPanel.textContent = '雙 AI 差異：等待兩個模型完成評分';
    return;
} const a = g.reduce((s, r) => s + r.earned_score, 0), b = gemini.reduce((s, r) => s + r.earned_score, 0), gap = Math.abs(a - b); diffPanel.textContent = `GPT ${a} 分｜Gemini ${b} 分｜差距 ${gap} 分` + (gap >= 10 ? '｜建議優先人工覆核' : '｜差距低於 10 分') + '；差距小不代表評分正確。'; }
setInterval(showDiff, 1000);
showDiff();
