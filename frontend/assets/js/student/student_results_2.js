(async () => { if (ACG.user()?.role !== 'student' || sessionStorage.getItem('acg_mode') !== 'live')
    return; const box = document.createElement('section'); box.style.cssText = 'margin:20px;padding:20px;border:1px solid #475569;border-radius:12px'; box.textContent = '正式成績：目前後端尚未提供公布狀態，為避免提前顯示成績，暫不讀取。'; (document.querySelector('main') || document.body).append(box); })();
