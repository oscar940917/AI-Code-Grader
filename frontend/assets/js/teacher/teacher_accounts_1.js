const $ = id => document.getElementById(id);
async function load() { try {
    const { data } = await Portal.request('/accounts/staff');
    $('list').replaceChildren(...data.map(u => { const p = document.createElement('p'); p.textContent = u.username + ' · ' + u.email + ' · ' + u.role; return p; }));
}
catch (e) {
    Portal.status(e.message);
} }
$('staff').onsubmit = async (e) => { e.preventDefault(); try {
    await Portal.request('/accounts/staff', 'POST', { username: $('username').value, email: $('email').value, password: $('pw').value, role: $('role').value });
    e.target.reset();
    Portal.status('已建立');
    load();
}
catch (e) {
    Portal.status(e.message);
} };
load();
