// landing_1.js - detect real server login state via /api/v1/users/me
// updates both top-right nav CTA and Hero primary CTA consistently
(async () => {
    const navBtn = document.getElementById('navAuthBtn');
    const heroPrimary = document.getElementById('heroPrimaryBtn');
    const heroSecondary = document.getElementById('heroSecondaryBtn');

    function getRoleDashboard(role) {
        if (role === 'admin') return { url: '/teacher/dashboard', label: '進入教師工作台' };
        if (role === 'ta') return { url: '/ta/dashboard', label: '進入助教專區' };
        return { url: '/student/dashboard', label: '進入學生工作台' };
    }

    try {
        const res = await fetch('/api/v1/users/me', { credentials: 'include' });
        if (!res.ok) return; // guest stays on /login + /register buttons
        const payload = await res.json();
        const user = payload?.data;
        if (!user?.role) return;

        const target = getRoleDashboard(user.role);
        if (navBtn) {
            navBtn.href = target.url;
            navBtn.textContent = '進入系統';
        }
        if (heroPrimary) {
            heroPrimary.href = target.url;
            heroPrimary.textContent = target.label;
        }
        if (heroSecondary) {
            heroSecondary.href = '/profile';
            heroSecondary.textContent = '帳號設定';
        }
    } catch {
        // if offline or unauthed, keep default /login buttons
    }
})();
