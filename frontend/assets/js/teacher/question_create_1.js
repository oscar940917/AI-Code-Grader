const current = ACG.user();
if (!current) {
    location.replace('/login');
}
