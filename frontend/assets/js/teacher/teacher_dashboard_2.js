if (ACG.user()?.role !== 'teacher')
    location.replace('Login Interface.html');
else {
    const t = location.hash.slice(1);
    if (['materials', 'problems', 'grades'].includes(t))
        switchTab(t);
    window.addEventListener('hashchange', () => { const t = location.hash.slice(1); if (['materials', 'problems', 'grades'].includes(t))
        switchTab(t); });
}
