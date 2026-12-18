const current = ACG.user();
if (!current || !['teacher', 'admin'].includes(current.role)) {
    ACG.ensureSession(['teacher', 'admin']);
}
