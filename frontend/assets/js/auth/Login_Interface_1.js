let currentRole = 'student';
// 切換學生與老師介面
function switchRole(role) {
    currentRole = role;
    const studentTab = document.getElementById('studentTab');
    const teacherTab = document.getElementById('teacherTab');
    const accountLabel = document.getElementById('accountLabel');
    const usernameInput = document.getElementById('username');
    const submitBtn = document.getElementById('submitBtn');
    const activeClass = "flex-1 py-2.5 rounded-lg text-sm font-medium transition-all bg-indigo-600 text-white shadow";
    const inactiveClass = "flex-1 py-2.5 rounded-lg text-sm font-medium transition-all text-slate-400 hover:text-white";
    document.getElementById('status').textContent = '';
    const labels = { student: '學生', teacher: '教師', ta: '助教' };
    for (const r of ['student', 'teacher', 'ta'])
        document.getElementById(r + 'Tab').className = r === role ? activeClass : inactiveClass;
    accountLabel.textContent = labels[role] + '帳號';
    usernameInput.placeholder = '請輸入' + labels[role] + '帳號';
    submitBtn.textContent = labels[role] + '登入';
}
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
            password, role: currentRole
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
            role: actualRole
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
        btn.textContent =
            ({ teacher: '教師登入', student: '學生登入', ta: '助教登入' })[currentRole];
    }
}
