(() => {
    const make = (tag, text, cls) => {
        const e = document.createElement(tag);
        e.textContent = text;
        if (cls) e.className = cls;
        return e;
    };
    const link = (url, text, cls) => {
        const a = make('a', text, cls);
        a.href = url;
        return a;
    };

    function renderNavigation() {
        const u = ACG.user();
        const role = document.body.dataset.navRole === 'auto'
            ? (u?.role === 'teacher' ? 'teacher' : u?.role === 'ta' ? 'ta' : 'student')
            : document.body.dataset.navRole;
        const home = '/' + role + '/dashboard';
        const label = role === 'teacher' ? '教師專區' : role === 'ta' ? '助教專區' : '學生專區';
        const links = role === 'teacher'
            ? [
                ['/teacher/dashboard#materials', '講義與教材管理'],
                ['', '題目管理'],
                ['/teacher/questions/create', '新增題目'],
                ['/teacher/questions/edit', '更新題目'],
                ['/teacher/questions', '題庫查詢'],
                ['', '考試管理'],
                ['/teacher/exam/create', '建立考試'],
                ['/teacher/exam/management', '考試管理'],
                ['', '學生成績與紀錄'],
                ['/teacher/grade/manage', '成績管理'],
                ['/teacher/grades', '成績分析'],
                ['/teacher/ai/review', 'AI 評斷'],
                ['/teacher/ai_lab', 'AI 評分研究'],
                ['/teacher/expert/review', '專家複核'],
                ['/teacher/accounts', '教師及助教帳號管理']
            ]
            : role === 'ta'
                ? [
                    ['/ta/dashboard', '助教首頁'],
                    ['/profile', '帳號設定']
                ]
                : [
                    ['', '學習'],
                    ['/student/dashboard', '總覽'],
                    ['/student/materials', '講義'],
                    ['/questions', '題目'],
                    ['/student/submissions', '練習／繳交紀錄'],
                    ['', '考試'],
                    ['/student/exam', '考試測驗'],
                    ['', '結果'],
                    ['/student/grades', '我的成績'],
                    ['/exam/statistics', '統計分析']
                ];

        document.body.classList.toggle('acg-teacher-shell', role === 'teacher');
        document.body.classList.toggle('acg-student-shell', role === 'student');

        const h = document.querySelector('[data-acg-header]');
        if (h) {
            const themeBtn = h.querySelector('#acg-theme-toggle');
            h.replaceChildren();
            h.append(link(home, 'AI Code Grader（' + label + '）', 'acg-brand'));
            const d = make('details', '', 'acg-account');
            const name = String(u?.name || u?.username || u?.uuid || '使用者');
            const summary = make('summary', '', 'acg-account-button');
            summary.append(make('span', name.slice(0, 1), 'acg-avatar'), make('span', name), make('span', '⌄'));
            d.append(summary);
            const menu = make('div', '', 'acg-menu');
            menu.append(link('/profile', '帳號設定', 'acg-link'));

            if (u?.account_role === 'ta' && sessionStorage.getItem('acg_mode') === 'live') {
                const target = u.role === 'ta' ? 'member' : 'ta';
                const switchButton = make('button', target === 'ta' ? '切換為助教' : '切換為學生', 'acg-link acg-role-switch');
                switchButton.type = 'button';
                switchButton.onclick = async () => {
                    switchButton.disabled = true;
                    try {
                        const response = await fetch('/api/v1/tokens/role', {
                            method: 'POST',
                            credentials: 'include',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ role: target })
                        });
                        const data = await response.json();
                        if (!response.ok || !data.success) {
                            throw Error(data.message || data.error || '切換失敗');
                        }
                        const nextRole = data.user.role === 'ta' ? 'ta' : 'student';
                        sessionStorage.setItem('acg_user', JSON.stringify({
                            ...data.user,
                            uuid: data.user.uuid,
                            role: nextRole
                        }));
                        location.replace('/' + nextRole + '/dashboard');
                    } catch (error) {
                        alert(error.message);
                        switchButton.disabled = false;
                    }
                };
                menu.append(switchButton);
            }

            const out = make('button', '登出', 'acg-logout');
            out.type = 'button';
            out.onclick = () => ACG.logout();
            menu.append(out);
            d.append(menu);
            if (themeBtn) h.append(themeBtn);
            h.append(d);
            if (!window.__acgNavEventsBound) {
                window.__acgNavEventsBound = true;
                document.addEventListener('click', e => {
                    const acc = document.querySelector('.acg-account');
                    if (acc && !acc.contains(e.target)) acc.open = false;
                });
                document.addEventListener('keydown', e => {
                    const acc = document.querySelector('.acg-account');
                    if (e.key === 'Escape' && acc) acc.open = false;
                });
            }
        }

        const currentPath = location.pathname.replace(/\/+$/, '') || '/';
        const currentHash = location.hash.slice(1);
        for (const side of document.querySelectorAll('[data-acg-side]')) {
            side.replaceChildren();
            let isFirstItem = true;
            for (const [url, text] of links) {
                if (!url) {
                    const heading = make('div', text, 'acg-group');
                    heading.style.cssText = isFirstItem
                        ? 'font-weight:700;margin:2px 0 4px;padding:6px 14px;color:#a5b4fc'
                        : 'font-weight:700;margin:14px 0 4px;padding:8px 14px;color:#a5b4fc;border-top:1px solid #334155';
                    side.append(heading);
                    isFirstItem = false;
                    continue;
                }
                const a = link(url, text, 'acg-link');
                if ((role === 'teacher' && !url.startsWith('/teacher/dashboard')) || role === 'student') {
                    a.style.paddingLeft = '24px';
                }
                const [urlPath, urlHash] = url.split('#');
                let isActive = false;
                if (urlPath === currentPath) {
                    isActive = !urlHash || urlHash === currentHash;
                } else if (
                    (url === '/teacher/dashboard#materials' && currentPath === '/teacher/material_upload')
                    || (url === '/teacher/submissions' && currentPath === '/teacher/grading')
                    || (url === '/student/exam' && currentPath.startsWith('/student/exam/'))
                ) {
                    isActive = true;
                }
                if (isActive) a.classList.add('acg-active');
                side.append(a);
                isFirstItem = false;
            }
        }
    }

    renderNavigation();
    document.addEventListener('acg-session-ready', renderNavigation);
})();

// Shared sidebar boundary control. The editor already has its own equivalent control.
(() => {
    document.querySelectorAll('aside.acg-side').forEach((side, i) => {
        if (side.nextElementSibling?.classList.contains('sidebar-edge')) return;
        const layout = side.parentElement;
        layout.classList.add('acg-collapsible-layout');
        if (!side.id) side.id = 'acg-sidebar-' + i;
        const edge = document.createElement('div');
        edge.className = 'acg-sidebar-edge';
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'acg-sidebar-toggle';
        button.setAttribute('aria-controls', side.id);
        edge.append(button);
        side.after(edge);

        function update() {
            const collapsed = side.hidden;
            button.textContent = collapsed ? '》' : '《';
            button.setAttribute('aria-expanded', String(!collapsed));
            button.title = collapsed ? '展開選單' : '收合選單';
            button.setAttribute('aria-label', button.title);
            edge.classList.toggle('is-collapsed', collapsed);
        }

        const key = document.body.classList.contains('acg-teacher-shell')
            ? 'acg_teacher_collapsed'
            : document.body.classList.contains('acg-student-shell')
                ? 'acg_student_collapsed'
                : null;
        if (key) side.hidden = sessionStorage.getItem(key) === '1';

        button.addEventListener('click', () => {
            side.hidden = !side.hidden;
            if (key) sessionStorage.setItem(key, side.hidden ? '1' : '0');
            update();
            requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
        });
        update();
    });
})();

addEventListener('hashchange', () => {
    if (location.pathname.replace(/\/+$/, '') === '/student/dashboard' && location.hash === '#exam') {
        location.replace('/student/exam');
    }
});
