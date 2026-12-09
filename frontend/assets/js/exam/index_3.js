const sidebarToggle = document.getElementById('sidebarToggle');
const studentSidebar = document.getElementById('studentSidebar');
sidebarToggle.addEventListener('click', () => {
    studentSidebar.hidden = !studentSidebar.hidden;
    sessionStorage.setItem('acg_student_collapsed', studentSidebar.hidden ? '1' : '0');
    sidebarToggle.setAttribute('aria-expanded', String(!studentSidebar.hidden));
    sidebarToggle.textContent = studentSidebar.hidden ? '》' : '《';
    const label = studentSidebar.hidden ? '展開選單' : '收合選單';
    sidebarToggle.setAttribute('aria-label', label);
    sidebarToggle.title = label;
    document.getElementById('sidebarEdge').classList.toggle('is-collapsed', studentSidebar.hidden);
    requestAnimationFrame(() => { if (editor)
        editor.layout(); });
});
if (sessionStorage.getItem('acg_student_collapsed') === '1' && !studentSidebar.hidden)
    sidebarToggle.click();
