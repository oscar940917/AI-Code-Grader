// 將登入錯誤映射為友善中文提示，嚴格避免渲染 Internal Error 或原始 Exception 字串
function formatFriendlyLoginError(err) {
    if (!err) return '登入失敗，請稍後再試';
    const status = Number(err.status);
    const code = String(err.code || '').toUpperCase();
    const rawMsg = typeof err.message === 'string' ? err.message.trim() : '';

    if (status === 401 || code === 'INVALID_CREDENTIALS') {
        return '帳號或密碼錯誤';
    }
    if (status === 400) {
        if (rawMsg && !/internal|error:|exception|syntaxerror|typeerror|http\s*\d+/i.test(rawMsg)) {
            return rawMsg;
        }
        return '請輸入帳號與密碼';
    }
    if (status === 403) {
        return '此帳號目前無法登入，請聯繫管理員';
    }
    if (status >= 500 || err.isNonJson || err.name === 'TypeError') {
        return '伺服器暫時無法回應，請稍後再試';
    }
    if (!rawMsg || /internal|server\s*error|unknown\s*error|exception|stack|typeerror|syntaxerror|referenceerror|failed\s*to\s*fetch|networkerror|http\s*\d+/i.test(rawMsg)) {
        return '登入失敗，請稍後再試';
    }
    return rawMsg;
}

// 正式資料庫登入
async function handleLogin(event) {
    event.preventDefault();
    const username = document.getElementById('username').value.trim();
    const password = document.getElementById('password').value;
    const btn = document.getElementById('submitBtn');
    const status = document.getElementById('status');

    if (!username || !password) {
        status.textContent = '請輸入帳號與密碼';
        return;
    }

    btn.disabled = true;
    btn.textContent = '登入中...';
    status.textContent = '';
    try {
        // 呼叫 Node.js 登入 API
        const d = await Portal.request('/tokens', 'POST', {
            username,
            password
        });
        if (!d.user) {
            throw new Error('登入資料不完整，請稍後再試');
        }
        // 依照資料庫身分決定使用者權限
        const actualRole = ACG.normalizeRole(d.user.role);
        if (!actualRole) {
            throw new Error('無法辨識使用者身分');
        }
        const u = {
            ...d.user,
            uuid: d.user.uuid,
            role: actualRole,
            account_role: d.user.account_role
        };
        // 儲存前端登入資訊
        sessionStorage.setItem('acg_mode', 'live');
        sessionStorage.setItem('acg_user', JSON.stringify(u));

        // 若帶有合法的 next / redirect 參數，登入後優先跳回原目標頁
        const params = new URLSearchParams(location.search);
        const rawNext = params.get('next') || params.get('redirect') || '';
        const safeNext = ACG.getSafeNextUrl(rawNext, actualRole);
        if (safeNext) {
            location.replace(safeNext);
            return;
        }

        // 否則依照資料庫身分導向對應主頁
        if (actualRole === 'ta') {
            location.href = '/ta/dashboard';
        } else if (actualRole === 'teacher') {
            location.href = '/teacher/dashboard';
        } else {
            location.href = '/student/dashboard';
        }
    } catch (e) {
        status.textContent = formatFriendlyLoginError(e);
    } finally {
        btn.disabled = false;
        btn.textContent = '登入';
    }
}
