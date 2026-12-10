(() => { const u = ACG.user(); const role = document.body.dataset.navRole === 'auto' ? (u?.role === 'teacher' ? 'teacher' : u?.role === 'ta' ? 'ta' : 'student') : document.body.dataset.navRole; const home = role + '_dashboard.html'; const label = role === 'teacher' ? '教師專區' : role === 'ta' ? '助教專區' : '學生專區'; const links = role === 'teacher' ? [['teacher_dashboard.html#materials', '講義與教材管理'], ['', '練習題專區'], ['question_create.html', '新增題目'], ['teacher_practice.html', '題庫查詢'], ['', '出題與考試管理'], ['teacher_create_exam.html', '建立考試'], ['teacher_exam_management.html', '考試管理'], ['', '學生成績與紀錄'], ['teacher_grade_management.html', '成績管理'], ['teacher_analytics.html', '成績分析'], ['teacher_ai_lab.html', 'AI 評分研究'], ['teacher_expert_review.html', '專家複核'], ['teacher_accounts.html', '教師及助教帳號管理']] : role === 'ta' ? [['ta_dashboard.html', '助教首頁'], ['profile.html', '帳號設定']] : [["student_materials.html", "課程講義 / PPT"], ["student_dashboard.html#practice", "線上程式練習"], ["student_dashboard.html#exam", "線上考試專區"], ["question.html", "題目檢視與程式上傳"], ["student_results.html", "成績展示"]]; const make = (tag, text, cls) => { const e = document.createElement(tag); e.textContent = text; if (cls)
    e.className = cls; return e; }; const link = (url, text, cls) => { const a = make('a', text, cls); a.href = url; return a; }; if (role === 'teacher')
    document.body.classList.add('acg-teacher-shell'); if (role === 'student')
    document.body.classList.add('acg-student-shell'); const h = document.querySelector('[data-acg-header]'); if (h) {
    h.append(link(home, 'AI Code Grader（' + label + '）', 'acg-brand'));
    const d = make('details', '', 'acg-account');
    const name = String(u?.name || u?.username || u?.id || '使用者');
    const summary = make('summary', '', 'acg-account-button');
    summary.append(make('span', name.slice(0, 1), 'acg-avatar'), make('span', name), make('span', '⌄'));
    d.append(summary);
    const menu = make('div', '', 'acg-menu');
    menu.append(link('profile.html', '帳號設定', 'acg-link'));
    if (u?.account_role === 'ta' && sessionStorage.getItem('acg_mode') === 'live') {
        const target = u.role === 'ta' ? 'member' : 'ta';
        const switchButton = make('button', target === 'ta' ? '切換為助教' : '切換為學生', 'acg-link acg-role-switch');
        switchButton.type = 'button';
        switchButton.onclick = async () => {
            switchButton.disabled = true;
            try {
                const response = await fetch('/api/v1/tokens/role', {
                    method: 'POST', credentials: 'include',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ role: target })
                });
                const data = await response.json();
                if (!response.ok || !data.success) throw Error(data.message || data.error || '切換失敗');
                const nextRole = data.user.role === 'ta' ? 'ta' : 'student';
                sessionStorage.setItem('acg_user', JSON.stringify({ ...data.user,
                    id: data.user.username, role: nextRole }));
                location.replace('/frontend/' + nextRole + '_dashboard.html');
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
    h.append(d);
    document.addEventListener('click', e => { if (!d.contains(e.target))
        d.open = false; });
    document.addEventListener('keydown', e => { if (e.key === 'Escape')
        d.open = false; });
} for (const side of document.querySelectorAll('[data-acg-side]')) {
    for (const [url, text] of links) {
        if (!url) {
            const heading = make('div', text, 'acg-group');
            heading.style.cssText = 'font-weight:700;margin:16px 0 4px;padding:8px 14px;color:#a5b4fc;border-top:1px solid #334155';
            side.append(heading);
            continue;
        }
        const a = link(url, text, 'acg-link');
        if (role === 'teacher' && !url.startsWith('teacher_dashboard'))
            a.style.paddingLeft = '26px';
        if ((url.split('#')[0] === location.pathname.split('/').pop() && (!url.includes('#') || url.split('#')[1] === (location.hash.slice(1) || 'practice'))) || (url === 'teacher_dashboard.html#materials' && location.pathname.endsWith('/teacher_material_upload.html')) || (url === 'teacher_submissions.html' && location.pathname.endsWith('/teacher_grading.html')))
            a.classList.add('acg-active');
        side.append(a);
    }
} })();
// Shared sidebar boundary control. The editor already has its own equivalent control.
(() => {
    document.querySelectorAll('aside.acg-side').forEach((side, i) => {
        if (side.nextElementSibling?.classList.contains('sidebar-edge'))
            return;
        const layout = side.parentElement;
        layout.classList.add('acg-collapsible-layout');
        if (!side.id)
            side.id = 'acg-sidebar-' + i;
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
        const key = document.body.classList.contains('acg-teacher-shell') ? 'acg_teacher_collapsed' : document.body.classList.contains('acg-student-shell') ? 'acg_student_collapsed' : null;
        if (key)
            side.hidden = sessionStorage.getItem(key) === '1';
        button.addEventListener('click', () => { side.hidden = !side.hidden; if (key)
            sessionStorage.setItem(key, side.hidden ? '1' : '0'); update(); requestAnimationFrame(() => window.dispatchEvent(new Event('resize'))); });
        update();
    });
})();
addEventListener("hashchange", () => { if (!location.pathname.endsWith("/student_dashboard.html"))
    return; document.querySelectorAll("[data-acg-side] a").forEach(a => a.classList.toggle("acg-active", a.getAttribute("href") === "student_dashboard.html#" + (location.hash.slice(1) || "practice"))); });
