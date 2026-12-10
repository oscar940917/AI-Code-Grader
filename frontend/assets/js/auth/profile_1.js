const $ = id => document.getElementById(id);
Portal.request('/users/me')
    .then(({ data: u }) => {
        $('account').value = u.username;
        $('role').value = ({ admin: '教師', member: '學生', ta: '助教' })[u.account_role || u.role];
        $('email').value = u.email;
    })
    .catch(e => Portal.status(e.message));

$('settings').onsubmit = async (e) => {
    e.preventDefault();
    try {
        await Portal.request('/users/me', 'PATCH', { email: $('email').value });
        Portal.status('已儲存');
    } catch (e) {
        Portal.status(e.message);
    }
};

$('passwordForm').onsubmit = async (e) => {
    e.preventDefault();
    if ($('newpw').value !== $('confirm').value) {
        return Portal.status('密碼不一致');
    }
    try {
        await Portal.request('/users/password', 'POST', {
            current_password: $('old').value,
            new_password: $('newpw').value
        });
        sessionStorage.removeItem('acg_user');
        location.href = '/login';
    } catch (e) {
        Portal.status(e.message);
    }
};
