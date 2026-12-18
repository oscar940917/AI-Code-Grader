// /student/exam/entry - Pre-Exam Preview Lobby & Safe Exam Workspace Launcher
const $ = id => document.getElementById(id);
const examUuid = new URLSearchParams(location.search).get('exam');

let previewData = null;
let clockOffsetMs = 0;
let countdownTimer = null;

function formatDuration(mins) {
    if (!Number.isFinite(Number(mins)) || Number(mins) <= 0) return '未設定';
    const m = Math.round(Number(mins));
    const h = Math.floor(m / 60);
    const rem = m % 60;
    if (h > 0 && rem > 0) return `${h} 小時 ${rem} 分鐘`;
    if (h > 0) return `${h} 小時`;
    return `${rem} 分鐘`;
}

function formatCountdown(ms) {
    const totalSec = Math.max(0, Math.ceil(ms / 1000));
    const days = Math.floor(totalSec / 86400);
    const hours = Math.floor((totalSec % 86400) / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    const pad = n => String(n).padStart(2, '0');
    return days > 0
        ? `${days} 天 ${pad(hours)}:${pad(mins)}:${pad(secs)}`
        : `${pad(hours)}:${pad(mins)}:${pad(secs)}`;
}

async function enterExamWorkspace() {
    const btn = $('enterExamBtn');
    if (btn) {
        btn.disabled = true;
        btn.textContent = '載入試題中...';
    }
    $('msg').textContent = '正在載入考試試題...';
    try {
        const r = await Portal.request('/exams/' + encodeURIComponent(examUuid));
        if (r.status !== 'draft') {
            return location.replace('/exam/statistics?exam=' + encodeURIComponent(examUuid));
        }
        sessionStorage.setItem('acg_live_exam', JSON.stringify(r.data));
        const u = ACG.user();
        const key = 'acg_draft:' + JSON.stringify([u?.uuid, examUuid]);
        ACG.write(key, { ...r.answers, ...ACG.read(key, {}) });
        ACG.write('acg_finished:' + JSON.stringify([u?.uuid, examUuid]), false);
        location.replace('/student/exam?exam=' + encodeURIComponent(examUuid));
    } catch (err) {
        $('msg').textContent = err.message || '無法進入考試';
        if (btn) {
            btn.disabled = false;
            btn.textContent = '▶ 進入開始考試';
        }
    }
}

function updateLiveState() {
    if (!previewData) return;
    const nowMs = Date.now() + clockOffsetMs;
    const startMs = ACG.parseUtcMs(previewData.start);
    const endMs = ACG.parseUtcMs(previewData.end);
    const badge = $('phaseBadge');
    const countdown = $('countdownBox');
    const enterBtn = $('enterExamBtn');
    const statsBtn = $('viewStatsBtn');

    const alreadySubmitted = Boolean(previewData.attempt_status && previewData.attempt_status !== 'draft');

    if (Number.isFinite(startMs) && nowMs < startMs) {
        badge.className = 'entry-phase-pill is-upcoming';
        badge.textContent = '尚未開始';
        badge.hidden = false;

        countdown.hidden = false;
        countdown.textContent = `距離考試開始還有：${formatCountdown(startMs - nowMs)}（開考後按鈕將自動啟用）`;

        enterBtn.hidden = false;
        enterBtn.disabled = true;
        enterBtn.textContent = '尚未開放作答';
        statsBtn.hidden = true;
    } else if (Number.isFinite(endMs) && nowMs >= endMs) {
        badge.className = 'entry-phase-pill is-ended';
        badge.textContent = '已結束';
        badge.hidden = false;

        countdown.hidden = false;
        countdown.textContent = '本場考試已結束，無法再進行作答。';

        enterBtn.hidden = true;
        if (previewData.attempt_status) {
            statsBtn.href = '/exam/statistics?exam=' + encodeURIComponent(examUuid);
            statsBtn.hidden = false;
        }
        if (countdownTimer) {
            clearInterval(countdownTimer);
            countdownTimer = null;
        }
    } else {
        badge.className = 'entry-phase-pill is-active';
        badge.textContent = '進行中';
        badge.hidden = false;

        countdown.hidden = !Number.isFinite(endMs);
        if (Number.isFinite(endMs)) {
            countdown.textContent = `考試進行中 · 距離結束剩餘：${formatCountdown(endMs - nowMs)}`;
        }

        if (alreadySubmitted) {
            enterBtn.hidden = true;
            statsBtn.href = '/exam/statistics?exam=' + encodeURIComponent(examUuid);
            statsBtn.hidden = false;
            $('msg').textContent = '您已完成本場考試交卷，可前往檢視評分狀態或成績明細。';
        } else {
            enterBtn.hidden = false;
            enterBtn.disabled = false;
            enterBtn.textContent = previewData.attempt_status === 'draft' ? '▶ 繼續作答' : '▶ 開始考試';
            statsBtn.hidden = true;
        }
    }
}

function renderPreview(data) {
    previewData = data;
    const serverMs = ACG.parseUtcMs(data.server_now);
    clockOffsetMs = Number.isFinite(serverMs) ? (serverMs - Date.now()) : 0;

    $('examTitle').textContent = data.title || '線上考試';
    $('kpiStart').textContent = ACG.formatLocalDateTime(data.start);
    $('kpiEnd').textContent = ACG.formatLocalDateTime(data.end);
    $('kpiDuration').textContent = formatDuration(data.duration_minutes);
    $('kpiTotals').textContent = `${data.question_count ?? 0} 題 / ${data.total_points ?? 0} 分`;

    const descText = String(data.description ?? data.desc ?? '').trim();
    $('examDesc').textContent = descText || '（本測驗未填寫額外說明，請依作答規則進行。）';

    const qList = $('questionSummaryList');
    qList.replaceChildren();
    const summaries = Array.isArray(data.questions_summary) ? data.questions_summary : [];
    if (!summaries.length) {
        const empty = document.createElement('div');
        empty.textContent = '尚未設定配分資訊。';
        qList.append(empty);
    } else {
        for (const q of summaries) {
            const chip = document.createElement('div');
            chip.className = 'entry-q-chip';
            const left = document.createElement('span');
            left.textContent = `第 ${q.index} 題`;
            const right = document.createElement('strong');
            right.textContent = `${q.points} 分`;
            chip.append(left, right);
            qList.append(chip);
        }
    }

    const rulesList = $('rulesList');
    rulesList.replaceChildren();
    for (const rule of (data.answering_rules || [])) {
        const li = document.createElement('li');
        li.textContent = rule;
        rulesList.append(li);
    }

    $('previewContent').hidden = false;
    $('msg').textContent = '';
    updateLiveState();
    if (countdownTimer) clearInterval(countdownTimer);
    countdownTimer = setInterval(updateLiveState, 1000);
}

$('enterExamBtn')?.addEventListener('click', enterExamWorkspace);

(async () => {
    const user = ACG.user()?.role === 'student'
        ? ACG.user()
        : await ACG.ensureSession(['student']);
    if (!user) return;

    if (!examUuid || !ACG.isUUID(examUuid)) {
        $('examTitle').textContent = '無效的考試連結';
        $('msg').textContent = '找不到指定的考試 UUID，請返回考試列表重新選擇。';
        return;
    }

    try {
        const res = await Portal.request('/exams/' + encodeURIComponent(examUuid) + '/preview');
        renderPreview(res.data);
    } catch (err) {
        $('examTitle').textContent = '無法載入考試資訊';
        $('msg').textContent = err.message || '載入考試預覽失敗';
    }
})();
