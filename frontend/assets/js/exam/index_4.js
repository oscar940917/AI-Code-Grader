(() => {
    const root = document.documentElement, side = document.getElementById('studentSidebar');
    const layout = document.querySelector('.acg-layout'), main = document.querySelector('.main-container');
    const problem = document.querySelector('.problem-container'), workspace = document.querySelector('.coding-workspace');
    const edit = document.getElementById('editor-container');
    const desktop = () => innerWidth > 900;
    const clamp = (n, min, max) => Math.max(min, Math.min(Math.max(min, max), n));
    const settings = [
        { handle: document.getElementById('sidebarEdge'), panel: side, axis: 'x', prop: '--side-width', min: 140, max: () => layout.clientWidth - problem.offsetWidth - 280 },
        { handle: document.getElementById('problemDivider'), panel: problem, axis: 'x', prop: '--problem-width', min: 140, max: () => main.clientWidth - 288 },
        { handle: document.getElementById('terminalDivider'), panel: edit, axis: 'y', prop: '--editor-height', min: 100, max: () => workspace.clientHeight - 88 }
    ];
    let frame = 0;
    function relayout() { if (!frame)
        frame = requestAnimationFrame(() => { frame = 0; if (editor)
            editor.layout(); }); }
    function size(s) { return s.axis === 'x' ? s.panel.getBoundingClientRect().width : s.panel.getBoundingClientRect().height; }
    function apply(s, n) { root.style.setProperty(s.prop, clamp(n, s.min, s.max()) + 'px'); relayout(); }
    for (const s of settings) {
        const h = s.handle;
        let drag = null;
        h.addEventListener('pointerdown', e => {
            if (!desktop() || s.panel.hidden || e.button !== 0 || e.target.closest('button'))
                return;
            e.preventDefault();
            drag = { id: e.pointerId, start: s.axis === 'x' ? e.clientX : e.clientY, size: size(s) };
            h.setPointerCapture(e.pointerId);
            h.classList.add('dragging');
            document.body.style.userSelect = 'none';
        });
        h.addEventListener('pointermove', e => { if (drag && drag.id === e.pointerId)
            apply(s, drag.size + (s.axis === 'x' ? e.clientX : e.clientY) - drag.start); });
        function finish(e) { if (!drag || drag.id !== e.pointerId)
            return; drag = null; h.classList.remove('dragging'); document.body.style.userSelect = ''; relayout(); }
        for (const event of ['pointerup', 'pointercancel', 'lostpointercapture'])
            h.addEventListener(event, finish);
        h.addEventListener('keydown', e => { if (!desktop() || e.target !== h)
            return; const keys = s.axis === 'x' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown']; if (keys.includes(e.key)) {
            e.preventDefault();
            apply(s, size(s) + (e.key === keys[0] ? -16 : 16));
        } });
    }
    function fit() { if (desktop()) {
        for (const s of settings)
            if (!s.panel.hidden && root.style.getPropertyValue(s.prop))
                apply(s, size(s));
    } relayout(); }
    window.addEventListener('resize', fit);
    document.getElementById('sidebarToggle').addEventListener('click', () => requestAnimationFrame(fit));
})();
