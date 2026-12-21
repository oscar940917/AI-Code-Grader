// /questions - Monaco Editor + File Upload + Default/Custom Sandbox Runner + Student Submission
let loaded = null;
let loadedPublicTests = [];
let loadedSubmissionUuid = null;
let cleanBaselineCode = '';
let isDirty = false;
let hasLoadedPreviousCode = false;
let activeLoadSeq = 0;
let monacoEditor = null;
let isRunningSandbox = false;
const MAX_CUSTOM_TESTS = 5;
const DEFAULT_CPP_STARTER = '#include <iostream>\nusing namespace std;\n\nint main() {\n    \n    return 0;\n}\n';

const $ = (id) => document.getElementById(id);
let isTeacher = ['teacher', 'admin'].includes(current?.role);

cleanBaselineCode = DEFAULT_CPP_STARTER;

// =========================================================
// Dirty State Tracking & Unsaved Changes Warning
// =========================================================
function refreshDirtyState() {
  const curCode = getEditorCode();
  isDirty = !isTeacher && Boolean(loaded) && curCode !== cleanBaselineCode;

  const badge = $('editorStateHint');
  if (badge) {
    badge.className = 'q-editor-state-badge';
    if (isTeacher || !loaded) {
      badge.hidden = true;
      badge.textContent = '';
    } else if (isDirty) {
      badge.hidden = false;
      badge.classList.add('is-dirty');
      badge.textContent = '● 有未儲存變更';
    } else if (hasLoadedPreviousCode && loadedSubmissionUuid) {
      badge.hidden = false;
      badge.classList.add('is-loaded');
      badge.textContent = '✓ 已載入上次練習程式';
    } else if (loadedSubmissionUuid) {
      badge.hidden = false;
      badge.classList.add('is-saved');
      badge.textContent = '✓ 已正式繳交';
    } else {
      badge.hidden = true;
      badge.textContent = '';
    }
  }

  const sendBtn = $('send');
  if (sendBtn && !isTeacher) {
    sendBtn.textContent = loadedSubmissionUuid ? '更新正式繳交' : '正式繳交';
  }
}

window.hasUnsavedCodeChanges = () => !isTeacher && isDirty;

window.addEventListener('beforeunload', (e) => {
  if (!isTeacher && isDirty) {
    e.preventDefault();
    e.returnValue = '';
  }
});

// =========================================================
// Monaco Editor initialization (aligned with /student/exam)
// =========================================================
function getEditorCode() {
  if (monacoEditor) return monacoEditor.getValue();
  return $('code')?.value || '';
}

function setEditorCode(text, { markClean = false } = {}) {
  const value = String(text ?? '');
  if (markClean) {
    cleanBaselineCode = value;
  }
  if ($('code')) $('code').value = value;
  if (monacoEditor && monacoEditor.getValue() !== value) {
    monacoEditor.setValue(value);
  }
  refreshDirtyState();
}

function enableFallbackTextarea() {
  const container = $('monacoEditorContainer');
  const ta = $('code');
  if (container) container.hidden = true;
  if (ta) {
    ta.hidden = false;
    if (!ta.value) ta.value = DEFAULT_CPP_STARTER;
    ta.addEventListener('input', refreshDirtyState);
  }
  refreshDirtyState();
}

function initMonacoEditor() {
  const container = $('monacoEditorContainer');
  if (!container || typeof window.require !== 'function') {
    enableFallbackTextarea();
    return;
  }
  try {
    window.require.config({
      paths: { vs: 'https://cdnjs.cloudflare.com/ajax/libs/monaco-editor/0.43.0/min/vs' },
    });
    window.require(
      ['vs/editor/editor.main'],
      () => {
        const initialValue = ($('code')?.value && $('code').value.length > 0)
          ? $('code').value
          : DEFAULT_CPP_STARTER;
        const themeName = document.documentElement.dataset.acgTheme === 'light' ? 'vs' : 'vs-dark';
        monacoEditor = window.monaco.editor.create(container, {
          value: initialValue,
          language: 'cpp',
          theme: themeName,
          automaticLayout: true,
          fontSize: 15,
          minimap: { enabled: false },
          scrollBeyondLastLine: false,
          tabSize: 4,
        });
        if ($('code')) $('code').value = initialValue;
        monacoEditor.onDidChangeModelContent(() => {
          if ($('code')) $('code').value = monacoEditor.getValue();
          refreshDirtyState();
          onPracticeCodeEdited();
        });
        refreshDirtyState();
      },
      () => {
        enableFallbackTextarea();
      }
    );
  } catch {
    enableFallbackTextarea();
  }
}

initMonacoEditor();

// =========================================================
// Question Picker Modal controls
// =========================================================
function openQuestionPicker() {
  $('pickerBackdrop').hidden = false;
  $('pickerDrawer').hidden = false;
  window.renderQuestionPicker?.();
}

function closeQuestionPicker() {
  $('pickerBackdrop').hidden = true;
  $('pickerDrawer').hidden = true;
}

window.openQuestionPicker = openQuestionPicker;
window.closeQuestionPicker = closeQuestionPicker;
window.getLoadedQuestionUuid = () => loaded;

// =========================================================
// Default & Custom Test Case UI
// =========================================================
function updateActionButtons() {
  if ($('send')) $('send').disabled = isTeacher || !loaded;
  if ($('runDefaultBtn')) {
    $('runDefaultBtn').disabled = isRunningSandbox || !loaded || loadedPublicTests.length === 0;
  }
  if ($('runCustomBtn')) {
    $('runCustomBtn').disabled = isRunningSandbox || !loaded;
  }
}

function renderDefaultTestsPreview(tests) {
  const wrap = $('defaultTestsPreview');
  const countEl = $('defaultTestsCount');
  if (!wrap) return;
  wrap.replaceChildren();

  if (countEl) countEl.textContent = `${tests.length} 組公開測資`;

  if (!tests.length) {
    const empty = document.createElement('div');
    empty.className = 'q-pick-empty';
    empty.textContent = '此題目尚未設定公開範例測資，可切換至「自訂測資」分頁輸入測試資料執行。';
    wrap.append(empty);
    return;
  }

  tests.forEach((t, idx) => {
    const card = document.createElement('div');
    card.className = 'q-test-preview-card';

    const head = document.createElement('div');
    head.className = 'q-test-preview-head';
    head.textContent = `公開測資 #${idx + 1}`;
    card.append(head);

    const grid = document.createElement('div');
    grid.className = 'q-test-io-two';

    const colIn = document.createElement('div');
    const lblIn = document.createElement('label');
    lblIn.textContent = '輸入 (stdin)';
    const preIn = document.createElement('pre');
    preIn.textContent = t.input === '' ? '（無輸入）' : String(t.input);
    colIn.append(lblIn, preIn);

    const colOut = document.createElement('div');
    const lblOut = document.createElement('label');
    lblOut.textContent = '預期輸出 (expected)';
    const preOut = document.createElement('pre');
    preOut.textContent = t.output === '' ? '（空字串）' : String(t.output);
    colOut.append(lblOut, preOut);

    grid.append(colIn, colOut);
    card.append(grid);
    wrap.append(card);
  });
}

function updateCustomTestMeta() {
  const list = $('customTestsList');
  if (!list) return;
  const rows = [...list.querySelectorAll('.q-custom-row')];
  rows.forEach((row, idx) => {
    const title = row.querySelector('.q-custom-row-title');
    if (title) title.textContent = `自訂測資 #${idx + 1}`;
    const delBtn = row.querySelector('.q-del-row-btn');
    if (delBtn) delBtn.hidden = rows.length <= 1;
  });
  if ($('customTestsCount')) {
    $('customTestsCount').textContent = `${rows.length} / ${MAX_CUSTOM_TESTS} 組`;
  }
  if ($('addCustomTestBtn')) {
    $('addCustomTestBtn').disabled = rows.length >= MAX_CUSTOM_TESTS;
  }
}

function addCustomTestRow(stdinVal = '', expectedVal = '') {
  const list = $('customTestsList');
  if (!list) return;
  if (list.querySelectorAll('.q-custom-row').length >= MAX_CUSTOM_TESTS) return;

  const row = document.createElement('div');
  row.className = 'q-custom-row';

  const head = document.createElement('div');
  head.className = 'q-custom-row-head';
  const title = document.createElement('span');
  title.className = 'q-custom-row-title';
  const delBtn = document.createElement('button');
  delBtn.type = 'button';
  delBtn.className = 'q-del-row-btn';
  delBtn.textContent = '刪除';
  delBtn.onclick = () => {
    if (list.querySelectorAll('.q-custom-row').length <= 1) return;
    row.remove();
    updateCustomTestMeta();
  };
  head.append(title, delBtn);

  const grid = document.createElement('div');
  grid.className = 'q-test-io-two';

  const colIn = document.createElement('div');
  const lblIn = document.createElement('label');
  lblIn.textContent = '輸入 (stdin)';
  const taIn = document.createElement('textarea');
  taIn.className = 'q-custom-textarea js-custom-stdin';
  taIn.placeholder = '例如：3\n10 20 30';
  taIn.value = stdinVal;
  colIn.append(lblIn, taIn);

  const colOut = document.createElement('div');
  const lblOut = document.createElement('label');
  lblOut.textContent = '預期輸出 (expected，選填)';
  const taOut = document.createElement('textarea');
  taOut.className = 'q-custom-textarea js-custom-expected';
  taOut.placeholder = '留空則僅顯示實際 stdout 輸出';
  taOut.value = expectedVal;
  colOut.append(lblOut, taOut);

  grid.append(colIn, colOut);
  row.append(head, grid);
  list.append(row);
  updateCustomTestMeta();
}

function collectCustomTests() {
  const list = $('customTestsList');
  if (!list) return [];
  return [...list.querySelectorAll('.q-custom-row')].slice(0, MAX_CUSTOM_TESTS).map((row) => ({
    stdin: row.querySelector('.js-custom-stdin')?.value || '',
    expected_output: row.querySelector('.js-custom-expected')?.value || '',
  }));
}

function switchSandboxTab(tabName) {
  const isCustom = tabName === 'custom';
  if ($('tabDefaultTests')) $('tabDefaultTests').hidden = isCustom;
  if ($('tabCustomTests')) $('tabCustomTests').hidden = !isCustom;
  document.querySelectorAll('.q-sandbox-tab').forEach((btn) => {
    const active = btn.dataset.tab === tabName;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  });
}

document.querySelectorAll('.q-sandbox-tab').forEach((btn) => {
  btn.addEventListener('click', () => switchSandboxTab(btn.dataset.tab));
});

$('addCustomTestBtn')?.addEventListener('click', () => addCustomTestRow());
addCustomTestRow();

function renderSandboxResult(data) {
  const area = $('runResultArea');
  if (!area) return;
  area.hidden = false;
  area.replaceChildren();

  const bar = document.createElement('div');
  bar.className = 'q-run-summary-bar';

  const left = document.createElement('div');
  left.className = 'q-run-summary-left';

  const badge = document.createElement('span');
  const modeLabel = data.mode === 'custom' ? '自訂測資' : '預設測資';

  if (data.status === 'COMPILATION_ERROR') {
    badge.className = 'q-run-badge is-fail';
    badge.textContent = `${modeLabel} · 編譯失敗`;
  } else if (data.status === 'UNAVAILABLE') {
    badge.className = 'q-run-badge is-fail';
    badge.textContent = '沙盒環境暫時無法使用';
  } else if (data.status === 'RUNTIME_ERROR') {
    badge.className = 'q-run-badge is-fail';
    badge.textContent = `${modeLabel} · 執行發生錯誤`;
  } else if (data.checked_total > 0) {
    const allPass = data.passed_count === data.checked_total;
    badge.className = `q-run-badge ${allPass ? 'is-pass' : 'is-fail'}`;
    badge.textContent = `${modeLabel} · 通過 ${data.passed_count} / ${data.checked_total} 筆`;
  } else {
    badge.className = 'q-run-badge is-info';
    badge.textContent = `${modeLabel} · 執行完成（僅輸出檢視）`;
  }

  left.append(badge);

  const dur = document.createElement('span');
  dur.className = 'q-run-duration';
  dur.textContent = Number.isFinite(data.duration_ms) ? `耗時 ${data.duration_ms} ms` : '';

  bar.append(left, dur);
  area.append(bar);

  if (data.status === 'COMPILATION_ERROR' || data.status === 'UNAVAILABLE') {
    const errPre = document.createElement('div');
    errPre.className = 'q-run-compile-err';
    errPre.textContent = data.message || '編譯或沙盒執行失敗';
    area.append(errPre);
    return;
  }

  const results = Array.isArray(data.results) ? data.results : [];
  if (!results.length) {
    const note = document.createElement('div');
    note.className = 'q-pane-desc';
    note.textContent = data.message || '沒有回傳任何測資輸出。';
    area.append(note);
    return;
  }

  const list = document.createElement('div');
  list.className = 'q-run-cases-list';

  for (const r of results) {
    const card = document.createElement('div');
    let cls = 'is-info';
    let statusText = '僅檢視輸出';
    if (r.error) {
      cls = 'is-fail';
      statusText = '執行錯誤 ✗';
    } else if (r.has_expected) {
      cls = r.passed ? 'is-pass' : 'is-fail';
      statusText = r.passed ? '通過 ✓' : '未通過 ✗';
    }
    card.className = `q-run-case-card ${cls}`;

    const head = document.createElement('div');
    head.className = 'q-run-case-head';
    const name = document.createElement('span');
    name.textContent = `測資 #${r.index}`;
    const pill = document.createElement('span');
    pill.className = `q-run-badge ${cls}`;
    pill.textContent = statusText;
    head.append(name, pill);
    card.append(head);

    const io = document.createElement('div');
    io.className = 'q-run-io-three';

    const makeCol = (label, text, mutedFallback) => {
      const col = document.createElement('div');
      col.className = 'q-run-io-col';
      const lbl = document.createElement('label');
      lbl.textContent = label;
      const pre = document.createElement('pre');
      if (text === null || text === undefined || text === '') {
        pre.className = 'is-muted';
        pre.textContent = mutedFallback;
      } else {
        pre.textContent = String(text);
      }
      col.append(lbl, pre);
      return col;
    };

    io.append(
      makeCol('輸入 (stdin)', r.input, '（無輸入）'),
      makeCol('預期輸出 (expected)', r.has_expected ? r.expected : '', r.has_expected ? '（空字串）' : '（未設定預期輸出）'),
      makeCol('實際輸出 (actual)', r.actual, '（無輸出）')
    );
    card.append(io);

    if (r.error) {
      const errDiv = document.createElement('div');
      errDiv.className = 'q-run-case-err';
      errDiv.textContent = `錯誤訊息：${r.error}`;
      card.append(errDiv);
    }

    list.append(card);
  }

  area.append(list);
}

async function runSandbox(mode) {
  if (!loaded || isRunningSandbox) return;
  const code = getEditorCode();
  if (!code.trim()) {
    Portal.status('請先輸入或上傳 C++ 程式碼再執行測試');
    return;
  }

  const payload = { mode, code };
  if (mode === 'custom') {
    switchSandboxTab('custom');
    payload.custom_tests = collectCustomTests();
    if (!payload.custom_tests.length) {
      Portal.status('請至少新增 1 組自訂測資');
      return;
    }
  } else {
    switchSandboxTab('default');
    if (!loadedPublicTests.length) {
      Portal.status('此題目沒有公開範例測資，請改用「自訂測資」');
      return;
    }
  }

  isRunningSandbox = true;
  updateActionButtons();
  const activeBtn = mode === 'custom' ? $('runCustomBtn') : $('runDefaultBtn');
  const prevLabel = activeBtn?.textContent;
  if (activeBtn) activeBtn.textContent = '編譯與執行中...';
  Portal.status('正在將程式碼送往沙盒執行測試（不計入正式成績）...');

  try {
    const res = await Portal.request('/questions/' + encodeURIComponent(loaded) + '/run', 'POST', payload);
    renderSandboxResult(res);
    if (res?.compiled_receipt) {
      enablePracticeAiAfterCompile(code, res.practicing_policy);
    }
    Portal.status('沙盒試跑完成');
  } catch (e) {
    Portal.status(e.message || '沙盒試跑失敗');
  } finally {
    isRunningSandbox = false;
    if (activeBtn && prevLabel) activeBtn.textContent = prevLabel;
    updateActionButtons();
  }
}

// =========================================================
// Practicing Mode Post-Compile AI Suggestion & B vs C Diff
// =========================================================
const PRACTICE_LEVEL_DEFS = [
  { level: 0, label: 'L0 不顯示' },
  { level: 1, label: 'L1 文字提示' },
  { level: 2, label: 'L2 局部遮罩 Diff' },
  { level: 3, label: 'L3 區塊級 Diff' },
  { level: 4, label: 'L4 完整 Diff' },
];

let lastCompiledCode = null;
let lastCompiledQuestion = null;
let practicePolicy = {
  suggestion_level: { default: 2, min_allowed: 0, max_allowed: 3, user_switchable: true },
};
let practiceSelectedLevel = 2;
let practiceAiLoadedForCompiled = false;
let isFetchingPracticeAi = false;

function normalizePracticeCode(code) {
  return String(code ?? '').replace(/\r\n?/g, '\n');
}

function resetPracticeAiPanel() {
  lastCompiledCode = null;
  lastCompiledQuestion = null;
  practiceAiLoadedForCompiled = false;
  const panel = $('practiceAiPanel');
  if (panel) panel.hidden = true;
  if ($('practiceAiOutput')) $('practiceAiOutput').replaceChildren();
  if ($('practiceAiStatus')) $('practiceAiStatus').textContent = '';
}

function renderPracticeLevelButtons() {
  const wrap = $('practiceLevelButtons');
  if (!wrap) return;
  wrap.replaceChildren();
  const lvlCfg = practicePolicy?.suggestion_level || { default: 2, min_allowed: 0, max_allowed: 3, user_switchable: true };
  const minL = isTeacher ? 0 : (Number(lvlCfg.min_allowed) || 0);
  const maxL = isTeacher ? 4 : (Number.isFinite(Number(lvlCfg.max_allowed)) ? Number(lvlCfg.max_allowed) : 3);
  const switchable = isTeacher ? true : (lvlCfg.user_switchable !== false);

  for (const def of PRACTICE_LEVEL_DEFS) {
    if (def.level > maxL && !isTeacher) continue;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'q-practice-level-btn' + (def.level === practiceSelectedLevel ? ' is-active' : '');
    btn.textContent = def.label;
    const inRange = def.level >= minL && def.level <= maxL;
    btn.disabled = !inRange || !switchable || isFetchingPracticeAi;
    btn.onclick = () => {
      if (btn.disabled || practiceSelectedLevel === def.level) return;
      practiceSelectedLevel = def.level;
      renderPracticeLevelButtons();
      if (practiceAiLoadedForCompiled && lastCompiledCode === normalizePracticeCode(getEditorCode())) {
        requestPracticeAiSuggestion();
      }
    };
    wrap.append(btn);
  }
}

function enablePracticeAiAfterCompile(compiledCode, serverPolicy) {
  lastCompiledCode = normalizePracticeCode(compiledCode);
  lastCompiledQuestion = loaded;
  practiceAiLoadedForCompiled = false;
  if (serverPolicy && typeof serverPolicy === 'object') {
    practicePolicy = serverPolicy;
    const lvl = serverPolicy.suggestion_level || {};
    practiceSelectedLevel = Number.isFinite(Number(lvl.default)) ? Number(lvl.default) : 2;
  }
  const panel = $('practiceAiPanel');
  if (panel) panel.hidden = false;
  if ($('requestPracticeAiBtn')) $('requestPracticeAiBtn').disabled = false;
  if ($('practiceAiStatus')) {
    $('practiceAiStatus').textContent = '編譯／測試已完成！點擊右側「取得 AI 修改建議」即可檢視 B vs C 差異比對，切換等級不重複呼叫 AI。';
    $('practiceAiStatus').style.color = '#93c5fd';
  }
  if ($('practiceAiOutput')) $('practiceAiOutput').replaceChildren();
  renderPracticeLevelButtons();
}

function onPracticeCodeEdited() {
  if (!lastCompiledCode) return;
  const currentNorm = normalizePracticeCode(getEditorCode());
  const isStale = currentNorm !== lastCompiledCode || loaded !== lastCompiledQuestion;
  const btn = $('requestPracticeAiBtn');
  if (btn) btn.disabled = isStale || isFetchingPracticeAi;
  if (isStale && $('practiceAiStatus')) {
    $('practiceAiStatus').textContent = '程式碼已修改，請先重新執行編譯與沙盒試跑，再取得最新的 AI 修改建議。';
    $('practiceAiStatus').style.color = '#fcd34d';
  }
}

function renderPracticeAiCodeView(codeView, cachedHit) {
  const out = $('practiceAiOutput');
  if (!out) return;
  out.replaceChildren();
  if (!codeView) return;

  const cObj = codeView.artifacts?.C || {};
  const lvl = Number(codeView.suggestion_level?.current ?? 0);

  if (lvl === 0) {
    const note = document.createElement('div');
    note.className = 'q-practice-ai-hint is-muted';
    note.textContent = '目前提示等級為 L0（不顯示 AI 建議程式碼），僅顯示上方編譯與測資狀態。請調高提示等級以檢視引導或 Diff。';
    out.append(note);
    return;
  }

  if (cObj.hint) {
    const hintBox = document.createElement('div');
    hintBox.className = 'q-practice-ai-hint';
    const head = document.createElement('div');
    head.className = 'q-practice-ai-hint-head';
    head.textContent = `AI 建議方向（${cObj.level_label || `L${lvl}`}）${cachedHit ? ' · 已套用快取（未重呼 AI）' : ''}`;
    const body = document.createElement('div');
    body.className = 'q-practice-ai-hint-body';
    body.textContent = cObj.hint;
    hintBox.append(head, body);
    if (lvl === 1 && Array.isArray(cObj.error_lines) && cObj.error_lines.length && window.ACGCode) {
      const ln = document.createElement('div');
      ln.className = 'q-practice-ai-lines';
      ln.textContent = `建議檢查行號：${ACGCode.formatLineBadge(cObj.error_lines)}（L1 不顯示程式碼片段）`;
      hintBox.append(ln);
    }
    out.append(hintBox);
  }

  if (lvl >= 2 && Array.isArray(codeView.diffs?.B_vs_C) && codeView.diffs.B_vs_C.length && window.ACGCode) {
    out.append(ACGCode.createDiffViewer(codeView.diffs.B_vs_C, {
      leftLabel: '我的程式碼 (B)',
      rightLabel: 'AI 建議碼 (C)',
      badgeText: cObj.level_label || `L${lvl}`,
      maxHeight: '380px',
    }));
  }
}

async function requestPracticeAiSuggestion() {
  if (!loaded || isFetchingPracticeAi) return;
  const code = getEditorCode();
  if (normalizePracticeCode(code) !== lastCompiledCode || loaded !== lastCompiledQuestion) {
    if ($('practiceAiStatus')) {
      $('practiceAiStatus').textContent = '請先完成目前程式碼的編譯／沙盒測試後再取得 AI 建議。';
      $('practiceAiStatus').style.color = '#fca5a5';
    }
    return;
  }

  isFetchingPracticeAi = true;
  const btn = $('requestPracticeAiBtn');
  if (btn) {
    btn.disabled = true;
    btn.textContent = practiceAiLoadedForCompiled ? '套用提示等級中...' : 'AI 分析建議中...';
  }
  renderPracticeLevelButtons();
  if ($('practiceAiStatus')) {
    $('practiceAiStatus').textContent = practiceAiLoadedForCompiled
      ? '正在依所選提示等級即時過濾已生成的 AI 建議...'
      : '正在依編譯結果生成 AI 修改建議與 Diff 比對...';
    $('practiceAiStatus').style.color = '#93c5fd';
  }

  try {
    const res = await Portal.request('/questions/' + encodeURIComponent(loaded) + '/ai-suggestion', 'POST', {
      code,
      suggestion_level: practiceSelectedLevel,
    });
    practiceAiLoadedForCompiled = true;
    if (res?.code_view?.suggestion_level?.current !== undefined) {
      practiceSelectedLevel = Number(res.code_view.suggestion_level.current);
    }
    renderPracticeAiCodeView(res.code_view, Boolean(res.cached));
    if ($('practiceAiStatus')) {
      $('practiceAiStatus').textContent = res.cached
        ? `已即時切換至 ${res.code_view?.suggestion_level?.level_label || ''}（單次生成快取，未重複呼叫 AI）。`
        : `AI 修改建議已生成（${res.code_view?.suggestion_level?.level_label || ''}），切換上方提示等級可即時調整揭露比例。`;
      $('practiceAiStatus').style.color = '#6ee7b7';
    }
  } catch (err) {
    if ($('practiceAiStatus')) {
      $('practiceAiStatus').textContent = err.message || '取得 AI 修改建議失敗';
      $('practiceAiStatus').style.color = '#fca5a5';
    }
  } finally {
    isFetchingPracticeAi = false;
    if (btn) {
      btn.disabled = normalizePracticeCode(getEditorCode()) !== lastCompiledCode;
      btn.textContent = practiceAiLoadedForCompiled ? '重新套用 AI 建議' : '取得 AI 修改建議';
    }
    renderPracticeLevelButtons();
  }
}

$('requestPracticeAiBtn')?.addEventListener('click', requestPracticeAiSuggestion);
$('code')?.addEventListener('input', onPracticeCodeEdited);

$('runDefaultBtn')?.addEventListener('click', () => runSandbox('default'));
$('runCustomBtn')?.addEventListener('click', () => runSandbox('custom'));
$('resetCodeBtn')?.addEventListener('click', () => {
  if (confirm('確定將編輯器內容重設為 C++ 基本範本？')) {
    setEditorCode(DEFAULT_CPP_STARTER, { markClean: false });
  }
});

// =========================================================
// Structured Rubrics Rendering (Left-aligned rule + Right-aligned score pill)
// =========================================================
function parseRubricItems(grades) {
  if (!grades || typeof grades !== 'object') return [];

  const detectType = (rawType, text) => {
    if (rawType === 'auto_test') return 'auto_test';
    if (rawType === 'ai') return 'ai';
    if (/^\s*\[?\s*自動測資\s*\]?/i.test(String(text || ''))) return 'auto_test';
    return 'ai';
  };

  const cleanRuleText = (text) => String(text ?? '')
    .replace(/^\s*\[\s*(?:自動測資|AI\s*評斷?)\s*\]\s*/i, '')
    .trim();

  if (Array.isArray(grades.grading_rules) && grades.grading_rules.length) {
    return grades.grading_rules
      .filter((r) => isTeacher || r?.visible_to_student !== false)
      .map((r, idx) => ({
        type: detectType(r?.type, r?.rule || r?.name),
        text: cleanRuleText(r?.rule ?? r?.name) || `評分項目 ${idx + 1}`,
        score: Number.isFinite(Number(r?.points ?? r?.score)) ? Number(r?.points ?? r?.score) : null,
        visibleToStudent: r?.visible_to_student !== false,
      }))
      .filter((r) => r.text);
  }

  if (Array.isArray(grades.rubrics) && grades.rubrics.length) {
    return grades.rubrics
      .filter((r) => isTeacher || r?.visible_to_student !== false)
      .map((r, idx) => ({
        type: detectType(r?.type, r?.name),
        text: cleanRuleText(r?.name) || `評分項目 ${idx + 1}`,
        score: Number.isFinite(Number(r?.score)) ? Number(r?.score) : null,
        visibleToStudent: r?.visible_to_student !== false,
      }))
      .filter((r) => r.text);
  }

  if (Array.isArray(grades.rules) && grades.rules.length) {
    return grades.rules
      .map((raw) => {
        const str = String(raw ?? '').trim();
        if (!str) return null;
        const m = str.match(/^(.*?)[：:]\s*(\d+(?:\.\d+)?)\s*分\s*$/);
        const body = m ? m[1] : str;
        return {
          type: detectType(null, body),
          text: cleanRuleText(body),
          score: m ? Number(m[2]) : null,
          visibleToStudent: true,
        };
      })
      .filter(Boolean);
  }

  return [];
}

function renderRubrics(grades) {
  const wrap = $('rubricsWrap');
  const list = $('rubricsList');
  const totalChip = $('rubricsTotalChip');
  if (!wrap || !list) return;

  list.replaceChildren();
  const items = parseRubricItems(grades);
  const explicitTotal = Number(grades?.total);
  const hasExplicitTotal = Number.isFinite(explicitTotal) && explicitTotal > 0;

  if (!items.length) {
    if (hasExplicitTotal) {
      if (totalChip) {
        totalChip.textContent = `總分 ${explicitTotal} 分`;
        totalChip.hidden = false;
      }
      const emptyLi = document.createElement('li');
      emptyLi.className = 'q-rubric-item';
      const emptyTxt = document.createElement('div');
      emptyTxt.className = 'q-rubric-text';
      emptyTxt.style.opacity = '0.75';
      emptyTxt.textContent = '本題評分細項未公開。';
      emptyLi.append(emptyTxt);
      list.append(emptyLi);
      wrap.hidden = false;
      return;
    }
    wrap.hidden = true;
    if (totalChip) totalChip.hidden = true;
    return;
  }

  const renderer = window.ACGQuestionRenderer || window.QuestionRenderer;
  let scoreSum = 0;
  let hasAnyScore = false;

  for (const item of items) {
    const li = document.createElement('li');
    li.className = 'q-rubric-item';

    const main = document.createElement('div');
    main.className = 'q-rubric-main';

    const typeTag = document.createElement('span');
    const isAuto = item.type === 'auto_test';
    typeTag.className = `q-rubric-type ${isAuto ? 'is-auto' : 'is-ai'}`;
    typeTag.textContent = isAuto ? '自動測資' : 'AI 評斷';

    main.append(typeTag);

    if (isTeacher && item.visibleToStudent === false) {
      const hiddenTag = document.createElement('span');
      hiddenTag.className = 'q-rubric-type';
      hiddenTag.style.cssText = 'background:rgba(245,158,11,0.18);color:#fcd34d;border:1px solid rgba(245,158,11,0.45)';
      hiddenTag.textContent = '僅教師可見';
      main.append(hiddenTag);
    }

    const textEl = document.createElement('div');
    textEl.className = 'q-rubric-text';
    textEl.textContent = item.text;
    if (renderer) renderer.renderMath(textEl);

    main.append(textEl);
    li.append(main);

    if (item.score !== null && Number.isFinite(item.score)) {
      hasAnyScore = true;
      scoreSum += item.score;
      const scoreBadge = document.createElement('span');
      scoreBadge.className = 'q-rubric-score';
      scoreBadge.textContent = `${item.score} 分`;
      li.append(scoreBadge);
    }

    list.append(li);
  }

  if (totalChip) {
    // Prefer authoritative grades.total so hiding student-invisible rubrics never shrinks total score
    const effectiveTotal = hasExplicitTotal
      ? explicitTotal
      : (hasAnyScore ? scoreSum : null);
    if (effectiveTotal !== null) {
      totalChip.textContent = `總分 ${effectiveTotal} 分`;
      totalChip.hidden = false;
    } else {
      totalChip.hidden = true;
    }
  }

  wrap.hidden = false;
}

function renderIoSpec(grades) {
  const wrap = $('ioSpecWrap');
  const inCard = $('ioInputSpec');
  const outCard = $('ioOutputSpec');
  const inBody = $('ioInputSpecBody');
  const outBody = $('ioOutputSpecBody');
  if (!wrap || !inCard || !outCard || !inBody || !outBody) return;

  const renderer = window.ACGQuestionRenderer || window.QuestionRenderer;
  const inText = String(grades?.input ?? '').trim();
  const outText = String(grades?.output ?? '').trim();

  inBody.replaceChildren();
  outBody.replaceChildren();
  inCard.hidden = !inText;
  outCard.hidden = !outText;
  wrap.hidden = !inText && !outText;

  if (inText) {
    if (renderer) renderer.render(inBody, inText);
    else inBody.textContent = inText;
  }
  if (outText) {
    if (renderer) renderer.render(outBody, outText);
    else outBody.textContent = outText;
  }
}

// Fetch student's existing general practice submission (exam_attempt_id IS NULL) for this question
async function fetchOwnPracticeSubmission(questionUuid) {
  if (isTeacher || Portal.demo) return null;
  try {
    const res = await Portal.request('/submissions?question_uuid=' + encodeURIComponent(questionUuid));
    const list = Array.isArray(res?.data) ? res.data : [];
    return list.find((s) => s && s.question_uuid === questionUuid && s.submission_type !== 'exam') || list[0] || null;
  } catch {
    return null;
  }
}

// =========================================================
// Question Loading & Submission
// =========================================================
async function loadQuestionByUuid(uuid, { syncUrl = true, force = false } = {}) {
  const cleanUuid = String(uuid || '').trim();

  // Clicking the currently loaded question inside picker simply closes the picker without wiping unsaved edits
  if (!force && loaded && cleanUuid === loaded) {
    closeQuestionPicker();
    return true;
  }

  // Guard against losing unsaved code changes when switching to another question
  if (!force && !isTeacher && isDirty && loaded && cleanUuid !== loaded) {
    if (!confirm('您目前有尚未正式繳交的程式碼變更，切換題目將放棄這些修改，確定要繼續嗎？')) {
      return false;
    }
  }

  const seq = ++activeLoadSeq;
  loaded = null;
  loadedPublicTests = [];
  loadedSubmissionUuid = null;
  resetPracticeAiPanel();
  hasLoadedPreviousCode = false;
  isDirty = false;
  updateActionButtons();
  refreshDirtyState();

  $('title').textContent = '載入中...';
  $('questionMeta').textContent = '';
  $('description').replaceChildren();
  renderIoSpec(null);
  renderRubrics(null);
  if ($('runResultArea')) {
    $('runResultArea').hidden = true;
    $('runResultArea').replaceChildren();
  }

  try {
    if (!ACG.isUUID(cleanUuid)) {
      throw Error('題目 UUID 格式無效');
    }

    const [q, prevSubmission] = await Promise.all([
      Portal.question(cleanUuid),
      fetchOwnPracticeSubmission(cleanUuid),
    ]);
    // Ignore stale response if user switched questions again before this request resolved
    if (seq !== activeLoadSeq) return false;

    let g = q.grades;
    if (typeof g === 'string') g = JSON.parse(g);

    const renderer = window.ACGQuestionRenderer || window.QuestionRenderer;
    $('title').textContent = q.title;
    const metaParts = [
      g?.chapter ? `章節：${g.chapter}` : '',
      g?.difficulty ? `難度：${g.difficulty}` : '',
      g?.keywords ? `關鍵字：${g.keywords}` : '',
    ].filter(Boolean);
    $('questionMeta').textContent = metaParts.join(' · ');
    if (renderer) {
      renderer.render($('description'), q.description);
    } else {
      $('description').textContent = q.description;
    }

    renderIoSpec(g);
    renderRubrics(g);

    // Strictly preview & run only public non-hidden example tests
    const rawTests = Array.isArray(g?.tests) ? g.tests : [];
    loadedPublicTests = rawTests
      .filter((t) => t && !t.hidden)
      .map((t) => ({ input: String(t.input ?? ''), output: String(t.output ?? '') }));
    renderDefaultTestsPreview(loadedPublicTests);

    loaded = q.uuid || cleanUuid;
    $('qid').value = loaded;

    // Auto-load student's previous general practice submission into Monaco editor for continued editing
    if (!isTeacher && prevSubmission && prevSubmission.uuid) {
      loadedSubmissionUuid = prevSubmission.uuid;
      hasLoadedPreviousCode = true;
      if (prevSubmission.language && $('lang')) {
        const lowerLang = String(prevSubmission.language).toLowerCase();
        const matchOpt = Array.from($('lang').options).find(
          (opt) => opt.value.toLowerCase() === lowerLang
        );
        if (matchOpt) $('lang').value = matchOpt.value;
      }
      setEditorCode(typeof prevSubmission.code === 'string' ? prevSubmission.code : '', { markClean: true });
      Portal.status('已載入上次練習程式，可直接修改並點擊「更新正式繳交」');
    } else {
      loadedSubmissionUuid = null;
      hasLoadedPreviousCode = false;
      setEditorCode(DEFAULT_CPP_STARTER, { markClean: true });
      Portal.status('題目已載入');
    }

    updateActionButtons();
    refreshDirtyState();

    // keep browser URL synced so refreshing stays on the same question
    if (syncUrl) {
      const nextUrl = '/questions?uuid=' + encodeURIComponent(loaded);
      if (location.pathname + location.search !== nextUrl) {
        history.replaceState(null, '', nextUrl);
      }
    }
    closeQuestionPicker();
    return true;
  } catch (e) {
    if (seq !== activeLoadSeq) return false;
    $('title').textContent = '尚未載入有效題目';
    renderDefaultTestsPreview([]);
    renderIoSpec(null);
    renderRubrics(null);
    Portal.status(e.message);
    openQuestionPicker();
    return false;
  }
}

window.loadQuestionByUuid = loadQuestionByUuid;

$('openPickerBtn').onclick = openQuestionPicker;
$('closePickerBtn').onclick = closeQuestionPicker;
$('pickerBackdrop').onclick = closeQuestionPicker;
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('pickerDrawer').hidden && loaded) {
    closeQuestionPicker();
  }
});

$('lookup').onsubmit = (e) => {
  e.preventDefault();
  loadQuestionByUuid($('qid').value);
};

$('file').onchange = async () => {
  const f = $('file').files[0];
  if (!f) return;
  if (f.size > 1024 * 1024) {
    Portal.status('檔案不得超過 1 MB');
    $('file').value = '';
    return;
  }
  const text = await f.text();
  // Loading a local .cpp file populates the editor and marks unsaved until formally submitted
  setEditorCode(text, { markClean: false });
  Portal.status(`已載入檔案：${f.name}（尚未正式繳交）`);
  $('file').value = '';
};

$('submit').onsubmit = async (e) => {
  e.preventDefault();
  const codeText = getEditorCode();
  const confirmMsg = loadedSubmissionUuid
    ? '確認更新您的練習程式碼並正式繳交？'
    : '確認正式繳交程式碼？';
  if (isTeacher || !loaded || !codeText.trim() || !confirm(confirmMsg)) {
    return;
  }
  $('send').disabled = true;
  try {
    if (Portal.demo) {
      const payload = {
        question_uuid: loaded,
        language: $('lang').value,
        code: codeText,
      };
      ACG.write('acg_portal_submissions', [...ACG.read('acg_portal_submissions'), payload]);
      cleanBaselineCode = codeText;
      hasLoadedPreviousCode = false;
      refreshDirtyState();
      Portal.status('本機展示：已暫存，未送伺服器');
    } else if (loadedSubmissionUuid) {
      // Update existing general practice submission via PUT (avoids 409 duplicate conflict)
      const d = await Portal.request(
        '/submissions/' + encodeURIComponent(loadedSubmissionUuid),
        'PUT',
        {
          language: $('lang').value,
          code: codeText,
        }
      );
      loadedSubmissionUuid = d.uuid || loadedSubmissionUuid;
      cleanBaselineCode = codeText;
      hasLoadedPreviousCode = false;
      refreshDirtyState();
      window.markQuestionSubmitted?.(loaded);
      Portal.status('練習程式碼已更新繳交，UUID：' + loadedSubmissionUuid);
    } else {
      const payload = {
        question_uuid: loaded,
        language: $('lang').value,
        code: codeText,
      };
      const d = await Portal.request('/submissions', 'POST', payload);
      loadedSubmissionUuid = d.uuid;
      cleanBaselineCode = codeText;
      hasLoadedPreviousCode = false;
      refreshDirtyState();
      window.markQuestionSubmitted?.(loaded);
      Portal.status('提交成功，UUID：' + d.uuid);
    }
  } catch (err) {
    Portal.status(err.message);
  } finally {
    updateActionButtons();
  }
};

// Wait for cookie-backed session hydration (handles new-tab opens where sessionStorage starts empty)
acgSessionReady.then((sessionUser) => {
  if (!sessionUser) return;
  current = sessionUser;
  isTeacher = ['teacher', 'admin'].includes(current?.role);

  // Teachers can use the Monaco editor & sandbox dry-run preview; only hide formal student submission
  if (isTeacher) {
    if ($('send')) $('send').hidden = true;
    if ($('teacherPreviewNote')) $('teacherPreviewNote').hidden = false;
  }

  // prioritize showing the question directly when URL specifies ?uuid=...; keep picker collapsed by default
  const initialUuid = new URLSearchParams(location.search).get('uuid');
  if (initialUuid) {
    closeQuestionPicker();
    $('qid').value = initialUuid;
    loadQuestionByUuid(initialUuid, { syncUrl: false });
  } else {
    openQuestionPicker();
  }
});
