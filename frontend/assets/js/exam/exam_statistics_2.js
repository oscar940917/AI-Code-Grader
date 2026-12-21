// /exam/statistics - Clean structured grade report with Zero-Trust A/B/C code & Diff switcher
const $ = id => document.getElementById(id);
const currentRole = ACG.user()?.role;
const teacher = ['teacher', 'admin', 'ta'].includes(currentRole);
let exams = [];
let currentReportState = null;
let currentSuggestionLevel = null; // null = use server default; number 0..4 = user-selected level
let currentVisibilityPolicy = null;
// Persist user-expanded code <details> panels, selected rule highlights & active left-panel code tabs across refreshes
const openCodeDetails = new Set();
const selectedRuleKeys = new Map();
const selectedCodeTabs = new Map();

const LEVEL_BUTTON_DEFS = [
    { level: 0, short: 'L0 不顯示', desc: '完全隱藏 AI 建議與程式碼，僅顯示編譯與測資狀態' },
    { level: 1, short: 'L1 文字提示', desc: '僅顯示文字方向提示與問題行號，不顯示程式碼' },
    { level: 2, short: 'L2 局部遮罩', desc: '局部 Diff 提示，核心修改邏輯以 /* ... */ 遮蔽' },
    { level: 3, short: 'L3 區塊 Diff', desc: '僅呈現有差異的程式碼區塊與上下文' },
    { level: 4, short: 'L4 完整 Diff', desc: '完整呈現 AI 建議程式碼與逐行差異比對' },
];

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

function extractImprovementSuggestions(item, record) {
    // Strictly respect Zero-Trust server-filtered code_view when present!
    if (item?.code_view && item.code_view.artifacts?.C) {
        return String(item.code_view.artifacts.C.hint || '').trim();
    }
    if (typeof item?.improvement_suggestions === 'string' && item.improvement_suggestions.trim()) {
        return item.improvement_suggestions.trim();
    }
    const adopted = record?.result?.adopted_model;
    if (adopted && typeof item?.[adopted]?.improvement_suggestions === 'string' && item[adopted].improvement_suggestions.trim()) {
        return item[adopted].improvement_suggestions.trim();
    }
    if (typeof item?.gpt?.improvement_suggestions === 'string' && item.gpt.improvement_suggestions.trim()) {
        return item.gpt.improvement_suggestions.trim();
    }
    if (typeof item?.gemini?.improvement_suggestions === 'string' && item.gemini.improvement_suggestions.trim()) {
        return item.gemini.improvement_suggestions.trim();
    }
    return '';
}

function renderSuggestionLevelBar(levelInfo, examEnded) {
    const bar = $('suggestionLevelBar');
    const group = $('suggestionLevelButtons');
    const hint = $('suggestionLevelHint');
    if (!bar || !group) return;

    if (!levelInfo) {
        bar.hidden = true;
        return;
    }

    const currentLvl = Number.isFinite(Number(levelInfo.current)) ? Number(levelInfo.current) : Number(levelInfo.default ?? 4);
    const minLvl = Number.isFinite(Number(levelInfo.min_allowed)) ? Number(levelInfo.min_allowed) : 0;
    const maxLvl = Number.isFinite(Number(levelInfo.max_allowed)) ? Number(levelInfo.max_allowed) : 4;
    const switchable = Boolean(levelInfo.user_switchable);

    bar.hidden = false;
    group.replaceChildren();

    const activeMeta = LEVEL_BUTTON_DEFS.find(d => d.level === currentLvl);
    if (hint) {
        const lockNote = !teacher && !switchable ? '（教師已鎖定提示等級）' : `（可切換範圍：L${minLvl}–L${maxLvl}）`;
        const examNote = !teacher && examEnded === false ? ' · 測驗尚未結束，標準解答（A）尚未解鎖' : '';
        hint.textContent = `${activeMeta ? activeMeta.desc : ''}${lockNote}${examNote}`;
    }

    for (const def of LEVEL_BUTTON_DEFS) {
        const btn = document.createElement('button');
        btn.type = 'button';
        const inRange = def.level >= minLvl && def.level <= maxLvl;
        const isActive = def.level === currentLvl;
        btn.className = 'stat-level-btn' + (isActive ? ' is-active' : '');
        btn.textContent = def.short;
        btn.title = def.desc;
        btn.disabled = !inRange || (!teacher && !switchable);
        btn.setAttribute('aria-pressed', String(isActive));
        btn.onclick = () => {
            if (btn.disabled || currentSuggestionLevel === def.level) return;
            currentSuggestionLevel = def.level;
            render();
        };
        group.append(btn);
    }
}

function hydrateVisibilityPolicyPanel(policy) {
    const panel = $('visibilityPolicyPanel');
    if (!panel) return;
    if (!teacher || !policy) {
        panel.hidden = true;
        return;
    }
    panel.hidden = false;
    const afterExam = policy?.diff_permissions?.after_exam || policy?.after_exam || {};
    const lvl = afterExam.suggestion_level || {};
    const pairs = Array.isArray(afterExam.enabled_diff_pairs) ? afterExam.enabled_diff_pairs : ['B_vs_A', 'B_vs_C'];

    if ($('polAllowA')) $('polAllowA').checked = afterExam.allow_std_code_A !== false;
    if ($('polAllowB')) $('polAllowB').checked = afterExam.allow_user_code_B !== false;
    if ($('polAllowC')) $('polAllowC').checked = afterExam.allow_ai_suggestion_C !== false;
    if ($('polPairBOnly')) $('polPairBOnly').checked = pairs.includes('B_only');
    if ($('polPairBA')) $('polPairBA').checked = pairs.includes('B_vs_A');
    if ($('polPairBC')) $('polPairBC').checked = pairs.includes('B_vs_C');
    if ($('polPairAC')) $('polPairAC').checked = pairs.includes('A_vs_C');
    if ($('polLevelDefault')) $('polLevelDefault').value = String(lvl.default ?? 4);
    if ($('polLevelMin')) $('polLevelMin').value = String(lvl.min_allowed ?? 0);
    if ($('polLevelMax')) $('polLevelMax').value = String(lvl.max_allowed ?? 4);
    if ($('polUserSwitchable')) $('polUserSwitchable').checked = lvl.user_switchable !== false;

    const badge = $('policyQuickBadge');
    if (badge) {
        const aTxt = afterExam.allow_std_code_A !== false ? '開放參考答案 A' : '隱藏參考答案 A';
        badge.textContent = `${aTxt} · 預設 L${lvl.default ?? 4}（L${lvl.min_allowed ?? 0}–L${lvl.max_allowed ?? 4}）`;
    }
}

function buildCodeTabsForQuestion(item, fallbackUserCode) {
    const cv = item?.code_view || null;
    const tabs = [];

    const userCodeB = cv ? cv.artifacts?.B : (typeof fallbackUserCode === 'string' ? fallbackUserCode : null);
    const stdCodeA = cv?.artifacts?.A ?? null;
    const sugObjC = cv?.artifacts?.C ?? null;
    const diffs = cv?.diffs || {};

    if (typeof userCodeB === 'string') {
        tabs.push({
            id: 'B',
            label: teacher ? '學生程式碼 (B)' : '我的程式碼 (B)',
            hint: '點擊右側規則可聯動高亮行號',
            kind: 'code',
            code: userCodeB,
            emptyText: '（本題未作答）',
        });
    }
    if (typeof stdCodeA === 'string' && stdCodeA.trim()) {
        tabs.push({
            id: 'A',
            label: '參考答案 (A)',
            hint: '教師官方標準解答（STD Code）',
            kind: 'code',
            code: stdCodeA,
            emptyText: '（尚未設定參考答案）',
        });
    }
    if (Array.isArray(diffs.B_vs_A) && diffs.B_vs_A.length) {
        tabs.push({
            id: 'B_vs_A',
            label: '比對 B vs A',
            hint: '學生程式碼（-）與參考答案（+）差異比對',
            kind: 'diff',
            diff: diffs.B_vs_A,
            leftLabel: teacher ? '學生程式碼 (B)' : '我的程式碼 (B)',
            rightLabel: '參考答案 (A)',
            badgeText: 'STD Diff',
        });
    }
    if (Array.isArray(diffs.B_vs_C) && diffs.B_vs_C.length) {
        tabs.push({
            id: 'B_vs_C',
            label: '比對 B vs C',
            hint: `學生程式碼（-）與 AI 建議碼（+）差異 · ${sugObjC?.level_label || ''}`,
            kind: 'diff',
            diff: diffs.B_vs_C,
            leftLabel: teacher ? '學生程式碼 (B)' : '我的程式碼 (B)',
            rightLabel: 'AI 建議碼 (C)',
            badgeText: sugObjC?.level_label || '',
        });
    }
    if (sugObjC && typeof sugObjC.code === 'string' && sugObjC.code.trim()) {
        tabs.push({
            id: 'C',
            label: 'AI 建議碼 (C)',
            hint: `AI 建議修改後程式碼 · ${sugObjC.level_label || ''}`,
            kind: 'code',
            code: sugObjC.code,
            emptyText: '（此提示等級不顯示建議程式碼）',
        });
    }
    if (Array.isArray(diffs.A_vs_C) && diffs.A_vs_C.length) {
        tabs.push({
            id: 'A_vs_C',
            label: '比對 A vs C',
            hint: `標準解答（-）與 AI 建議碼（+）差異 · ${sugObjC?.level_label || ''}`,
            kind: 'diff',
            diff: diffs.A_vs_C,
            leftLabel: '參考答案 (A)',
            rightLabel: 'AI 建議碼 (C)',
            badgeText: sugObjC?.level_label || '',
        });
    }

    return tabs;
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
            const codeTabs = buildCodeTabsForQuestion(item, code);
            const hasCode = codeTabs.length > 0;
            const qBody = document.createElement('div');
            qBody.className = `report-q-body${hasCode ? ' has-code' : ''}`;

            let codeCol = null;
            let viewerEl = null;
            if (hasCode) {
                codeCol = document.createElement('div');
                codeCol.className = 'report-q-col-code';

                const codePanel = document.createElement('div');
                codePanel.className = 'report-code-panel';

                const savedTabId = selectedCodeTabs.get(panelKey);
                let activeTabId = codeTabs.some(t => t.id === savedTabId) ? savedTabId : codeTabs[0].id;

                const codePanelHead = document.createElement('div');
                codePanelHead.className = 'report-code-panel-head';

                const tabBar = document.createElement('div');
                tabBar.className = 'report-code-tabs';
                tabBar.setAttribute('role', 'tablist');

                const codeHint = document.createElement('span');
                codeHint.className = 'report-code-panel-hint';

                codePanelHead.append(tabBar, codeHint);

                const viewsMount = document.createElement('div');
                viewsMount.className = 'report-code-views';

                // Pre-create tab panes (keeping B mounted so lineBinder stays bound to B's DOM!)
                const paneMap = new Map();
                const btnMap = new Map();
                for (const tab of codeTabs) {
                    const btn = document.createElement('button');
                    btn.type = 'button';
                    btn.className = 'report-code-tab';
                    btn.setAttribute('role', 'tab');
                    btn.textContent = tab.label;

                    const pane = document.createElement('div');
                    pane.className = 'report-code-pane';
                    if (tab.kind === 'diff') {
                        pane.append(ACGCode.createDiffViewer(tab.diff, {
                            leftLabel: tab.leftLabel,
                            rightLabel: tab.rightLabel,
                            badgeText: tab.badgeText,
                            maxHeight: '520px',
                        }));
                    } else {
                        const v = ACGCode.createViewer(tab.code, {
                            language: 'C/C++',
                            emptyText: tab.emptyText || '（無程式碼）',
                            maxHeight: '520px',
                        });
                        if (tab.id === 'B') {
                            viewerEl = v;
                        }
                        pane.append(v);
                    }

                    btn.onclick = () => {
                        activeTabId = tab.id;
                        selectedCodeTabs.set(panelKey, tab.id);
                        for (const t of codeTabs) {
                            const isSel = t.id === activeTabId;
                            btnMap.get(t.id)?.classList.toggle('is-active', isSel);
                            btnMap.get(t.id)?.setAttribute('aria-selected', String(isSel));
                            const p = paneMap.get(t.id);
                            if (p) p.hidden = !isSel;
                        }
                        codeHint.textContent = tab.hint || '';
                    };

                    btnMap.set(tab.id, btn);
                    paneMap.set(tab.id, pane);
                    tabBar.append(btn);
                    viewsMount.append(pane);
                }

                // Activate initial tab cleanly
                for (const tab of codeTabs) {
                    const isSel = tab.id === activeTabId;
                    btnMap.get(tab.id)?.classList.toggle('is-active', isSel);
                    btnMap.get(tab.id)?.setAttribute('aria-selected', String(isSel));
                    const p = paneMap.get(tab.id);
                    if (p) p.hidden = !isSel;
                    if (isSel) codeHint.textContent = tab.hint || '';
                }

                codePanel.append(codePanelHead, viewsMount);
                codeCol.append(codePanel);
                qBody.append(codeCol);
            }

            const evalCol = document.createElement('div');
            evalCol.className = 'report-q-col-eval';

            const lineBinder = viewerEl
                ? ACGCode.createLineBinder(viewerEl, {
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
                evalCol.append(errBox);
            }

            // Per-rule breakdown table (strictly filters out visible_to_student === false for students)
            const rawBreakdown = Array.isArray(item?.breakdown) ? item.breakdown : [];
            const breakdown = teacher
                ? rawBreakdown
                : rawBreakdown.filter((b) => b?.visible_to_student !== false);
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
                    tdRule.append(pill);
                    if (teacher && b.visible_to_student === false) {
                        const hiddenPill = document.createElement('span');
                        hiddenPill.className = 'report-rule-pill';
                        hiddenPill.style.cssText = 'background:rgba(245,158,11,0.2);color:#fcd34d;margin-right:6px';
                        hiddenPill.textContent = '僅教師可見';
                        tdRule.append(hiddenPill);
                    }
                    const ruleTxt = document.createElement('span');
                    ruleTxt.textContent = b.rule || `規則 ${(b.rule_index ?? bIdx) + 1}`;
                    tdRule.append(ruleTxt);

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
                evalCol.append(table);
            }

            const testsSection = renderTestCasesSection(item);
            if (testsSection) {
                evalCol.append(testsSection);
            }

            const sugLevelInfo = item?.code_view?.suggestion_level || null;
            const effectiveLvl = sugLevelInfo ? Number(sugLevelInfo.current) : null;
            const suggestionsText = extractImprovementSuggestions(item, record);
            if (effectiveLvl === 0) {
                const sugBox = document.createElement('div');
                sugBox.className = 'report-q-suggestions is-level-none';
                const sugHead = document.createElement('div');
                sugHead.className = 'report-suggestions-head';
                const sugTitle = document.createElement('div');
                sugTitle.className = 'report-suggestions-title';
                sugTitle.textContent = 'AI 程式碼修改建議';
                const lvlPill = document.createElement('span');
                lvlPill.className = 'report-suggestions-level-pill';
                lvlPill.textContent = 'L0 不顯示 AI 建議';
                sugHead.append(sugTitle, lvlPill);
                const sugBody = document.createElement('div');
                sugBody.className = 'report-suggestions-body is-muted';
                sugBody.textContent = '目前 AI 提示等級為 L0（不顯示 AI 建議），僅呈現編譯與測資結果。若教師開放切換，可於上方調高提示等級。';
                sugBox.append(sugHead, sugBody);
                evalCol.append(sugBox);
            } else if (suggestionsText) {
                const sugBox = document.createElement('div');
                sugBox.className = 'report-q-suggestions';

                const sugHead = document.createElement('div');
                sugHead.className = 'report-suggestions-head';

                const sugTitle = document.createElement('div');
                sugTitle.className = 'report-suggestions-title';
                sugTitle.textContent = 'AI 程式碼修改建議';
                sugHead.append(sugTitle);

                const badgeGroup = document.createElement('div');
                badgeGroup.className = 'report-suggestions-badges';
                if (sugLevelInfo?.level_label) {
                    const lvlPill = document.createElement('span');
                    lvlPill.className = 'report-suggestions-level-pill';
                    lvlPill.textContent = sugLevelInfo.level_label;
                    badgeGroup.append(lvlPill);
                }

                const hasRefAnswer = Boolean(
                    item?.has_reference_answer
                    || (typeof q?.reference_answer === 'string' && q.reference_answer.trim())
                );
                if (hasRefAnswer) {
                    const refPill = document.createElement('span');
                    refPill.className = 'report-suggestions-badge';
                    refPill.textContent = '依參考答案比對';
                    badgeGroup.append(refPill);
                }
                sugHead.append(badgeGroup);

                const sugBody = document.createElement('div');
                sugBody.className = 'report-suggestions-body';
                sugBody.textContent = suggestionsText;

                sugBox.append(sugHead, sugBody);
                if (effectiveLvl === 1 && Array.isArray(item?.code_view?.artifacts?.C?.error_lines) && item.code_view.artifacts.C.error_lines.length) {
                    const lnHint = document.createElement('div');
                    lnHint.className = 'report-suggestions-lines';
                    lnHint.textContent = `重點檢查行號：${ACGCode.formatLineBadge(item.code_view.artifacts.C.error_lines)}（L1 僅顯示文字方向與行號，不顯示程式碼片段）`;
                    sugBox.append(lnHint);
                }
                evalCol.append(sugBox);
            }

            if (lineBinder) {
                const savedKey = selectedRuleKeys.get(panelKey);
                if (savedKey) {
                    lineBinder.selectByKey(savedKey, { scroll: false, triggerBefore: false });
                } else {
                    lineBinder.selectFirst({ scroll: false, triggerBefore: false });
                }
            }

            qBody.append(evalCol);
            qCard.append(qBody);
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

function setExportButtonsEnabled(enabled) {
    const htmlBtn = $('downloadHtmlReport');
    const pdfBtn = $('exportPdfReport');
    if (htmlBtn) htmlBtn.disabled = !enabled;
    if (pdfBtn) pdfBtn.disabled = !enabled;
}

function escapeReportHtml(value) {
    if (typeof ACG?.esc === 'function') return ACG.esc(value);
    return String(value ?? '').replace(/[&<>"']/g, ch => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
    }[ch]));
}

function formatReportTimestampFile(date = new Date()) {
    const pad2 = n => String(n).padStart(2, '0');
    return (
        `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}`
        + `-${pad2(date.getHours())}${pad2(date.getMinutes())}`
    );
}

function sanitizeFilenamePart(text, fallback = 'report') {
    const cleaned = String(text ?? '')
        .trim()
        .replace(/[\\/:*?"<>|\r\n\t]+/g, '_')
        .replace(/\s+/g, '_')
        .replace(/_+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 48);
    return cleaned || fallback;
}

function resolveStudentDisplayName(record) {
    const u = !teacher ? ACG.user() : null;
    const username = String(record?.username || u?.username || '').trim();
    const displayName = String(record?.name || u?.name || '').trim();
    if (displayName && username && displayName !== username) {
        return `${displayName} (${username})`;
    }
    return displayName || username || '學生';
}

function buildReportFileBase(exam, records, now = new Date()) {
    const examPart = sanitizeFilenamePart(exam?.title, 'exam');
    const primaryRecord = Array.isArray(records) && records.length === 1 ? records[0] : null;
    const studentPart = primaryRecord
        ? sanitizeFilenamePart(primaryRecord.username || ACG.user()?.username, 'student')
        : 'all';
    return `exam-report-${examPart}-${studentPart}-${formatReportTimestampFile(now)}`;
}

// Strict student-safe public test case extractor for exported reports (never emits hidden test cases)
function extractPublicTestCasesForReport(item) {
    if (Array.isArray(item?.test_cases) && item.test_cases.length) {
        return item.test_cases
            .filter(tc => !tc?.hidden)
            .map((tc, idx) => ({
                index: tc.index ?? (idx + 1),
                input: String(tc.input ?? ''),
                expected: String(tc.expected ?? ''),
                actual: String(tc.actual ?? ''),
                passed: Boolean(tc.passed),
                error: tc.error ? String(tc.error) : null,
            }));
    }
    const rawCases = item?.sandbox?.case_outputs;
    if (Array.isArray(rawCases) && rawCases.length) {
        return rawCases
            .filter(tc => !tc?.hidden)
            .map((tc, idx) => ({
                index: idx + 1,
                input: String(tc.input ?? ''),
                expected: String(tc.expected ?? tc.standardOutput ?? ''),
                actual: String(tc.actual ?? tc.userOutput ?? ''),
                passed: Boolean(tc.passed),
                error: tc.error ? String(tc.error) : null,
            }));
    }
    return [];
}

function buildStandaloneReportCss() {
    return `
    :root {
      color-scheme: light;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    html, body {
      margin: 0;
      padding: 0;
      background: #f8fafc;
      color: #0f172a;
      font-family: "Noto Sans TC", "Microsoft JhengHei", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 14px;
      line-height: 1.6;
    }
    .report-shell {
      max-width: 980px;
      margin: 0 auto;
      padding: 28px 24px 40px;
    }
    .doc-header {
      background: #ffffff;
      border: 1px solid #cbd5e1;
      border-top: 4px solid #1d4ed8;
      border-radius: 12px;
      padding: 20px 24px;
      margin-bottom: 18px;
    }
    .doc-kicker {
      margin: 0 0 4px;
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.04em;
      color: #1d4ed8;
    }
    .doc-title {
      margin: 0 0 10px;
      font-size: 24px;
      font-weight: 800;
      color: #0f172a;
    }
    .doc-meta-grid {
      display: flex;
      flex-wrap: wrap;
      gap: 8px 20px;
      font-size: 13px;
      color: #475569;
    }
    .doc-meta-item strong {
      color: #1e293b;
    }
    .student-section {
      background: #ffffff;
      border: 1px solid #cbd5e1;
      border-radius: 12px;
      padding: 20px 24px;
      margin-bottom: 20px;
    }
    .student-head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding-bottom: 14px;
      border-bottom: 1px solid #e2e8f0;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .student-name {
      margin: 0;
      font-size: 19px;
      font-weight: 800;
      color: #0f172a;
    }
    .student-sub {
      margin: 4px 0 0;
      font-size: 12.5px;
      color: #475569;
    }
    .badge {
      display: inline-flex;
      align-items: center;
      padding: 4px 11px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 700;
      border: 1px solid transparent;
      white-space: nowrap;
    }
    .badge-confirmed, .tier-full, .pill-pass {
      background: #ecfdf5;
      color: #047857;
      border-color: #10b981;
    }
    .tier-mid {
      background: #fff7ed;
      color: #c2410c;
      border-color: #f97316;
    }
    .badge-failed, .tier-low, .pill-fail {
      background: #fef2f2;
      color: #b91c1c;
      border-color: #ef4444;
    }
    .badge-pending, .tier-pending {
      background: #f1f5f9;
      color: #475569;
      border-color: #94a3b8;
    }
    .score-banner {
      margin-top: 14px;
      padding: 14px 18px;
      border-radius: 10px;
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .score-banner-top {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
    }
    .score-label {
      font-size: 13.5px;
      font-weight: 700;
      color: #475569;
    }
    .score-value {
      font-size: 24px;
      font-weight: 800;
      font-variant-numeric: tabular-nums;
    }
    .score-value.is-full { color: #047857; }
    .score-value.is-mid { color: #c2410c; }
    .score-value.is-low { color: #b91c1c; }
    .score-value.is-pending { color: #475569; }
    .score-progress {
      margin-top: 10px;
      width: 100%;
      height: 8px;
      border-radius: 999px;
      background: #e2e8f0;
      overflow: hidden;
    }
    .score-progress-bar {
      height: 100%;
      border-radius: 999px;
    }
    .score-progress-bar.is-full { background: #10b981; }
    .score-progress-bar.is-mid { background: #f97316; }
    .score-progress-bar.is-low { background: #ef4444; }
    .overall-feedback {
      margin-top: 14px;
      padding: 12px 14px;
      border-radius: 9px;
      background: #eff6ff;
      border: 1px solid #bfdbfe;
      color: #1e3a8a;
      font-size: 13.5px;
      white-space: pre-wrap;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .q-list {
      margin-top: 18px;
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    .q-card {
      border: 1px solid #cbd5e1;
      border-radius: 10px;
      padding: 16px 18px;
      background: #ffffff;
    }
    .q-head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding-bottom: 10px;
      border-bottom: 1px solid #e2e8f0;
      break-after: avoid;
      page-break-after: avoid;
    }
    .q-title {
      margin: 0;
      font-size: 16px;
      font-weight: 800;
      color: #0f172a;
    }
    .sub-block {
      margin-top: 14px;
    }
    .sub-block-title {
      margin: 0 0 8px;
      font-size: 13px;
      font-weight: 700;
      color: #1e293b;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      break-after: avoid;
      page-break-after: avoid;
    }
    .code-legend {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      font-size: 11.5px;
      font-weight: 600;
      color: #475569;
    }
    .legend-dot {
      display: inline-block;
      width: 10px;
      height: 10px;
      border-radius: 3px;
      margin-right: 4px;
      vertical-align: middle;
    }
    .legend-dot.is-err { background: #ef4444; }
    .legend-dot.is-pos { background: #10b981; }
    .code-box {
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      overflow: hidden;
      background: #ffffff;
    }
    .code-box-head {
      padding: 6px 12px;
      background: #f1f5f9;
      border-bottom: 1px solid #cbd5e1;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 12px;
      font-weight: 600;
      color: #1d4ed8;
      break-after: avoid;
      page-break-after: avoid;
    }
    .code-empty {
      padding: 12px 14px;
      font-size: 13px;
      color: #64748b;
      font-style: italic;
    }
    .code-table {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace;
      font-size: 12.5px;
      line-height: 1.55;
      tab-size: 4;
    }
    .code-row td {
      padding: 1px 0;
      vertical-align: top;
    }
    .code-ln {
      width: 44px;
      padding: 1px 8px 1px 6px !important;
      text-align: right;
      color: #64748b;
      border-right: 1px solid #e2e8f0;
      user-select: none;
    }
    .code-flag {
      width: 22px;
      text-align: center;
      font-weight: 800;
      font-size: 11px;
      user-select: none;
    }
    .code-text {
      padding: 1px 10px 1px 4px !important;
      white-space: pre-wrap;
      word-break: break-word;
      overflow-wrap: anywhere;
      color: #1e293b;
    }
    .code-row.is-error-line {
      background: #fee2e2;
    }
    .code-row.is-error-line .code-ln {
      background: #fecaca;
      color: #991b1b;
      font-weight: 700;
      box-shadow: inset 4px 0 0 #dc2626;
    }
    .code-row.is-error-line .code-flag {
      color: #b91c1c;
    }
    .code-row.is-positive-line {
      background: #dcfce7;
    }
    .code-row.is-positive-line .code-ln {
      background: #bbf7d0;
      color: #065f46;
      font-weight: 700;
      box-shadow: inset 4px 0 0 #059669;
    }
    .code-row.is-positive-line .code-flag {
      color: #047857;
    }
    /* Monaco VS light syntax token colors */
    .acg-tok-comment  { color: #008000; font-style: italic; }
    .acg-tok-string   { color: #a31515; }
    .acg-tok-preproc  { color: #af00db; }
    .acg-tok-control  { color: #af00db; }
    .acg-tok-keyword  { color: #0000ff; }
    .acg-tok-type     { color: #267f99; }
    .acg-tok-number   { color: #098658; }
    .acg-tok-function { color: #795e26; }

    .compile-error-box {
      padding: 10px 12px;
      border-radius: 8px;
      background: #fef2f2;
      border: 1px solid #ef4444;
      color: #991b1b;
      font-size: 12.5px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .compile-error-head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
      font-weight: 700;
      margin-bottom: 4px;
    }
    .compile-error-body {
      margin: 0;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      white-space: pre-wrap;
      word-break: break-word;
    }
    .rule-table {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
      font-size: 13px;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      overflow: hidden;
    }
    .rule-table th,
    .rule-table td {
      text-align: left;
      padding: 8px 10px;
      border-bottom: 1px solid #e2e8f0;
      vertical-align: top;
      overflow-wrap: anywhere;
      word-break: break-word;
    }
    .rule-table th {
      background: #f1f5f9;
      color: #334155;
      font-weight: 700;
    }
    .rule-table tr {
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .rule-table th:nth-child(1),
    .rule-table td:nth-child(1) { width: 36%; }
    .rule-table th:nth-child(2),
    .rule-table td:nth-child(2) { width: 78px; white-space: nowrap; }
    .rule-score {
      font-weight: 700;
      color: #1d4ed8;
      font-variant-numeric: tabular-nums;
    }
    .rule-pill {
      display: inline-block;
      padding: 1px 6px;
      border-radius: 4px;
      font-size: 11px;
      font-weight: 700;
      margin-right: 6px;
    }
    .rule-pill.is-ai { background: #e0e7ff; color: #3730a3; }
    .rule-pill.is-auto { background: #d1fae5; color: #065f46; }
    .line-badge {
      display: inline-block;
      margin-left: 6px;
      padding: 1px 7px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 700;
      background: #fff7ed;
      border: 1px solid #f97316;
      color: #c2410c;
      white-space: nowrap;
    }
    .line-badge.is-positive {
      background: #ecfdf5;
      border-color: #10b981;
      color: #047857;
    }
    .tests-summary {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .test-list {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .test-card {
      padding: 10px 12px;
      border-radius: 8px;
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .test-card.is-pass { border-left: 4px solid #10b981; }
    .test-card.is-fail { border-left: 4px solid #ef4444; }
    .test-card-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 8px;
      font-size: 12.5px;
      font-weight: 700;
    }
    .io-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 8px;
    }
    .io-col { min-width: 0; }
    .io-label {
      font-size: 11px;
      font-weight: 700;
      color: #475569;
      margin-bottom: 4px;
    }
    .io-pre {
      margin: 0;
      padding: 7px 9px;
      border-radius: 6px;
      background: #ffffff;
      border: 1px solid #cbd5e1;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 12px;
      line-height: 1.45;
      color: #0f172a;
      white-space: pre-wrap;
      word-break: break-word;
      overflow-wrap: anywhere;
    }
    .io-pre.is-empty {
      color: #64748b;
      font-style: italic;
    }
    .test-err {
      margin-top: 8px;
      padding: 6px 9px;
      border-radius: 6px;
      background: #fef2f2;
      border: 1px solid #ef4444;
      color: #991b1b;
      font-size: 12px;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      white-space: pre-wrap;
      word-break: break-word;
    }
    .feedback-box {
      padding: 11px 14px;
      border-radius: 8px;
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      color: #1e293b;
      font-size: 13px;
      white-space: pre-wrap;
      word-break: break-word;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .pending-note {
      margin-top: 14px;
      padding: 12px 14px;
      border-radius: 8px;
      background: #f8fafc;
      border: 1px dashed #94a3b8;
      color: #475569;
      font-size: 13px;
    }
    .doc-footer {
      margin-top: 20px;
      padding-top: 12px;
      border-top: 1px solid #cbd5e1;
      font-size: 12px;
      color: #64748b;
      text-align: center;
    }
    @page {
      size: A4;
      margin: 14mm;
    }
    @media (max-width: 720px) {
      .io-grid { grid-template-columns: 1fr; }
    }
    @media print {
      html, body {
        background: #ffffff !important;
        font-size: 12px;
      }
      .report-shell {
        max-width: none;
        padding: 0;
      }
      .student-section {
        border: 1px solid #cbd5e1;
        padding: 14px 16px;
      }
      .doc-header {
        padding: 14px 16px;
      }
    }
    `;
}

function renderReportCodeHtml(code, errorLines, positiveLines) {
    const raw = typeof code === 'string' ? code : '';
    const errSet = new Set(ACGCode.sanitizeLineNumbers(errorLines));
    const posSet = new Set(
        ACGCode.sanitizeLineNumbers(positiveLines).filter(ln => !errSet.has(ln))
    );

    const legendParts = [];
    if (errSet.size) {
        legendParts.push(`<span><span class="legend-dot is-err"></span>問題／錯誤行（${errSet.size} 行）</span>`);
    }
    if (posSet.size) {
        legendParts.push(`<span><span class="legend-dot is-pos"></span>正向／正確行（${posSet.size} 行）</span>`);
    }
    const legendHtml = legendParts.length
        ? `<div class="code-legend">${legendParts.join('')}</div>`
        : '';

    if (!raw.trim()) {
        return `
          <div class="sub-block">
            <div class="sub-block-title"><span>作答程式碼</span>${legendHtml}</div>
            <div class="code-box"><div class="code-empty">（本題未作答）</div></div>
          </div>
        `;
    }

    const highlighted = ACGCode.highlightLines(raw);
    const rowsHtml = highlighted.map((lineHtml, idx) => {
        const lineNum = idx + 1;
        const isErr = errSet.has(lineNum);
        const isPos = !isErr && posSet.has(lineNum);
        const rowCls = isErr ? 'code-row is-error-line' : (isPos ? 'code-row is-positive-line' : 'code-row');
        const flag = isErr ? '✗' : (isPos ? '✓' : '');
        return `<tr class="${rowCls}"><td class="code-ln">${lineNum}</td><td class="code-flag">${flag}</td><td class="code-text">${lineHtml || ' '}</td></tr>`;
    }).join('');

    return `
      <div class="sub-block">
        <div class="sub-block-title"><span>作答程式碼</span>${legendHtml}</div>
        <div class="code-box">
          <div class="code-box-head">C/C++ · 共 ${highlighted.length} 行</div>
          <table class="code-table"><tbody>${rowsHtml}</tbody></table>
        </div>
      </div>
    `;
}

function renderReportTestCasesHtml(item) {
    const cases = extractPublicTestCasesForReport(item);
    const hiddenSummary = item?.hidden_tests_summary;
    const hasHiddenSummary = hiddenSummary && Number(hiddenSummary.total) > 0;
    if (!cases.length && !hasHiddenSummary) return '';

    const pills = [];
    if (cases.length) {
        const passedCnt = cases.filter(c => c.passed).length;
        const cls = passedCnt === cases.length ? 'pill-pass' : 'pill-fail';
        pills.push(`<span class="badge ${cls}">公開測資通過 ${passedCnt} / ${cases.length} 筆</span>`);
    }
    if (hasHiddenSummary) {
        const hPassed = Number(hiddenSummary.passed) || 0;
        const hTotal = Number(hiddenSummary.total) || 0;
        const cls = hPassed === hTotal ? 'pill-pass' : 'pill-fail';
        pills.push(`<span class="badge ${cls}">隱藏測資通過 ${hPassed} / ${hTotal} 筆</span>`);
    }

    const cardsHtml = cases.map(tc => {
        const renderIo = (label, val, emptyHint) => {
            const isEmpty = val === '';
            return `
              <div class="io-col">
                <div class="io-label">${escapeReportHtml(label)}</div>
                <pre class="io-pre${isEmpty ? ' is-empty' : ''}">${escapeReportHtml(isEmpty ? emptyHint : val)}</pre>
              </div>
            `;
        };
        const errHtml = tc.error
            ? `<div class="test-err">執行錯誤：${escapeReportHtml(tc.error)}</div>`
            : '';
        return `
          <div class="test-card ${tc.passed ? 'is-pass' : 'is-fail'}">
            <div class="test-card-head">
              <span>公開測資 #${escapeReportHtml(tc.index)}</span>
              <span class="badge ${tc.passed ? 'pill-pass' : 'pill-fail'}">${tc.passed ? '通過 ✓' : '未通過 ✗'}</span>
            </div>
            <div class="io-grid">
              ${renderIo('輸入 (stdin)', tc.input, '（無輸入）')}
              ${renderIo('預期輸出 (expected)', tc.expected, '（空字串）')}
              ${renderIo('實際輸出 (actual)', tc.actual, '（無輸出）')}
            </div>
            ${errHtml}
          </div>
        `;
    }).join('');

    return `
      <div class="sub-block">
        <div class="sub-block-title">
          <span>公開測資輸入與輸出比對</span>
          <div class="tests-summary">${pills.join('')}</div>
        </div>
        ${cases.length ? `<div class="test-list">${cardsHtml}</div>` : ''}
      </div>
    `;
}

function renderReportStudentSectionHtml(record, exam, maxScore) {
    const st = STATUS_META[record.status] || { label: record.status || '未知', badgeCls: 'badge-pending' };
    const isConfirmed = record.status === 'confirmed' && record.score !== null && record.score !== undefined;
    const tier = isConfirmed ? getScoreTier(record.score, maxScore) : 'pending';
    const pct = isConfirmed && maxScore > 0
        ? Math.min(100, Math.max(0, (Number(record.score) / maxScore) * 100))
        : 0;
    const studentName = resolveStudentDisplayName(record);
    const updatedText = ACG.formatLocalDateTime(record.updated_at);
    const scoreDisplay = isConfirmed
        ? `${record.score} / ${maxScore}（${Math.round(pct)}%）`
        : (record.status === 'failed' ? '評分異常' : st.label);

    const progressHtml = isConfirmed
        ? `<div class="score-progress"><div class="score-progress-bar is-${tier}" style="width:${pct.toFixed(1)}%"></div></div>`
        : '';

    const overallFeedbackText = typeof record.result?.feedback === 'string' && record.result.feedback.trim()
        ? record.result.feedback.trim()
        : '';
    const overallFeedbackHtml = overallFeedbackText
        ? `<div class="overall-feedback"><strong>整體評語：</strong>\n${escapeReportHtml(overallFeedbackText)}</div>`
        : '';

    let bodyHtml = '';
    const items = Array.isArray(record.result?.items) ? record.result.items : [];
    const questions = Array.isArray(exam.questions) ? exam.questions : [];
    const qCount = Math.max(items.length, questions.length);

    if (isConfirmed && qCount > 0) {
        const qCards = [];
        for (let i = 0; i < qCount; i++) {
            const item = items[i] || null;
            const q = questions[i] || null;
            const qMax = Number(item?.max_points ?? q?.points ?? 0);
            const qScore = item?.score !== undefined && item?.score !== null ? Number(item.score) : null;
            const qTier = qScore !== null ? getScoreTier(qScore, qMax) : 'pending';
            const qTitle = `第 ${i + 1} 題 · ${item?.title || q?.title || '未命名題目'}`;
            const qScorePill = qScore !== null && Number.isFinite(qScore)
                ? `<span class="badge tier-${qTier}">${escapeReportHtml(`${qScore} / ${qMax}`)}</span>`
                : '';

            const compileErr = item?.compile_error || null;
            const compileLines = compileErr
                ? ACGCode.sanitizeLineNumbers(
                    Array.isArray(compileErr.error_lines) && compileErr.error_lines.length
                        ? compileErr.error_lines
                        : ACGCode.extractCompileErrorLines(compileErr.message)
                )
                : [];

            const rawExportBreakdown = Array.isArray(item?.breakdown) ? item.breakdown : [];
            const breakdown = teacher
                ? rawExportBreakdown
                : rawExportBreakdown.filter(b => b?.visible_to_student !== false);
            const allErrorLines = [...compileLines, ...ACGCode.sanitizeLineNumbers(item?.error_lines)];
            const allPositiveLines = [...ACGCode.sanitizeLineNumbers(item?.highlight_lines)];

            const breakdownRowsHtml = breakdown.map((b, bIdx) => {
                const isAuto = b.type === 'auto_test';
                const { lines: resolvedLines, mode: resolvedMode } = ACGCode.resolveRuleHighlight(b, compileLines);
                if (resolvedLines.length) {
                    if (resolvedMode === 'positive') allPositiveLines.push(...resolvedLines);
                    else allErrorLines.push(...resolvedLines);
                }
                const lineBadge = resolvedLines.length
                    ? `<span class="line-badge${resolvedMode === 'positive' ? ' is-positive' : ''}">${escapeReportHtml(ACGCode.formatLineBadge(resolvedLines))}</span>`
                    : '';
                const ruleName = b.rule || `規則 ${(b.rule_index ?? bIdx) + 1}`;
                return `
                  <tr>
                    <td>
                      <span class="rule-pill ${isAuto ? 'is-auto' : 'is-ai'}">${isAuto ? '自動測資' : 'AI 評斷'}</span>
                      <span>${escapeReportHtml(ruleName)}</span>${lineBadge}
                    </td>
                    <td class="rule-score">${escapeReportHtml(`${b.earned_score ?? 0} / ${b.max_score ?? 0}`)}</td>
                    <td>${escapeReportHtml(b.reason || '—')}</td>
                  </tr>
                `;
            }).join('');

            const codeHtml = renderReportCodeHtml(record.answers?.[i], allErrorLines, allPositiveLines);

            const compileErrHtml = compileErr && compileErr.message
                ? `
                  <div class="sub-block">
                    <div class="compile-error-box">
                      <div class="compile-error-head">
                        <span>編譯錯誤訊息</span>
                        ${compileLines.length ? `<span class="line-badge">${escapeReportHtml(ACGCode.formatLineBadge(compileLines))}</span>` : ''}
                      </div>
                      <pre class="compile-error-body">${escapeReportHtml(compileErr.message)}</pre>
                    </div>
                  </div>
                `
                : '';

            const breakdownHtml = breakdown.length
                ? `
                  <div class="sub-block">
                    <div class="sub-block-title"><span>評分規則得分與扣分原因</span></div>
                    <table class="rule-table">
                      <thead><tr><th>評分規則</th><th>得分</th><th>扣分原因與修正建議</th></tr></thead>
                      <tbody>${breakdownRowsHtml}</tbody>
                    </table>
                  </div>
                `
                : '';

            const testsHtml = renderReportTestCasesHtml(item);

            const suggestionsText = extractImprovementSuggestions(item, record);
            const hasRefAnswer = Boolean(
                item?.has_reference_answer
                || (typeof q?.reference_answer === 'string' && q.reference_answer.trim())
            );
            const feedbackHtml = suggestionsText
                ? `
                  <div class="sub-block">
                    <div class="sub-block-title">
                      <span>AI 程式碼修改建議</span>
                      ${hasRefAnswer ? '<span class="badge pill-pass">依參考答案比對</span>' : ''}
                    </div>
                    <div class="feedback-box">${escapeReportHtml(suggestionsText)}</div>
                  </div>
                `
                : '';

            qCards.push(`
              <section class="q-card">
                <div class="q-head">
                  <h3 class="q-title">${escapeReportHtml(qTitle)}</h3>
                  ${qScorePill}
                </div>
                ${codeHtml}
                ${compileErrHtml}
                ${breakdownHtml}
                ${testsHtml}
                ${feedbackHtml}
              </section>
            `);
        }
        bodyHtml = `<div class="q-list">${qCards.join('')}</div>`;
    } else if (!isConfirmed) {
        const pendingText = record.status === 'failed'
            ? '本場測驗評分發生異常，請靜候教師處理後重新查看。'
            : '成績尚未最終確認，確認後將顯示各題得分、程式碼標記與 AI 回饋。';
        bodyHtml = `<div class="pending-note">${escapeReportHtml(pendingText)}</div>`;
    }

    return `
      <article class="student-section">
        <div class="student-head">
          <div>
            <h2 class="student-name">${escapeReportHtml(studentName)}</h2>
            <p class="student-sub">紀錄更新時間：${escapeReportHtml(updatedText)}</p>
          </div>
          <span class="badge ${escapeReportHtml(st.badgeCls)}">${escapeReportHtml(st.label)}</span>
        </div>
        <div class="score-banner">
          <div class="score-banner-top">
            <span class="score-label">最終成績</span>
            <strong class="score-value is-${tier}">${escapeReportHtml(scoreDisplay)}</strong>
          </div>
          ${progressHtml}
        </div>
        ${overallFeedbackHtml}
        ${bodyHtml}
      </article>
    `;
}

function buildStandaloneReportHtml(state, options = {}) {
    const { exam, records, maxScore } = state;
    const now = options.now instanceof Date ? options.now : new Date();
    const docTitle = options.title || buildReportFileBase(exam, records, now);
    const examWindow = (exam?.start || exam?.end)
        ? `${ACG.formatLocalDateTime(exam.start)} ～ ${ACG.formatLocalDateTime(exam.end)}`
        : '未設定測驗時間';
    const exportedText = ACG.formatLocalDateTime(now);
    const sectionsHtml = records.map(r => renderReportStudentSectionHtml(r, exam, maxScore)).join('\n');

    return `<!doctype html>
<html lang="zh-Hant">
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width,initial-scale=1"/>
  <title>${escapeReportHtml(docTitle)}</title>
  <style>${buildStandaloneReportCss()}</style>
</head>
<body>
  <div class="report-shell">
    <header class="doc-header">
      <p class="doc-kicker">AI Code Grader · 正式測驗分析報告</p>
      <h1 class="doc-title">${escapeReportHtml(exam?.title || '正式考試成績')}</h1>
      <div class="doc-meta-grid">
        <div class="doc-meta-item"><strong>測驗時間：</strong>${escapeReportHtml(examWindow)}</div>
        <div class="doc-meta-item"><strong>滿分：</strong>${escapeReportHtml(maxScore)} 分</div>
        <div class="doc-meta-item"><strong>匯出時間：</strong>${escapeReportHtml(exportedText)}</div>
      </div>
    </header>
    ${sectionsHtml}
    <footer class="doc-footer">
      本報告為離線自包含檔案，僅收錄學生端可見之評分結果與公開測資比對資訊，不包含隱藏測資內容或內部評分模型細節。
    </footer>
  </div>
</body>
</html>`;
}

function downloadHtmlReport() {
    if (!currentReportState || !currentReportState.records.length) return;
    const now = new Date();
    const fileBase = buildReportFileBase(currentReportState.exam, currentReportState.records, now);
    const html = buildStandaloneReportHtml(currentReportState, { now, title: fileBase });
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${fileBase}.html`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportPdfReport() {
    if (!currentReportState || !currentReportState.records.length) return;
    const now = new Date();
    const fileBase = buildReportFileBase(currentReportState.exam, currentReportState.records, now);
    const html = buildStandaloneReportHtml(currentReportState, { now, title: fileBase });

    const prevTitle = document.title;
    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.style.visibility = 'hidden';
    document.body.append(iframe);

    let cleaned = false;
    const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        document.title = prevTitle;
        iframe.remove();
    };

    try {
        const doc = iframe.contentDocument || iframe.contentWindow?.document;
        if (!doc || !iframe.contentWindow) {
            cleanup();
            window.print();
            return;
        }
        doc.open();
        doc.write(html);
        doc.close();

        const triggerPrint = () => {
            try {
                document.title = fileBase;
                iframe.contentWindow.focus();
                iframe.contentWindow.onafterprint = cleanup;
                iframe.contentWindow.print();
            } catch {
                cleanup();
                window.print();
                return;
            }
            setTimeout(cleanup, 2000);
        };

        if (doc.readyState === 'complete') {
            setTimeout(triggerPrint, 80);
        } else {
            iframe.onload = () => setTimeout(triggerPrint, 80);
        }
    } catch {
        cleanup();
        window.print();
    }
}

window.ACGExamReport = {
    buildStandaloneReportHtml,
    extractPublicTestCasesForReport,
    buildReportFileBase,
};

async function render() {
    try {
        const examUuid = $('exams').value;
        const exam = exams.find(x => x.uuid === examUuid);
        if (!exam) {
            currentReportState = null;
            setExportButtonsEnabled(false);
            renderSuggestionLevelBar(null, null);
            hydrateVisibilityPolicyPanel(null);
            return;
        }

        const levelQuery = currentSuggestionLevel !== null && Number.isFinite(Number(currentSuggestionLevel))
            ? `?suggestion_level=${encodeURIComponent(currentSuggestionLevel)}`
            : '';
        const res = await Portal.request('/exams/' + encodeURIComponent(examUuid) + '/results' + levelQuery);
        const data = res?.data;
        currentVisibilityPolicy = res?.visibility_policy || null;
        hydrateVisibilityPolicyPanel(currentVisibilityPolicy);

        const maxScore = (exam.questions || []).reduce((s, q) => s + Number(q.points || 0), 0);
        const records = Array.isArray(data) ? data : [];

        // Extract active suggestion_level metadata from first confirmed item or exam visibility policy
        let activeLevelInfo = null;
        for (const rec of records) {
            const firstCv = Array.isArray(rec?.result?.items)
                ? rec.result.items.find(it => it?.code_view?.suggestion_level)?.code_view?.suggestion_level
                : null;
            if (firstCv) {
                activeLevelInfo = firstCv;
                break;
            }
        }
        if (!activeLevelInfo && currentVisibilityPolicy) {
            const afterCfg = currentVisibilityPolicy?.diff_permissions?.after_exam || currentVisibilityPolicy?.after_exam;
            if (afterCfg?.suggestion_level) {
                activeLevelInfo = {
                    current: currentSuggestionLevel ?? afterCfg.suggestion_level.default ?? 4,
                    ...afterCfg.suggestion_level,
                    user_switchable: teacher ? true : Boolean(afterCfg.suggestion_level.user_switchable),
                    min_allowed: teacher ? 0 : (afterCfg.suggestion_level.min_allowed ?? 0),
                    max_allowed: teacher ? 4 : (afterCfg.suggestion_level.max_allowed ?? 4),
                };
            }
        }
        renderSuggestionLevelBar(activeLevelInfo, res?.exam_ended);

        $('rows').replaceChildren();
        if (!records.length) {
            currentReportState = null;
            setExportButtonsEnabled(false);
            const empty = document.createElement('div');
            empty.className = 'report-empty';
            empty.textContent = '目前尚未有這場測驗的作答或成績紀錄。';
            $('rows').append(empty);
        } else {
            currentReportState = { exam, records, maxScore };
            setExportButtonsEnabled(true);
            for (const record of records) {
                $('rows').append(renderStudentCard(record, exam, maxScore));
            }
        }
        $('status').textContent = '最後更新：' + ACG.formatLocalDateTime(new Date());
    } catch (e) {
        currentReportState = null;
        setExportButtonsEnabled(false);
        $('status').textContent = e.message;
    }
}

$('saveVisibilityPolicyBtn')?.addEventListener('click', async () => {
    const examUuid = $('exams')?.value;
    if (!examUuid || !teacher) return;
    const statusEl = $('policySaveStatus');
    const btn = $('saveVisibilityPolicyBtn');

    const enabledPairs = [];
    if ($('polPairBOnly')?.checked) enabledPairs.push('B_only');
    if ($('polPairBA')?.checked) enabledPairs.push('B_vs_A');
    if ($('polPairBC')?.checked) enabledPairs.push('B_vs_C');
    if ($('polPairAC')?.checked) enabledPairs.push('A_vs_C');

    const minAllowed = Number($('polLevelMin')?.value ?? 0);
    const maxAllowed = Math.max(minAllowed, Number($('polLevelMax')?.value ?? 4));
    const defaultLvl = Math.min(maxAllowed, Math.max(minAllowed, Number($('polLevelDefault')?.value ?? 4)));

    const payload = {
        after_exam: {
            allow_std_code_A: Boolean($('polAllowA')?.checked),
            allow_user_code_B: Boolean($('polAllowB')?.checked),
            allow_ai_suggestion_C: Boolean($('polAllowC')?.checked),
            enabled_diff_pairs: enabledPairs,
            suggestion_level: {
                default: defaultLvl,
                min_allowed: minAllowed,
                max_allowed: maxAllowed,
                user_switchable: Boolean($('polUserSwitchable')?.checked),
            },
        },
    };

    btn.disabled = true;
    if (statusEl) {
        statusEl.textContent = '正在儲存考後檢視設定...';
        statusEl.style.color = '#93c5fd';
    }
    try {
        const res = await Portal.request('/exams/' + encodeURIComponent(examUuid) + '/visibility-policy', 'PATCH', payload);
        currentVisibilityPolicy = res?.visibility_policy || currentVisibilityPolicy;
        hydrateVisibilityPolicyPanel(currentVisibilityPolicy);
        if (statusEl) {
            statusEl.textContent = '✓ 已套用設定，學生端將依此規則即時生效。';
            statusEl.style.color = '#6ee7b7';
        }
        await render();
    } catch (err) {
        if (statusEl) {
            statusEl.textContent = `儲存失敗：${err.message}`;
            statusEl.style.color = '#fca5a5';
        }
    } finally {
        btn.disabled = false;
    }
});

$('refresh').onclick = render;
if ($('downloadHtmlReport')) $('downloadHtmlReport').onclick = downloadHtmlReport;
if ($('exportPdfReport')) $('exportPdfReport').onclick = exportPdfReport;
$('exams').onchange = () => {
    currentReportState = null;
    currentSuggestionLevel = null;
    setExportButtonsEnabled(false);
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
