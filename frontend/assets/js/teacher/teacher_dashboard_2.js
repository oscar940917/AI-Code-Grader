if (ACG.user()?.role !== 'teacher') {
    location.replace('/login');
} else {
    const t = location.hash.slice(1);
    if (['materials', 'problems', 'grades'].includes(t)) {
        switchTab(t);
    }
    window.addEventListener('hashchange', () => {
        const tab = location.hash.slice(1);
        if (['materials', 'problems', 'grades'].includes(tab)) {
            switchTab(tab);
        }
    });
}
