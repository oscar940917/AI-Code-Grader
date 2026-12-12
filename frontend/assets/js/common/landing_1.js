// landing_1.js - detect real server login state via /api/v1/users/me
// + scripted virtual mouse, human-paced C++ typing, button click, and 8s hold loop animation
(async () => {
    const navBtn = document.getElementById('navAuthBtn');
    const heroPrimary = document.getElementById('heroPrimaryBtn');
    const heroSecondary = document.getElementById('heroSecondaryBtn');

    function getRoleDashboard(role) {
        if (role === 'admin') return { url: '/teacher/dashboard', label: '進入教師工作台' };
        if (role === 'ta') return { url: '/ta/dashboard', label: '進入助教專區' };
        return { url: '/student/dashboard', label: '進入學生工作台' };
    }

    try {
        const res = await fetch('/api/v1/users/me', { credentials: 'include' });
        if (!res.ok) return; // guest stays on /login + /register buttons
        const payload = await res.json();
        const user = payload?.data;
        if (!user?.role) return;

        const target = getRoleDashboard(user.role);
        if (navBtn) {
            navBtn.href = target.url;
            navBtn.textContent = '進入系統';
        }
        if (heroPrimary) {
            heroPrimary.href = target.url;
            heroPrimary.textContent = target.label;
        }
        if (heroSecondary) {
            heroSecondary.href = '/profile';
            heroSecondary.textContent = '帳號設定';
        }
    } catch {
        // if offline or unauthed, keep default /login buttons
    }
})();

// Scripted interactive code showcase animation on /
(() => {
    const stage = document.getElementById('demoStage');
    const cursor = document.getElementById('virtualCursor');
    const codeBox = document.getElementById('demoCodeBox');
    const codeText = document.getElementById('demoCodeText');
    const placeholder = document.getElementById('demoPlaceholder');
    const runBtn = document.getElementById('demoRunBtn');
    const runBtnText = document.getElementById('demoRunBtnText');
    const stageStatus = document.getElementById('demoStageStatus');
    const actionHint = document.getElementById('demoActionHint');
    const stepCompile = document.getElementById('demoStepCompile');
    const stepTests = document.getElementById('demoStepTests');
    const stepAI = document.getElementById('demoStepAI');
    const compileVal = document.getElementById('demoCompileVal');
    const testsVal = document.getElementById('demoTestsVal');
    const aiVal = document.getElementById('demoAiVal');

    if (!stage || !cursor || !codeBox || !codeText || !runBtn) return;

    const SAMPLE_CODE = [
        '// 讀取兩個整數並輸出總和',
        '#include <iostream>',
        'using namespace std;',
        '',
        'int main() {',
        '    int a, b;',
        '    if (cin >> a >> b) {',
        '        cout << a + b << "\\n";',
        '    }',
        '    return 0;',
        '}',
    ].join('\n');

    const activeTimers = new Set();
    let runToken = 0;

    function clearAllTimers() {
        for (const id of activeTimers) clearTimeout(id);
        activeTimers.clear();
    }

    function wait(ms, token) {
        return new Promise((resolve) => {
            const id = setTimeout(() => {
                activeTimers.delete(id);
                resolve(token === runToken);
            }, ms);
            activeTimers.add(id);
        });
    }

    // dynamically compute target coordinates relative to the demoStage container
    function getRelativeCoords(el, rx = 0.5, ry = 0.5) {
        const sRect = stage.getBoundingClientRect();
        const tRect = el.getBoundingClientRect();
        return {
            x: (tRect.left - sRect.left) + tRect.width * rx,
            y: (tRect.top - sRect.top) + tRect.height * ry,
        };
    }

    function moveCursorTo(x, y, visible = true) {
        cursor.classList.toggle('is-visible', visible);
        cursor.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
    }

    async function clickAt(el, rx, ry, token) {
        const pos = getRelativeCoords(el, rx, ry);
        moveCursorTo(pos.x, pos.y, true);
        if (!(await wait(760, token))) return false;
        cursor.classList.add('is-clicking');
        if (!(await wait(240, token))) return false;
        cursor.classList.remove('is-clicking');
        return true;
    }

    function renderHighlightedDemoCode(rawCode) {
        if (window.ACGCode?.highlightHtml) {
            codeText.innerHTML = window.ACGCode.highlightHtml(rawCode);
        } else {
            codeText.textContent = rawCode;
        }
    }

    function resetStage() {
        codeText.innerHTML = '';
        placeholder.classList.remove('is-hidden');
        codeBox.classList.remove('is-focused');
        runBtn.classList.remove('is-pressed', 'is-running');
        runBtnText.textContent = '執行測試 / AI 評測';
        stageStatus.textContent = 'solution.cpp · 等待作答';
        actionHint.textContent = '沙盒 + 雙 AI 評測管線待命';

        for (const pill of [stepCompile, stepTests, stepAI]) {
            pill.classList.remove('is-active', 'ok');
        }
        compileVal.textContent = '等待執行';
        testsVal.textContent = '等待執行';
        aiVal.textContent = '等待執行';

        // park cursor just outside top-right corner of the card
        const sRect = stage.getBoundingClientRect();
        moveCursorTo((sRect.width || 420) + 28, -28, false);
    }

    async function runLoop(token) {
        while (token === runToken) {
            resetStage();
            if (!(await wait(700, token))) return;

            // Step 1: Virtual cursor smoothly enters and clicks the empty code box
            stageStatus.textContent = 'solution.cpp · 準備輸入程式';
            if (!(await clickAt(codeBox, 0.28, 0.28, token))) return;
            codeBox.classList.add('is-focused');
            placeholder.classList.add('is-hidden');
            stageStatus.textContent = 'solution.cpp · 正在撰寫 C++';
            if (!(await wait(260, token))) return;

            // Step 2: Human-paced typing into the code editor with live ACGCode syntax highlighting
            let typed = '';
            for (let i = 0; i < SAMPLE_CODE.length; i++) {
                const ch = SAMPLE_CODE[i];
                typed += ch;
                renderHighlightedDemoCode(typed);
                const delay = ch === '\n'
                    ? 135
                    : (ch === ' ' ? 22 : (28 + (i * 17) % 34));
                if (!(await wait(delay, token))) return;
            }
            if (!(await wait(350, token))) return;

            // Step 3: Move cursor to the Run / AI Evaluate button & click it
            const btnPos = getRelativeCoords(runBtn, 0.5, 0.5);
            moveCursorTo(btnPos.x, btnPos.y, true);
            if (!(await wait(760, token))) return;
            cursor.classList.add('is-clicking');
            runBtn.classList.add('is-pressed');
            if (!(await wait(220, token))) return;
            cursor.classList.remove('is-clicking');
            runBtn.classList.remove('is-pressed');
            codeBox.classList.remove('is-focused');

            // park cursor gracefully away from results
            const sRect = stage.getBoundingClientRect();
            moveCursorTo((sRect.width || 420) + 24, (sRect.height || 360) * 0.55, false);

            // Step 4: Sequential scripted grading results (Compile -> Tests -> Dual AI 100/100)
            runBtn.classList.add('is-running');
            runBtnText.textContent = '評測執行中...';
            stageStatus.textContent = 'solution.cpp · Docker 沙盒編譯中';
            actionHint.textContent = '正在於無網路隔離容器內執行 g++ 編譯...';
            stepCompile.classList.add('is-active');
            compileVal.textContent = '編譯中...';
            if (!(await wait(700, token))) return;

            stepCompile.classList.remove('is-active');
            stepCompile.classList.add('ok');
            compileVal.textContent = '編譯通過 ✓';

            stageStatus.textContent = 'solution.cpp · 執行自動測資比對';
            actionHint.textContent = '正在驗證範例與隱藏測資...';
            stepTests.classList.add('is-active');
            testsVal.textContent = '測試中...';
            if (!(await wait(750, token))) return;

            stepTests.classList.remove('is-active');
            stepTests.classList.add('ok');
            testsVal.textContent = '測資通過 3/3 ✓';

            stageStatus.textContent = 'solution.cpp · 雙 AI 交叉評分中';
            actionHint.textContent = 'GPT × Gemini 平行評斷並檢核差距...';
            stepAI.classList.add('is-active');
            aiVal.textContent = '評分中...';
            if (!(await wait(850, token))) return;

            stepAI.classList.remove('is-active');
            stepAI.classList.add('ok');
            aiVal.textContent = '100 / 100';
            runBtn.classList.remove('is-running');
            runBtnText.textContent = '評測完成 ✓';
            stageStatus.textContent = 'solution.cpp · 雙 AI 自動確認通過';
            actionHint.textContent = '評測完成，8 秒後自動重播示範';

            // Hold completed results for 8 seconds before cleanly resetting & looping
            if (!(await wait(8000, token))) return;
        }
    }

    function startDemo() {
        clearAllTimers();
        runToken += 1;
        runLoop(runToken);
    }

    document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
            clearAllTimers();
            runToken += 1;
        } else {
            startDemo();
        }
    });
    window.addEventListener('pagehide', () => {
        clearAllTimers();
        runToken += 1;
    });

    startDemo();
})();
