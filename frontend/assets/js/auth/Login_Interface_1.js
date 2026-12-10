// 正式資料庫登入
async function handleLogin(event) {
    event.preventDefault();
    const username = document.getElementById('username').value.trim();
    const password = document.getElementById('password').value;
    const btn = document.getElementById('submitBtn');
    const status = document.getElementById('status');
    btn.disabled = true;
    btn.textContent = "登入中...";
    status.textContent = "";
    try {
        // 呼叫 Node.js 登入 API
        const d = await Portal.request('/tokens', 'POST', {
            username,
            password
        });
        if (!d.user) {
            throw new Error('登入回傳缺少使用者資料');
        }
        // 依照資料庫身分決定使用者權限
        let actualRole;
        if (d.user.role === 'admin') {
            actualRole = 'teacher';
        }
        else if (d.user.role === 'ta') {
            actualRole = 'ta';
        }
        else if (d.user.role === 'member') {
            actualRole = 'student';
        }
        else {
            throw new Error('無法辨識使用者身分');
        }
        const u = {
            ...d.user,
            id: d.user.username,
            role: actualRole,
            account_role: d.user.account_role
        };
        // 儲存前端登入資訊
        sessionStorage.setItem('acg_mode', 'live');
        sessionStorage.setItem('acg_user', JSON.stringify(u));
        // 依照資料庫身分跳轉
        if (actualRole === 'ta') {
            location.href = 'ta_dashboard.html';
        }
        else if (actualRole === 'teacher') {
            location.href = 'teacher_dashboard.html';
        }
        else {
            location.href = 'student_dashboard.html';
        }
    }
    catch (e) {
        status.textContent = e.message || '登入失敗';
    }
    finally {
        btn.disabled = false;
        btn.textContent = '登入';
    }
}
