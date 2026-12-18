document.getElementById('reg').onsubmit = async (e) => {
    e.preventDefault();
    const $ = id => document.getElementById(id);
    const btn = $('registerBtn') || e.target.querySelector('button[type="submit"], button');
    const username = $('username').value.trim();
    const email = $('email').value.trim();
    const password = $('pw').value;
    const confirmPassword = $('pw2').value;

    if (password !== confirmPassword) {
        return Portal.status('兩次密碼不一致');
    }

    if (btn) {
        btn.disabled = true;
        btn.textContent = '註冊中...';
    }
    Portal.status('正在建立帳號...');

    try {
        await Portal.request('/users', 'POST', { username, email, password });
        Portal.status('註冊成功！即將自動導向登入頁...');
        e.target.reset();
        const nextParam = new URLSearchParams(location.search).get('next');
        const safeNext = ACG.getSafeNextUrl(nextParam || '');
        const loginUrl = safeNext ? '/login?next=' + encodeURIComponent(safeNext) : '/login';
        setTimeout(() => {
            location.href = loginUrl;
        }, 1200);
    } catch (err) {
        Portal.status(err.message || '註冊失敗，請稍後再試');
        if (btn) {
            btn.disabled = false;
            btn.textContent = '註冊';
        }
    }
};
