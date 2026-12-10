const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

window.ACG = {
    isUUID(v) {
        return typeof v === 'string' && UUID_PATTERN.test(v);
    },
    read(k, d = []) {
        try {
            return JSON.parse(localStorage.getItem(k)) ?? d;
        } catch {
            return d;
        }
    },
    write(k, v) {
        localStorage.setItem(k, JSON.stringify(v));
    },
    user() {
        try {
            return JSON.parse(sessionStorage.getItem('acg_user'));
        } catch {
            return null;
        }
    },
    exams() {
        return this.read('acg_exams');
    },
    subs() {
        return this.read('acg_submissions');
    },
    esc(s) {
        return String(s ?? '').replace(/[&<>"']/g, c => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;'
        }[c]));
    },
    async logout() {
        if (sessionStorage.getItem('acg_mode') === 'live') {
            try {
                const r = await fetch('/api/v1/tokens', { method: 'DELETE', credentials: 'include' });
                if (!r.ok && ![401, 403].includes(r.status)) {
                    throw Error('登出失敗');
                }
            } catch (e) {
                alert(e.message);
                return;
            }
        }
        sessionStorage.removeItem('acg_user');
        sessionStorage.removeItem('acg_mode');
        location.replace('/login');
    },
    link(f, k, v) {
        return f + '?' + k + '=' + encodeURIComponent(v);
    },
    latest() {
        let m = new Map();
        for (let s of this.subs()) {
            m.set(JSON.stringify([s.examUuid, s.student, s.q]), s);
        }
        return [...m.values()];
    },
    // parse a UTC ISO 8601 string (or legacy local string) safely into a JS Date
    parseUtcDate(value) {
        if (value === undefined || value === null || value === '') return null;
        if (value instanceof Date) {
            return Number.isFinite(value.getTime()) ? value : null;
        }
        const str = String(value).trim();
        if (!str) return null;

        // legacy bare string w/o timezone marker: interpret as local time
        const bareMatch = str.match(
            /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/
        );
        if (bareMatch) {
            const d = new Date(
                Number(bareMatch[1]),
                Number(bareMatch[2]) - 1,
                Number(bareMatch[3]),
                Number(bareMatch[4]),
                Number(bareMatch[5]),
                Number(bareMatch[6] || 0),
                Number((bareMatch[7] || '0').padEnd(3, '0'))
            );
            return Number.isFinite(d.getTime()) ? d : null;
        }

        const parsed = new Date(str);
        return Number.isFinite(parsed.getTime()) ? parsed : null;
    },
    parseUtcMs(value) {
        const d = this.parseUtcDate(value);
        return d ? d.getTime() : NaN;
    },
    // format a UTC ISO string into browser local YYYY-MM-DD HH:mm (24h, h23 so midnight is 00:00)
    formatLocalDateTime(value, fallback = '未設定') {
        const d = this.parseUtcDate(value);
        if (!d) return value ? String(value) : fallback;
        try {
            const parts = {};
            const fmt = new Intl.DateTimeFormat('en-CA', {
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
                hourCycle: 'h23',
            });
            for (const p of fmt.formatToParts(d)) {
                if (p.type !== 'literal') parts[p.type] = p.value;
            }
            return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
        } catch {
            const pad = n => String(n).padStart(2, '0');
            return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
        }
    },
    formatLocalDate(value) {
        const d = this.parseUtcDate(value);
        if (!d) return '';
        const pad = n => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    },
    formatLocalTime(value) {
        const d = this.parseUtcDate(value);
        if (!d) return '';
        const pad = n => String(n).padStart(2, '0');
        return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    },
    // determine exam phase using UTC epoch comparison against Date.now()
    getExamPhase(exam, nowMs = Date.now()) {
        const startMs = this.parseUtcMs(exam?.start);
        const endMs = this.parseUtcMs(exam?.end);
        if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
            return 'unscheduled';
        }
        if (nowMs < startMs) return 'upcoming';
        if (nowMs >= endMs) return 'ended';
        return 'active';
    }
};

// load theme stylesheet & script from root-absolute /assets so nested routes always find them
(() => {
    const l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = '/assets/css/common/theme.css';
    document.head.append(l);
    const s = document.createElement('script');
    s.src = '/assets/js/common/theme.js';
    s.onload = () => {
        if (document.readyState !== 'loading') {
            document.dispatchEvent(new Event('acg-theme-ready'));
        }
    };
    document.head.append(s);
})();
