if (ACG.user()?.role === 'teacher') {
    location.replace('/teacher/grades' + location.search);
}
