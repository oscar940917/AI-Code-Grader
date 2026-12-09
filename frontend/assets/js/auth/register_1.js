document.getElementById('reg').onsubmit = async (e) => { e.preventDefault(); const $ = id => document.getElementById(id); if ($('pw').value !== $('pw2').value)
    return Portal.status('兩次密碼不一致'); try {
    await Portal.request('/users', 'POST', { username: $('username').value, email: $('email').value, password: $('pw').value });
    Portal.status('註冊成功，請返回登入');
    e.target.reset();
}
catch (e) {
    Portal.status(e.message);
} };
