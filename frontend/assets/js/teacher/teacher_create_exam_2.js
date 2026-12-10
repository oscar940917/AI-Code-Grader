(() => { const start = document.getElementById('start'), end = document.getElementById('end'), summary = document.getElementById('schedule-summary'); function update() { const a = new Date(start.value), b = new Date(end.value); const valid = start.value && end.value; const minutes = Math.round((b - a) / 60000); summary.classList.toggle('invalid', !!valid && !(minutes > 0)); summary.textContent = !valid ? '請設定開始與結束時間。' : minutes <= 0 ? '結束時間必須晚於開始時間。' : '考試長度：' + Math.floor(minutes / 60) + ' 小時 ' + minutes % 60 + ' 分鐘'; } for (const el of [start, end]) {
    el.addEventListener('input', update);
    el.addEventListener('change', update);
} document.querySelectorAll('[data-picker]').forEach(btn => btn.addEventListener('click', () => { const el = document.getElementById(btn.dataset.picker); el.focus(); try {
    if (typeof el.showPicker === 'function')
        el.showPicker();
}
catch (e) { /* 原生欄位仍可手動操作 */ } })); document.querySelectorAll('[data-minutes]').forEach(btn => btn.addEventListener('click', () => { if (!start.value) {
    start.focus();
    summary.textContent = '請先選擇開始時間，再設定考試長度。';
    return;
} const d = new Date(start.value); if (!Number.isFinite(d.getTime()))
    return; d.setMinutes(d.getMinutes() + Number(btn.dataset.minutes)); const pad = n => String(n).padStart(2, '0'); end.value = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()); update(); })); update(); })();
