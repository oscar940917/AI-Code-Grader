let current = ACG.user();
const acgSessionReady = current
    ? Promise.resolve(current)
    : ACG.ensureSession(['teacher', 'admin', 'student']).then((restored) => {
        if (restored) current = restored;
        return restored;
    });
