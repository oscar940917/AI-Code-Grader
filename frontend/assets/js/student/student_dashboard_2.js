// /student/dashboard - Pure student overview & learning insights dashboard
(() => {
  // Backwards-compatible deep-link redirects for old hash routes
  function handleLegacyHash() {
    const hash = location.hash.slice(1);
    if (hash === 'exam') {
      location.replace('/student/exam');
      return true;
    }
    if (hash === 'materials') {
      location.replace('/student/materials');
      return true;
    }
    return false;
  }
  if (handleLegacyHash()) return;
  addEventListener('hashchange', handleLegacyHash);

  const $ = (id) => document.getElementById(id);
  const user = ACG.user();
  if (!user) return;

  // Populate student profile hero
  const displayName = String(user.name || user.username || '同學');
  if ($('heroAvatar')) $('heroAvatar').textContent = displayName.slice(0, 1);
  if ($('heroGreeting')) $('heroGreeting').textContent = `歡迎回來，${displayName}`;
  if ($('heroMeta')) {
    const parts = [];
    if (user.username) parts.push(`帳號：${user.username}`);
    if (user.email) parts.push(user.email);
    parts.push('身分：學生');
    $('heroMeta').textContent = parts.join(' · ');
  }

  function renderUpcomingExams(examEntries) {
    const box = $('upcomingExamsList');
    if (!box) return;
    box.replaceChildren();

    const reminders = examEntries
      .filter((e) => e.phase === 'active' || e.phase === 'upcoming')
      .sort((a, b) => {
        if (a.phase !== b.phase) return a.phase === 'active' ? -1 : 1;
        return new Date(a.exam.start || 0).getTime() - new Date(b.exam.start || 0).getTime();
      })
      .slice(0, 5);

    if (!reminders.length) {
      const empty = document.createElement('div');
      empty.className = 'dash-empty';
      empty.textContent = '目前沒有進行中或即將開始的正式測驗。';
      box.append(empty);
      return;
    }

    for (const { exam, phase, record } of reminders) {
      const row = document.createElement('div');
      row.className = 'dash-item';

      const main = document.createElement('div');
      main.className = 'dash-item-main';
      const title = document.createElement('div');
      title.className = 'dash-item-title';
      title.textContent = exam.title || '未命名測驗';
      const meta = document.createElement('div');
      meta.className = 'dash-item-meta';
      meta.textContent = `${ACG.formatLocalDateTime(exam.start)} ～ ${ACG.formatLocalDateTime(exam.end)} · ${(exam.questions || []).length} 題`;
      main.append(title, meta);

      const right = document.createElement('div');
      right.className = 'dash-item-right';
      const badge = document.createElement('span');
      badge.className = `dash-badge ${phase === 'active' ? 'is-active' : 'is-upcoming'}`;
      badge.textContent = phase === 'active' ? '進行中' : '尚未開始';
      right.append(badge);

      if (phase === 'active' && (!record || record.status === 'draft')) {
        const cta = document.createElement('a');
        cta.className = 'dash-mini-cta';
        cta.href = ACG.link('/student/exam/entry', 'exam', exam.uuid);
        cta.textContent = record?.status === 'draft' ? '繼續作答' : '▶ 開始考試';
        right.append(cta);
      }

      row.append(main, right);
      box.append(row);
    }
  }

  function renderRecentGrades(gradeItems) {
    const box = $('recentGradesList');
    if (!box) return;
    box.replaceChildren();

    const sorted = [...gradeItems]
      .sort((a, b) => (b.time || 0) - (a.time || 0))
      .slice(0, 5);

    if (!sorted.length) {
      const empty = document.createElement('div');
      empty.className = 'dash-empty';
      empty.textContent = '尚未有已確認的成績動態，完成練習或測驗後將顯示於此。';
      box.append(empty);
      return;
    }

    for (const item of sorted) {
      const row = document.createElement('div');
      row.className = 'dash-item';

      const main = document.createElement('div');
      main.className = 'dash-item-main';
      const title = document.createElement('div');
      title.className = 'dash-item-title';
      title.textContent = item.title;
      const meta = document.createElement('div');
      meta.className = 'dash-item-meta';
      meta.textContent = `${item.kind} · ${item.timeText}`;
      main.append(title, meta);

      const right = document.createElement('div');
      right.className = 'dash-item-right';
      const isPass = item.max > 0 && ((item.score / item.max) * 100) >= 60;
      const pill = document.createElement('span');
      pill.className = `dash-badge ${isPass ? 'is-pass' : 'is-fail'}`;
      pill.textContent = item.max > 0 ? `${item.score} / ${item.max}` : `${item.score} 分`;
      right.append(pill);

      if (item.href) {
        const link = document.createElement('a');
        link.className = 'dash-panel-link';
        link.href = item.href;
        link.textContent = '明細';
        right.append(link);
      }

      row.append(main, right);
      box.append(row);
    }
  }

  async function loadDashboard() {
    if ($('dashStatus')) $('dashStatus').textContent = '正在同步最新學習與測驗資訊...';
    try {
      const [examsRes, gradesRes, subsRes, questionsRes] = await Promise.allSettled([
        Portal.request('/exams'),
        Portal.request('/grades'),
        Portal.request('/submissions'),
        Portal.request('/questions'),
      ]);

      const publishedExams = examsRes.status === 'fulfilled'
        ? (examsRes.value.data || []).filter((e) => e.status === 'published')
        : [];
      const bankGrades = gradesRes.status === 'fulfilled' ? (gradesRes.value.data || []) : [];
      const submissions = subsRes.status === 'fulfilled' ? (subsRes.value.data || []) : [];
      const questions = questionsRes.status === 'fulfilled' ? (questionsRes.value.data || []) : [];

      const qMap = new Map(questions.map((q) => [q.uuid, q]));

      // Fetch student's own result per published exam
      const examResultsSettled = await Promise.allSettled(
        publishedExams.map((exam) =>
          Portal.request('/exams/' + encodeURIComponent(exam.uuid) + '/results')
            .then((r) => ({ exam, record: (r.data || [])[0] || null }))
            .catch(() => ({ exam, record: null }))
        )
      );

      const examEntries = examResultsSettled
        .filter((s) => s.status === 'fulfilled')
        .map((s) => ({
          exam: s.value.exam,
          record: s.value.record,
          phase: ACG.getExamPhase(s.value.exam),
        }));

      // Distinct completed questions (from submissions & grades)
      const solvedSet = new Set();
      submissions.forEach((s) => { if (s?.question_uuid) solvedSet.add(s.question_uuid); });
      bankGrades.forEach((g) => { if (g?.question_uuid) solvedSet.add(g.question_uuid); });

      // Valid score items for average percentage & recent feed
      const recentFeed = [];
      const validPcts = [];

      for (const { exam, record } of examEntries) {
        if (!record || record.status !== 'confirmed') continue;
        const score = Number(record.score);
        const max = (exam.questions || []).reduce((sum, q) => sum + Number(q?.points || 0), 0);
        if (!Number.isFinite(score)) continue;
        if (max > 0) validPcts.push((score / max) * 100);
        recentFeed.push({
          kind: '正式測驗',
          title: exam.title || '未命名測驗',
          score,
          max,
          time: new Date(record.updated_at || exam.end || 0).getTime(),
          timeText: ACG.formatLocalDateTime(record.updated_at || exam.end),
          href: ACG.link('/exam/statistics', 'exam', exam.uuid),
        });
      }

      for (const g of bankGrades) {
        const score = Number(g.score ?? g.result?.score);
        if (!Number.isFinite(score)) continue;
        const q = qMap.get(g.question_uuid);
        const max = Number(q?.grades?.total ?? g.max_score ?? 100);
        if (max > 0) validPcts.push((score / max) * 100);
        recentFeed.push({
          kind: '題庫練習',
          title: q?.title || g.question_title || '題庫題目',
          score,
          max: max > 0 ? max : 100,
          time: new Date(g.updated_at || g.created_at || 0).getTime(),
          timeText: ACG.formatLocalDateTime(g.updated_at || g.created_at),
          href: '/student/grades',
        });
      }

      const activeExamCount = examEntries.filter((e) => e.phase === 'active').length;
      if ($('kpiSolvedCount')) $('kpiSolvedCount').textContent = String(solvedSet.size);
      if ($('kpiSolvedHint')) $('kpiSolvedHint').textContent = `共 ${submissions.length} 筆繳交紀錄`;
      if ($('kpiAvgScore')) {
        $('kpiAvgScore').textContent = validPcts.length
          ? `${(validPcts.reduce((a, b) => a + b, 0) / validPcts.length).toFixed(1)}%`
          : '—';
      }
      if ($('kpiAvgHint')) {
        $('kpiAvgHint').textContent = validPcts.length ? `採計 ${validPcts.length} 筆已確認成績` : '尚無已確認成績';
      }
      if ($('kpiActiveExams')) $('kpiActiveExams').textContent = String(activeExamCount);
      if ($('kpiTotalExams')) $('kpiTotalExams').textContent = String(examEntries.length);

      renderUpcomingExams(examEntries);
      renderRecentGrades(recentFeed);

      if ($('dashStatus')) {
        $('dashStatus').textContent = `最後更新：${ACG.formatLocalDateTime(new Date())}`;
      }
    } catch (err) {
      if ($('dashStatus')) $('dashStatus').textContent = err.message || '載入儀表板資料失敗';
    }
  }

  $('refreshDashBtn')?.addEventListener('click', loadDashboard);
  loadDashboard();
})();
