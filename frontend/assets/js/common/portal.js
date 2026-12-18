window.Portal = {
    demo: sessionStorage.getItem('acg_mode') === 'demo',
    async request(path, method = 'GET', body) {
        const r = await fetch('/api/v1' + path, {
            method,
            credentials: 'include',
            ...(body === undefined ? {} : {
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body)
            })
        });
        let d;
        try {
            d = await r.json();
        } catch {
            const parseErr = Error('API 未回傳 JSON：HTTP ' + r.status + '，請確認由 Node 伺服器開啟頁面');
            parseErr.status = r.status;
            parseErr.isNonJson = true;
            throw parseErr;
        }
        if (!r.ok || d.success === false) {
            const err = Error(d.message || d.error || 'HTTP ' + r.status);
            err.status = r.status;
            err.code = d.code || null;
            err.payload = d;
            throw err;
        }
        return d;
    },
    status(s) {
        document.getElementById('status').textContent = s;
    },
    async logout() {
        return ACG.logout();
    },
    question(uuid) {
        return this.demo
            ? Promise.resolve(
                ACG.read('acg_portal_questions', []).find(q => String(q.uuid) === String(uuid))
                || (() => { throw Error('找不到本機題目'); })()
            )
            : this.request('/questions/' + encodeURIComponent(uuid)).then(d => d.data);
    }
};
