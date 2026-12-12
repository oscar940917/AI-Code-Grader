const current = ACG.user();
if (!current || !['teacher', 'admin'].includes(current.role)) {
    location.replace('/login');
}
