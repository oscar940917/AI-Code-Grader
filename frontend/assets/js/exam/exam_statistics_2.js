// /exam/statistics - Clean structured grade report (never dumps raw JSON to students)
const $ = id => document.getElementById(id);
const teacher = ['teacher', 'admin'].includes(ACG.user()?.role);
let exams = [];
// Persist user-expanded code <details> panels & selected rule highlights across 15s auto-refreshes
const openCodeDetails = new Set();
const selectedRuleKeys = new Map();

const STATUS_META = {
    draft: { label: '作答中', badgeCls: 'badge-pending' },
    queued: { label: '等待評分', badgeCls: 'badge-pending' },
    grading: { label: '評分中', badgeCls: 'badge-pending' },
    failed: { label: '評分異常', badgeCls: 'badge-failed' },
    review: { label: '待教師複核', badgeCls: 'badge-pending' },
    confirmed: { label: '已確認', badgeCls: 'badge-confirmed' },
};

function getScoreTier(score, maxScore) {
    const s = Number(score);
    const m = Number(maxScore);
    if (!Number.isFinite(s) || !Number.isFinite(m) || m <= 0) return 'pending';
    const ratio = s / m;
    if (ratio >= 1) return 'full';
    if (ratio >= 0.7) return 'mid';
    return 'low';
}

function extractDisplayTestCases(item) {
    if (Array.isArray(item?.test_cases) && item.test_cases.length) {
        return item.test_cases.map((tc, idx) => ({
            index: tc.index ?? (idx + 1),
            input: String(tc.input ?? ''),
            expected: String(tc.expected ?? ''),
            actual: String(tc.actual ?? ''),
            passed: Boolean(tc.passed),
            error: tc.error || null,
            hidden: false,
        }));
    }
    const rawCases = item?.sandbox?.case_outputs;
    if (Array.isArray(rawCases) && rawCases.length) {
        return rawCases
            .filter((tc) => teacher || !tc?.hidden)
            .map((tc, idx) => ({
                index: idx + 1,
                input: String(tc.input ?? ''),
                expected: String(tc.expected ?? tc.standardOutput ?? ''),
                actual: String(tc.actual ?? tc.userOutput ?? ''),
                passed: Boolean(tc.passed),
                error: tc.error || null,
                hidden: Boolean(tc.hidden),
            }));
    }
    return [];
}

function renderTestCasesSection(item) {
    const cases = extractDisplayTestCases(item);
    const hiddenSummary = item?.hidden_tests_summary;
    if (!cases.length && !(hiddenSummary && hiddenSummary.total > 0)) return null;

    const wrap = document.createElement('div');
    wrap.className = 'report-tests-section';

    const head = document.createElement('div');
    head.className = 'report-tests-head';

    const title = document.createElement('div');
    title.className = 'report-tests-title';
    title.textContent = '測資輸入與輸出比對';
    head.append(title);

    const pills = document.createElement('div');
    pills.className = 'report-tests-pills';
    if (cases.length) {
        const passedCnt = cases.filter((c) => c.passed).length;
        const p = document.createElement('span');
        p.className = `report-test-summary-pill ${passedCnt === cases.length ? 'is-pass' : 'is-fail'}`;
        p.textContent = `公開測資通過 ${passedCnt} / ${cases.length} 筆`;
        pills.append(p);
    }
    if (!teacher && hiddenSummary && hiddenSummary.total > 0) {
        const hp = document.createElement('span');
        hp.className = `report-test-summary-pill ${hiddenSummary.passed === hiddenSummary.total ? 'is-pass' : 'is-fail'}`;
        hp.textContent = `隱藏測資通過 ${hiddenSummary.passed} / ${hiddenSummary.total} 筆`;
        pills.append(hp);
    }
    head.append(pills);
    wrap.append(head);

    if (cases.length) {
        const list = document.createElement('div');
        list.className = 'report-tests-list';

        cases.forEach((tc) => {
            const card = document.createElement('div');
            card.className = `report-test-card ${tc.passed ? 'is-pass' : 'is-fail'}`;

            const cHead = document.createElement('div');
            cHead.className = 'report-test-card-head';

            const cName = document.createElement('span');
            cName.className = 'report-test-name';
            cName.textContent = `測資 #${tc.index}`;
            cHead.append(cName);

            const badges = document.createElement('div');
            badges.className = 'report-test-badges';
            if (teacher && tc.hidden) {
                const hTag = document.createElement('span');
                hTag.className = 'report-test-badge is-hidden';
                hTag.textContent = '隱藏測資';
                badges.append(hTag);
            }
            const statusTag = document.createElement('span');
            statusTag.className = `report-test-badge ${tc.passed ? 'is-pass' : 'is-fail'}`;
            statusTag.textContent = tc.passed ? '通過 ✓' : '未通過 ✗';
            badges.append(statusTag);
            cHead.append(badges);
            card.append(cHead);

            const ioGrid = document.createElement('div');
            ioGrid.className = 'report-test-io-grid';

            const makeIoCol = (label, value, emptyHint) => {
                const col = document.createElement('div');
                col.className = 'report-test-io-col';
                const lbl = document.createElement('div');
                lbl.className = 'report-test-io-label';
                lbl.textContent = label;
                const pre = document.createElement('pre');
                pre.className = 'report-test-io-pre';
                if (value === '') {
                    pre.classList.add('is-empty');
                    pre.textContent = emptyHint;
                } else {
                    pre.textContent = value;
                }
                col.append(lbl, pre);
                return col;
            };

            ioGrid.append(
                makeIoCol('輸入 (stdin)', tc.input, '（無輸入）'),
                makeIoCol('預期輸出 (expected)', tc.expected, '（空字串）'),
                makeIoCol('實際輸出 (actual)', tc.actual, '（無輸出）')
            );
            card.append(ioGrid);

            if (tc.error) {
                const err = document.createElement('div');
                err.className = 'report-test-err';
                err.textContent = `執行錯誤：${tc.error}`;
                card.append(err);
            }

            list.append(card);
        });

        wrap.append(list);
    }

    return wrap;
}

function renderStudentCard(record, exam, maxScore) {
    const st = STATUS_META[record.status] || { label: record.status || '未知', badgeCls: 'badge-pending' };
    const isConfirmed = record.status === 'confirmed' && record.score !== null && record.score !== undefined;
    const tier = isConfirmed ? getScoreTier(record.score, maxScore) : 'pending';
    const pct = isConfirmed && maxScore > 0
        ? Math.min(100, Math.max(0, (Number(record.score) / maxScore) * 100))
        : 0;

    const card = document.createElement('article');
    card.className = 'report-card';

    // Header: student name + status badge
    const header = document.createElement('div');
    header.className = 'report-header';

    const left = document.createElement('div');
    const h2 = document.createElement('h2');
    h2.className = 'report-student';
    h2.textContent = record.username || '我的成績';

    const meta = document.createElement('p');
    meta.className = 'report-meta';
    meta.textContent = `測驗：${exam.title} · 更新時間：${ACG.formatLocalDateTime(record.updated_at)}`;
    left.append(h2, meta);

    const badge = document.createElement('span');
    badge.className = `report-badge ${st.badgeCls}`;
    badge.textContent = st.label;

    header.append(left, badge);
    card.append(header);

    // Total score banner
    const banner = document.createElement('div');
    banner.className = 'report-total-banner';

    const totalLbl = document.createElement('span');
    totalLbl.className = 'report-total-label';
    totalLbl.textContent = '最終成績';

    const totalVal = document.createElement('strong');
    totalVal.className = `report-total-value is-${tier}`;
    totalVal.textContent = isConfirmed
        ? `${record.score} / ${maxScore}`
        : (record.status === 'failed' ? '評分異常' : `${st.label}`);

    banner.append(totalLbl, totalVal);

    if (isConfirmed) {
        const prog = document.createElement('div');
        prog.className = 'report-progress';
        const bar = document.createElement('div');
        bar.className = `report-progress-bar is-${tier}`;
        bar.style.width = `${pct}%`;
        prog.append(bar);
        banner.append(prog);
    }
    card.append(banner);

    // Per-question structured items (sanitized server response; never raw JSON)
    const items = Array.isArray(record.result?.items) ? record.result.items : [];
    const questions = Array.isArray(exam.questions) ? exam.questions : [];
    const qCount = Math.max(items.length, questions.length);

    if (isConfirmed && qCount > 0) {
        const qList = document.createElement('div');
        qList.className = 'report-questions';

        for (let i = 0; i < qCount; i++) {
            const item = items[i] || null;
            const q = questions[i] || null;
            const qMax = Number(item?.max_points ?? q?.points ?? 0);
            const qScore = item?.score !== undefined && item?.score !== null ? Number(item.score) : null;
            const qTier = qScore !== null ? getScoreTier(qScore, qMax) : 'pending';

            const qCard = document.createElement('div');
            qCard.className = 'report-q-item';

            const qHead = document.createElement('div');
            qHead.className = 'report-q-head';

            const qTitle = document.createElement('div');
            qTitle.className = 'report-q-title';
            qTitle.textContent = `第 ${i + 1} 題 · ${item?.title || q?.title || '未命名題目'}`;
            qHead.append(qTitle);

            if (qScore !== null && Number.isFinite(qScore)) {
                const pill = document.createElement('span');
                pill.className = `report-badge tier-${qTier}`;
                pill.textContent = `${qScore} / ${qMax}`;
                qHead.append(pill);
            }
            qCard.append(qHead);

            const code = record.answers?.[i];
            const panelKey = `${exam.uuid}:${record.uuid || record.user_uuid || 'me'}:${i}`;
            let detailsEl = null;
            let viewerEl = null;
            if (typeof code === 'string') {
                detailsEl = document.createElement('details');
                detailsEl.className = 'report-code-details';
                // Restore previously opened state so periodic refreshes NEVER auto-collapse the code panel
                if (openCodeDetails.has(panelKey)) {
                    detailsEl.open = true;
                }
                const sum = document.createElement('summary');
                sum.textContent = '檢視我提交的程式碼';
                viewerEl = ACGCode.createViewer(code, {
                    language: 'C/C++',
                    emptyText: '（本題未作答）',
                    maxHeight: '320px',
                });
                detailsEl.append(sum, viewerEl);
            }

            const lineBinder = viewerEl
                ? ACGCode.createLineBinder(viewerEl, {
                    onBeforeHighlight: () => {
                        if (detailsEl && !detailsEl.open) {
                            detailsEl.open = true;
                            openCodeDetails.add(panelKey);
                        }
                    },
                    onSelectionChange: (selectedKey) => {
                        if (selectedKey) selectedRuleKeys.set(panelKey, selectedKey);
                        else selectedRuleKeys.delete(panelKey);
                    },
                })
                : null;

            // Compile error box (student-safe sanitized stderr + clickable error lines)
            const compileErr = item?.compile_error || null;
            const compileLines = compileErr
                ? ACGCode.sanitizeLineNumbers(
                    Array.isArray(compileErr.error_lines) && compileErr.error_lines.length
                        ? compileErr.error_lines
                        : ACGCode.extractCompileErrorLines(compileErr.message)
                )
                : [];
            if (compileErr && compileErr.message) {
                const errBox = document.createElement('div');
                errBox.className = 'report-compile-error';
                const errHead = document.createElement('div');
                errHead.className = 'report-compile-head';
                const errLbl = document.createElement('strong');
                errLbl.textContent = '編譯錯誤訊息';
                errHead.append(errLbl);
                const errBody = document.createElement('div');
                errBody.className = 'report-compile-body';
                errBody.textContent = compileErr.message;
                errBox.append(errHead, errBody);
                if (lineBinder && compileLines.length) {
                    lineBinder.bind(errBox, compileLines, { mode: 'error', badgeTarget: errHead, key: 'compile' });
                }
                qCard.append(errBox);
            }

            // Per-rule breakdown table (supports both error_lines & positive highlight_lines)
            const breakdown = Array.isArray(item?.breakdown) ? item.breakdown : [];
            if (breakdown.length) {
                const table = document.createElement('table');
                table.className = 'report-breakdown-table';
                const thead = document.createElement('thead');
                thead.innerHTML = '<tr><th>評分規則</th><th>得分</th><th>評語與修正建議</th></tr>';
                table.append(thead);

                const tbody = document.createElement('tbody');
                breakdown.forEach((b, bIdx) => {
                    const tr = document.createElement('tr');
                    const tdRule = document.createElement('td');
                    const isAuto = b.type === 'auto_test';
                    const pill = document.createElement('span');
                    pill.className = `report-rule-pill ${isAuto ? 'is-auto' : 'is-ai'}`;
                    pill.textContent = isAuto ? '自動測資' : 'AI 評斷';
                    const ruleTxt = document.createElement('span');
                    ruleTxt.textContent = b.rule || `規則 ${(b.rule_index ?? bIdx) + 1}`;
                    tdRule.append(pill, ruleTxt);

                    const { lines: resolvedLines, mode: resolvedMode } = ACGCode.resolveRuleHighlight(b, compileLines);
                    if (lineBinder && resolvedLines.length) {
                        lineBinder.bind(tr, resolvedLines, {
                            mode: resolvedMode,
                            badgeTarget: tdRule,
                            key: `rule:${b.rule_index ?? bIdx}`,
                        });
                    }

                    const tdScore = document.createElement('td');
                    tdScore.className = 'report-score-cell';
                    tdScore.textContent = `${b.earned_score ?? 0} / ${b.max_score ?? 0}`;

                    const tdReason = document.createElement('td');
                    tdReason.textContent = b.reason || '—';

                    tr.append(tdRule, tdScore, tdReason);
                    tbody.append(tr);
                });
                table.append(tbody);
                qCard.append(table);
            }

            const testsSection = renderTestCasesSection(item);
            if (testsSection) {
                qCard.append(testsSection);
            }

            if (item?.feedback && String(item.feedback).trim()) {
                const fb = document.createElement('div');
                fb.className = 'report-q-feedback';
                fb.textContent = String(item.feedback).trim();
                qCard.append(fb);
            }

            if (detailsEl) {
                if (lineBinder) {
                    // Restore previously selected rule highlight when panel was already open
                    const savedKey = selectedRuleKeys.get(panelKey);
                    if (detailsEl.open) {
                        if (savedKey) {
                            lineBinder.selectByKey(savedKey, { scroll: false, triggerBefore: false });
                        } else {
                            lineBinder.selectFirst({ scroll: false, triggerBefore: false });
                        }
                    }
                    detailsEl.addEventListener('toggle', () => {
                        if (detailsEl.open) {
                            openCodeDetails.add(panelKey);
                            if (!selectedRuleKeys.has(panelKey)) {
                                lineBinder.selectFirst({ scroll: false, triggerBefore: false });
                            }
                        } else {
                            openCodeDetails.delete(panelKey);
                        }
                    });
                }
                qCard.append(detailsEl);
            }

            qList.append(qCard);
        }

        card.append(qList);
    } else if (!isConfirmed) {
        const note = document.createElement('p');
        note.className = 'report-meta';
        note.style.marginTop = '14px';
        note.textContent = record.status === 'failed'
            ? '本場測驗評分發生異常，請靜候教師處理後重新查看。'
            : '成績尚未最終確認，確認後將在此顯示各題得分與回饋。';
        card.append(note);
    }

    return card;
}

async function render() {
    try {
        const examUuid = $('exams').value;
        const exam = exams.find(x => x.uuid === examUuid);
        if (!exam) return;

        const { data } = await Portal.request('/exams/' + encodeURIComponent(examUuid) + '/results');
        const maxScore = (exam.questions || []).reduce((s, q) => s + Number(q.points || 0), 0);

        $('rows').replaceChildren();
        if (!data || !data.length) {
            const empty = document.createElement('div');
            empty.className = 'report-empty';
            empty.textContent = '目前尚未有這場測驗的作答或成績紀錄。';
            $('rows').append(empty);
        } else {
            for (const record of data) {
                $('rows').append(renderStudentCard(record, exam, maxScore));
            }
        }
        $('status').textContent = '最後更新：' + ACG.formatLocalDateTime(new Date());
    } catch (e) {
        $('status').textContent = e.message;
    }
}

$('refresh').onclick = render;
$('exams').onchange = () => {
    const url = new URL(location.href);
    url.searchParams.set('exam', $('exams').value);
    history.replaceState(null, '', url.pathname + url.search);
    render();
};

Portal.request('/exams')
    .then(r => {
        exams = (r.data || []).filter(e => e.status === 'published');
        $('exams').replaceChildren();
        if (!exams.length) {
            $('exams').add(new Option('尚無已發布測驗', ''));
            $('status').textContent = '目前沒有可查詢的測驗。';
            return;
        }
        for (const e of exams) {
            $('exams').add(new Option(e.title, e.uuid));
        }
        const examUuid = new URLSearchParams(location.search).get('exam');
        if (examUuid && exams.some(e => e.uuid === examUuid)) {
            $('exams').value = examUuid;
        }
        render();
        setInterval(() => {
            if (!teacher) render();
        }, 15000);
    })
    .catch(e => {
        $('status').textContent = e.message;
    });
