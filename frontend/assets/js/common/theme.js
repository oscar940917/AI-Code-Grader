(() => {
    const root = document.documentElement;
    const apply = () => {
        const light = localStorage.getItem('acg_theme') === 'light';
        root.dataset.acgTheme = light ? 'light' : 'dark';
        if (window.monaco?.editor) {
            monaco.editor.setTheme(light ? 'vs' : 'vs-dark');
        }
        const b = document.getElementById('acg-theme-toggle');
        if (b) {
            b.textContent = light ? '☾' : '☀';
            b.title = light ? '切換深色' : '切換淺色';
            b.setAttribute('aria-label', b.title);
        }
    };
    apply();

    const mount = () => {
        if (document.getElementById('acg-theme-toggle')) return;
        const b = document.createElement('button');
        b.id = 'acg-theme-toggle';
        b.type = 'button';
        b.onclick = () => {
            localStorage.setItem('acg_theme', root.dataset.acgTheme === 'light' ? 'dark' : 'light');
            apply();
        };

        const slot = document.querySelector('[data-acg-theme-slot]');
        const h = document.querySelector('[data-acg-header]');
        if (slot) {
            slot.insertBefore(b, slot.firstChild);
        } else if (h) {
            const a = h.querySelector('.acg-account');
            h.insertBefore(b, a || null);
        } else {
            b.classList.add('acg-theme-floating');
            document.body.append(b);
        }

        apply();
        let n = 0;
        const timer = setInterval(() => {
            if (window.monaco?.editor || ++n > 100) {
                clearInterval(timer);
                apply();
            }
        }, 200);
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', mount);
    } else {
        mount();
    }
    window.addEventListener('storage', apply);
})();
