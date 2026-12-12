// /questions - Monaco Editor + File Upload + Default/Custom Sandbox Runner + Student Submission
let loaded = null;
let loadedPublicTests = [];
let monacoEditor = null;
let isRunningSandbox = false;
const MAX_CUSTOM_TESTS = 5;
const DEFAULT_CPP_STARTER = '#include <iostream>\nusing namespace std;\n\nint main() {\n    \n    return 0;\n}\n';

const $ = (id) => document.getElementById(id);
const isTeacher = ['teacher', 'admin'].includes(current?.role);

// =========================================================
// Monaco Editor initialization (aligned with /student/exam)
// =========================================================
function getEditorCode() {
  if (monacoEditor) return monacoEditor.getValue();
  return $('code')?.value || '';
}

function setEditorCode(text) {
  const value = String(text ?? '');
  if ($('code')) $('code').value = value;
  if (monacoEditor && monacoEditor.getValue() !== value) {
    monacoEditor.setValue(value);
  }
}

function enableFallbackTextarea() {
  const container = $('monacoEditorContainer');
  const ta = $('code');
  if (container) container.hidden = true;
  if (ta) {
    ta.hidden = false;
    if (!ta.value) ta.value = DEFAULT_CPP_STARTER;
  }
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
        });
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
    Portal.status('沙盒試跑完成');
  } catch (e) {
    Portal.status(e.message || '沙盒試跑失敗');
  } finally {
    isRunningSandbox = false;
    if (activeBtn && prevLabel) activeBtn.textContent = prevLabel;
    updateActionButtons();
  }
}

$('runDefaultBtn')?.addEventListener('click', () => runSandbox('default'));
$('runCustomBtn')?.addEventListener('click', () => runSandbox('custom'));
$('resetCodeBtn')?.addEventListener('click', () => {
  if (confirm('確定將編輯器內容重設為 C++ 基本範本？')) {
    setEditorCode(DEFAULT_CPP_STARTER);
  }
});

// =========================================================
// Question Loading & Submission
// =========================================================
async function loadQuestionByUuid(uuid, { syncUrl = true } = {}) {
  loaded = null;
  loadedPublicTests = [];
  updateActionButtons();
  $('title').textContent = '載入中...';
  $('questionMeta').textContent = '';
  $('description').replaceChildren();
  $('rubrics').textContent = '';
  $('rubricsWrap').hidden = true;
  if ($('runResultArea')) {
    $('runResultArea').hidden = true;
    $('runResultArea').replaceChildren();
  }

  try {
    const cleanUuid = String(uuid || '').trim();
    if (!ACG.isUUID(cleanUuid)) {
      throw Error('題目 UUID 格式無效');
    }

    const q = await Portal.question(cleanUuid);
    let g = q.grades;
    if (typeof g === 'string') g = JSON.parse(g);

    $('title').textContent = q.title;
    const metaParts = [
      g?.chapter ? `章節：${g.chapter}` : '',
      g?.difficulty ? `難度：${g.difficulty}` : '',
      g?.keywords ? `關鍵字：${g.keywords}` : '',
    ].filter(Boolean);
    $('questionMeta').textContent = metaParts.join(' · ');
    if (window.QuestionRenderer) {
      window.QuestionRenderer.render($('description'), q.description);
    } else {
      $('description').textContent = q.description;
    }

    const rules = Array.isArray(g?.rules) ? g.rules : [];
    if (rules.length) {
      $('rubrics').textContent = rules.join('\n');
      $('rubricsWrap').hidden = false;
    }

    // Strictly preview & run only public non-hidden example tests
    const rawTests = Array.isArray(g?.tests) ? g.tests : [];
    loadedPublicTests = rawTests
      .filter((t) => t && !t.hidden)
      .map((t) => ({ input: String(t.input ?? ''), output: String(t.output ?? '') }));
    renderDefaultTestsPreview(loadedPublicTests);

    loaded = q.uuid || cleanUuid;
    $('qid').value = loaded;
    updateActionButtons();
    Portal.status('題目已載入');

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
    $('title').textContent = '尚未載入有效題目';
    renderDefaultTestsPreview([]);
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
  setEditorCode(text);
  Portal.status(`已載入檔案：${f.name}`);
  $('file').value = '';
};

$('submit').onsubmit = async (e) => {
  e.preventDefault();
  const codeText = getEditorCode();
  if (isTeacher || !loaded || !codeText.trim() || !confirm('確認正式繳交程式碼？')) {
    return;
  }
  $('send').disabled = true;
  try {
    const payload = {
      question_uuid: loaded,
      language: $('lang').value,
      code: codeText,
    };
    if (Portal.demo) {
      ACG.write('acg_portal_submissions', [...ACG.read('acg_portal_submissions'), payload]);
      Portal.status('本機展示：已暫存，未送伺服器');
    } else {
      const d = await Portal.request('/submissions', 'POST', payload);
      window.markQuestionSubmitted?.(loaded);
      Portal.status('提交成功，UUID：' + d.uuid);
    }
  } catch (err) {
    Portal.status(err.message);
  } finally {
    updateActionButtons();
  }
};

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
