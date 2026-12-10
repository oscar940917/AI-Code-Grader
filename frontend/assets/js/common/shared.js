window.ACG = { read(k, d = []) { try {
        return JSON.parse(localStorage.getItem(k)) ?? d;
    }
    catch {
        return d;
    } }, write(k, v) { localStorage.setItem(k, JSON.stringify(v)); }, user() { try {
        return JSON.parse(sessionStorage.getItem('acg_user'));
    }
    catch {
        return null;
    } }, exams() { return this.read('acg_exams'); }, subs() { return this.read('acg_submissions'); }, esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }, async logout() { if (sessionStorage.getItem('acg_mode') === 'live') {
        try {
            const r = await fetch('/api/v1/tokens', { method: 'DELETE', credentials: 'include' });
            if (!r.ok && ![401, 403].includes(r.status))
                throw Error('登出失敗');
        }
        catch (e) {
            alert(e.message);
            return;
        }
    } sessionStorage.removeItem('acg_user'); sessionStorage.removeItem('acg_mode'); location.replace('/frontend/Login%20Interface.html'); }, link(f, k, v) { return f + '?' + k + '=' + encodeURIComponent(v); }, latest() { let m = new Map; for (let s of this.subs())
        m.set(JSON.stringify([s.examId, s.student, s.q]), s); return [...m.values()]; } };
(() => { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'theme.css'; document.head.append(l); const s = document.createElement('script'); s.src = 'theme.js'; s.onload = () => { if (document.readyState !== 'loading')
    document.dispatchEvent(new Event('acg-theme-ready')); }; document.head.append(s); })();
