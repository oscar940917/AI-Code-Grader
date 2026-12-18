// /student/exam - Standalone student exam list page (active / upcoming / ended + attempt status)
const sessionReady = ACG.user()?.role === 'student'
  ? Promise.resolve(ACG.user())
  : ACG.ensureSession(['student']);

const $ = (id) => document.getElementById(id);

const PHASE_META = {
  active: { label: '進行中', order: 0, cls: 'phase-active' },
  upcoming: { label: '尚未開始', order: 1, cls: 'phase-upcoming' },
  ended: { label: '已結束', order: 2, cls: 'phase-ended' },
  unscheduled: { label: '尚未排程', order: 3, cls: 'phase-ended' },
};

const ATTEMPT_META = {
  draft: { label: '作答中', cls: 'attempt-pending' },
  queued: { label: '等待評分', cls: 'attempt-pending' },
  grading: { label: '評分中', cls: 'attempt-pending' },
  review: { label: '待教師複核', cls: 'attempt-pending' },
  failed: { label: '評分異常', cls: 'attempt-failed' },
  confirmed: { label: '已出分', cls: 'attempt-confirmed' },
};

let allExamEntries = [];
let activePhase = 'all';

function getExamMaxScore(exam) {
  return (exam?.questions || []).reduce((sum, q) => sum + Number(q?.points || 0), 0);
}

function getExamDescription(exam) {
  return String(exam?.description ?? exam?.desc ?? '').trim();
}

function isExamGraded(entry) {
  const rec = entry?.record;
  return Boolean(
    rec
    && rec.status === 'confirmed'
    && rec.score !== null
    && rec.score !== undefined
    && Number.isFinite(Number(rec.score))
  );
}

function updatePhaseTabCounts() {
  const counts = {
    all: allExamEntries.length,
    active: allExamEntries.filter((e) => e.phase === 'active').length,
    upcoming: allExamEntries.filter((e) => e.phase === 'upcoming').length,
    ended: allExamEntries.filter((e) => e.phase === 'ended').length,
    graded: allExamEntries.filter((e) => isExamGraded(e)).length,
    ungraded: allExamEntries.filter((e) => !isExamGraded(e)).length,
  };
  const labels = {
    all: '全部',
    active: '進行中',
    upcoming: '尚未開始',
    ended: '已結束',
    graded: '已評分',
    ungraded: '未評分',
  };
  $('phaseTabs')?.querySelectorAll('button[data-phase]').forEach((btn) => {
    const key = btn.dataset.phase || 'all';
    const base = labels[key] || btn.textContent;
    btn.replaceChildren();
    btn.append(document.createTextNode(base + ' '));
    const badge = document.createElement('span');
    badge.className = 'exam-tab-count';
    badge.textContent = String(counts[key] ?? 0);
    btn.append(badge);
  });
}

function renderExamCards() {
  const container = $('examCardsContainer');
  const query = ($('examSearchInput')?.value || '').trim().toLowerCase();

  const filtered = allExamEntries.filter((entry) => {
    if (activePhase === 'graded') {
      if (!isExamGraded(entry)) return false;
    } else if (activePhase === 'ungraded') {
      if (isExamGraded(entry)) return false;
    } else if (activePhase !== 'all' && entry.phase !== activePhase) {
      return false;
    }
    if (query) {
      const title = String(entry.exam.title || '').toLowerCase();
      const desc = getExamDescription(entry.exam).toLowerCase();
      if (!title.includes(query) && !desc.includes(query)) return false;
    }
    return true;
  });

  if ($('examCountHint')) {
    $('examCountHint').textContent = `顯示 ${filtered.length} / ${allExamEntries.length} 場`;
  }

  container.replaceChildren();
  if (!filtered.length) {
    const empty = document.createElement('div');
    empty.className = 'exam-empty-box';
    empty.textContent = allExamEntries.length
      ? '沒有符合目前篩選條件的考試測驗。'
      : '目前尚無已發布的線上測驗。';
    container.append(empty);
    return;
  }

  for (const entry of filtered) {
    const { exam, phase, record } = entry;
    const phaseMeta = PHASE_META[phase] || PHASE_META.unscheduled;
    const maxScore = getExamMaxScore(exam);
    const qCount = Array.isArray(exam.questions) ? exam.questions.length : 0;

    const card = document.createElement('article');
    card.className = `exam-card ${phaseMeta.cls}`;

    const main = document.createElement('div');
    main.className = 'exam-card-main';

    const head = document.createElement('div');
    head.className = 'exam-card-head';

    const title = document.createElement('h2');
    title.className = 'exam-card-title';
    title.textContent = exam.title || '未命名測驗';

    const phasePill = document.createElement('span');
    phasePill.className = `exam-pill ${phaseMeta.cls}`;
    phasePill.textContent = phaseMeta.label;

    const attemptInfo = record
      ? (ATTEMPT_META[record.status] || { label: record.status || '已作答', cls: 'attempt-pending' })
      : { label: '尚未作答', cls: 'attempt-none' };
    const attemptPill = document.createElement('span');
    attemptPill.className = `exam-pill ${attemptInfo.cls}`;
    attemptPill.textContent = attemptInfo.label;

    head.append(title, phasePill, attemptPill);

    const meta = document.createElement('div');
    meta.className = 'exam-card-meta';
    const startText = ACG.formatLocalDateTime(exam.start);
    const endText = ACG.formatLocalDateTime(exam.end);
    const mTime = document.createElement('span');
    mTime.textContent = `時間：${startText} ～ ${endText}`;
    const mQ = document.createElement('span');
    mQ.textContent = `共 ${qCount} 題（滿分 ${maxScore} 分）`;
    meta.append(mTime, mQ);

    main.append(head);

    const descText = getExamDescription(exam);
    if (descText) {
      const descEl = document.createElement('p');
      descEl.className = 'exam-card-desc';
      descEl.textContent = descText;
      main.append(descEl);
    }

    main.append(meta);

    const actions = document.createElement('div');
    actions.className = 'exam-card-actions';

    const isConfirmed = record && record.status === 'confirmed' && record.score !== null && record.score !== undefined;
    if (isConfirmed) {
      const scoreChip = document.createElement('span');
      scoreChip.className = 'exam-score-chip';
      scoreChip.textContent = `${record.score} / ${maxScore} 分`;
      actions.append(scoreChip);
    }

    if (phase === 'active') {
      if (!record || record.status === 'draft') {
        const startLink = document.createElement('a');
        startLink.className = 'exam-btn primary-cta';
        startLink.href = ACG.link('/student/exam/entry', 'exam', exam.uuid);
        startLink.textContent = record?.status === 'draft' ? '▶ 繼續作答' : '▶ 開始考試';
        actions.append(startLink);
      } else {
        const statLink = document.createElement('a');
        statLink.className = 'exam-btn secondary';
        statLink.href = ACG.link('/exam/statistics', 'exam', exam.uuid);
        statLink.textContent = isConfirmed ? '檢視成績與明細' : '查看評分狀態';
        actions.append(statLink);
      }
    } else if (phase === 'upcoming') {
      const previewLink = document.createElement('a');
      previewLink.className = 'exam-btn secondary';
      previewLink.href = ACG.link('/student/exam/entry', 'exam', exam.uuid);
      previewLink.textContent = '考前預覽';
      actions.append(previewLink);
    } else if (phase === 'ended' && record) {
      const statLink = document.createElement('a');
      statLink.className = 'exam-btn secondary';
      statLink.href = ACG.link('/exam/statistics', 'exam', exam.uuid);
      statLink.textContent = isConfirmed ? '檢視成績與明細' : '查看紀錄';
      actions.append(statLink);
    }

    card.append(main, actions);
    container.append(card);
  }
}

async function loadExams() {
  $('statusMsg').textContent = '載入測驗清單中...';
  try {
    const res = await Portal.request('/exams');
    const published = (res.data || []).filter((e) => e.status === 'published');

    // Fetch student's own attempt status for each published exam in parallel
    const settled = await Promise.allSettled(
      published.map((exam) =>
        Portal.request('/exams/' + encodeURIComponent(exam.uuid) + '/results')
          .then((r) => ({ exam, record: (r.data || [])[0] || null }))
          .catch(() => ({ exam, record: null }))
      )
    );

    allExamEntries = settled
      .filter((s) => s.status === 'fulfilled')
      .map((s) => {
        const { exam, record } = s.value;
        return {
          exam,
          record,
          phase: ACG.getExamPhase(exam),
        };
      })
      .sort((a, b) => {
        const oa = (PHASE_META[a.phase] || PHASE_META.unscheduled).order;
        const ob = (PHASE_META[b.phase] || PHASE_META.unscheduled).order;
        if (oa !== ob) return oa - ob;
        const ta = new Date(a.exam.start || a.exam.created_at || 0).getTime();
        const tb = new Date(b.exam.start || b.exam.created_at || 0).getTime();
        return tb - ta;
      });

    $('kpiActive').textContent = String(allExamEntries.filter((e) => e.phase === 'active').length);
    $('kpiUpcoming').textContent = String(allExamEntries.filter((e) => e.phase === 'upcoming').length);
    $('kpiEnded').textContent = String(allExamEntries.filter((e) => e.phase === 'ended').length);
    $('kpiAttempted').textContent = String(allExamEntries.filter((e) => Boolean(e.record)).length);

    updatePhaseTabCounts();
    renderExamCards();
    $('statusMsg').textContent = `最後更新：${ACG.formatLocalDateTime(new Date())}`;
  } catch (err) {
    $('statusMsg').textContent = err.message || '載入測驗失敗';
  }
}

$('phaseTabs')?.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-phase]');
  if (!btn) return;
  activePhase = btn.dataset.phase || 'all';
  $('phaseTabs').querySelectorAll('button[data-phase]').forEach((b) => {
    b.classList.toggle('is-active', b === btn);
  });
  renderExamCards();
});

$('examSearchInput')?.addEventListener('input', renderExamCards);
$('refreshExamsBtn')?.addEventListener('click', loadExams);

sessionReady.then((u) => {
  if (u) loadExams();
});
