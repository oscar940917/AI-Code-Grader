const draftKey = () => "acg_draft:" + JSON.stringify([ACG.user()?.uuid, exam?.uuid]);
const finishKey = () => "acg_finished:" + JSON.stringify([ACG.user()?.uuid, exam?.uuid]);

// Web Audio API siren synthesizer for #finishLocal (zero external audio files, safe autoplay handling)
const finishSiren = (() => {
    let ctx = null;
    let osc = null;
    let gain = null;
    let sweepTimer = null;
    let active = false;
    let highTone = false;

    function ensureContext() {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        if (!ctx) ctx = new AudioCtx();
        return ctx;
    }

    function start() {
        if (active) return;
        try {
            const audioCtx = ensureContext();
            if (!audioCtx) return;

            const launchOsc = () => {
                if (!active || osc) return;
                const now = audioCtx.currentTime;
                const nextOsc = audioCtx.createOscillator();
                const nextGain = audioCtx.createGain();

                nextOsc.type = 'triangle';
                nextOsc.frequency.setValueAtTime(660, now);

                // gentle fade-in to avoid clicks; moderate alert volume (~0.14)
                nextGain.gain.setValueAtTime(0.0001, now);
                nextGain.gain.exponentialRampToValueAtTime(0.14, now + 0.06);

                nextOsc.connect(nextGain);
                nextGain.connect(audioCtx.destination);
                nextOsc.start(now);

                osc = nextOsc;
                gain = nextGain;
                highTone = false;

                // smooth siren sweep alternating between 660Hz and 880Hz
                const stepSweep = () => {
                    if (!osc || !ctx || ctx.state !== 'running') return;
                    highTone = !highTone;
                    const t = ctx.currentTime;
                    osc.frequency.cancelScheduledValues(t);
                    osc.frequency.setValueAtTime(osc.frequency.value, t);
                    osc.frequency.linearRampToValueAtTime(highTone ? 880 : 660, t + 0.32);
                };
                stepSweep();
                sweepTimer = setInterval(stepSweep, 360);
            };

            active = true;
            if (audioCtx.state === 'suspended') {
                // safely swallow browser autoplay restriction errors so console stays clean
                audioCtx.resume().then(() => {
                    if (active && audioCtx.state === 'running') launchOsc();
                }).catch(() => {
                    active = false;
                });
            } else if (audioCtx.state === 'running') {
                launchOsc();
            }
        } catch {
            stop();
        }
    }

    function stop() {
        active = false;
        if (sweepTimer) {
            clearInterval(sweepTimer);
            sweepTimer = null;
        }
        const curOsc = osc;
        const curGain = gain;
        osc = null;
        gain = null;

        if (curOsc && curGain && ctx) {
            try {
                const now = ctx.currentTime;
                curGain.gain.cancelScheduledValues(now);
                curGain.gain.setValueAtTime(Math.max(0.0001, curGain.gain.value), now);
                curGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.04);
                curOsc.stop(now + 0.05);
                setTimeout(() => {
                    try { curOsc.disconnect(); } catch {}
                    try { curGain.disconnect(); } catch {}
                }, 80);
            } catch {
                try { curOsc.stop(); } catch {}
                try { curOsc.disconnect(); } catch {}
                try { curGain.disconnect(); } catch {}
            }
        }
    }

    return { start, stop };
})();

function saveExamDraft() {
    if (!exam || !editor || ACG.user()?.role !== 'student') return;
    drafts[qi] = editor.getValue();
    refreshExamStatus();
    try {
        ACG.write(draftKey(), drafts);
        document.getElementById('draftStatus').textContent = '草稿已儲存（本機） ' + new Date().toLocaleTimeString();
    } catch (e) {
        document.getElementById('draftStatus').textContent = '草稿儲存失敗';
    }
}

function submittedQuestions() {
    return new Set(ACG.latest().filter(s => s.examUuid === exam.uuid && s.student === ACG.user()?.uuid).map(s => s.q));
}

function refreshExamStatus() {
    if (!exam) return;
    const done = submittedQuestions();
    Array.from(sel.options).forEach((o, i) => o.textContent = (done.has(i) ? '✓ ' : '○ ') + exam.questions[i].title);
    document.querySelectorAll('.exam-question').forEach(b => {
        const i = Number(b.dataset.q);
        b.textContent = `第 ${i + 1} 題 · ${done.has(i) ? '已儲存' : drafts[i]?.trim() ? '作答中' : '未作答'}`;
        b.classList.toggle('current', i === qi);
    });
}

function tickExam() {
    if (!exam || !editor) return;
    const nowMs = Date.now();
    const startMs = ACG.parseUtcMs(exam.start);
    const endMs = ACG.parseUtcMs(exam.end);
    const remaining = Number.isFinite(endMs) ? Math.max(0, Math.ceil((endMs - nowMs) / 1000)) : 0;
    const notStarted = Number.isFinite(startMs) && nowMs < startMs;
    const closed = ACG.read(finishKey(), false) || exam.status !== 'published' || notStarted || !remaining || ACG.user()?.role !== 'student';

    document.getElementById('examClock').textContent = notStarted
        ? '尚未開始'
        : '剩餘 ' + Math.floor(remaining / 3600) + ':' + String(Math.floor(remaining / 60) % 60).padStart(2, '0') + ':' + String(remaining % 60).padStart(2, '0');
    editor.updateOptions({ readOnly: !!closed });
    document.querySelector('[onclick="submitAnswer()"]').disabled = !!closed;
    document.getElementById('finishLocal').disabled = !!closed;
    window.syncExamRunButtons?.(!!closed);
    if (closed) finishSiren.stop();
}

if (exam) {
    refreshExamStatus();
    const wrap = document.getElementById('finishAlertWrap');
    const b = document.getElementById('finishLocal');
    if (wrap) wrap.hidden = false;
    b.hidden = false;

    // bind siren lifecycle strictly to hover/focus on the stable wrapper & silence on leave/click/unload
    const hoverTarget = wrap || b;
    const tryStartSiren = () => {
        if (!b.hidden && !b.disabled) finishSiren.start();
    };
    hoverTarget.addEventListener('mouseenter', tryStartSiren);
    hoverTarget.addEventListener('mouseleave', () => finishSiren.stop());
    b.addEventListener('focus', tryStartSiren);
    b.addEventListener('blur', () => finishSiren.stop());
    b.addEventListener('pointerdown', () => finishSiren.stop());

    document.addEventListener('visibilitychange', () => {
        if (document.hidden) finishSiren.stop();
    });
    window.addEventListener('pagehide', () => finishSiren.stop());
    window.addEventListener('beforeunload', () => finishSiren.stop());

    b.onclick = async () => {
        finishSiren.stop();
        saveExamDraft();
        const missing = exam.questions.filter((q, i) => !drafts[i]?.trim()).length;
        if (confirm('尚有 ' + missing + ' 題空白。將儲存所有草稿並正式繳卷，確認？')) {
            b.disabled = true;
            try {
                for (let i = 0; i < exam.questions.length; i++) {
                    if (!(i in drafts)) continue;
                    const saved = await fetch('/api/v1/exams/' + encodeURIComponent(exam.uuid) + '/answer', {
                        method: 'POST',
                        credentials: 'include',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ q: i, code: drafts[i] })
                    });
                    if (!saved.ok) throw Error('第 ' + (i + 1) + ' 題儲存失敗，尚未繳卷');
                }
                const r = await fetch('/api/v1/exams/' + encodeURIComponent(exam.uuid) + '/finish', {
                    method: 'POST',
                    credentials: 'include'
                });
                if (!r.ok) throw Error((await r.json()).message);
                ACG.write(finishKey(), true);
                tickExam();
                location.href = '/exam/statistics?exam=' + encodeURIComponent(exam.uuid);
            } catch (e) {
                alert(e.message);
                b.disabled = false;
            }
        }
    };
    setInterval(tickExam, 1000);
}
