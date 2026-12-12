let loaded = null;
const $ = id => document.getElementById(id);

// toggle the on-demand question selector drawer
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

async function loadQuestionByUuid(uuid, { syncUrl = true } = {}) {
    loaded = null;
    $('send').disabled = true;
    $('title').textContent = '載入中...';
    $('questionMeta').textContent = '';
    $('description').textContent = '';
    $('rubrics').textContent = '';
    $('rubricsWrap').hidden = true;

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
        $('description').textContent = q.description;

        const rules = Array.isArray(g?.rules) ? g.rules : [];
        if (rules.length) {
            $('rubrics').textContent = rules.join('\n');
            $('rubricsWrap').hidden = false;
        }

        loaded = q.uuid || cleanUuid;
        $('qid').value = loaded;
        $('send').disabled = ['teacher', 'admin'].includes(current?.role);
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
    if (f.size > 1024 * 1024) return Portal.status('檔案不得超過 1 MB');
    $('code').value = await f.text();
};

$('submit').onsubmit = async (e) => {
    e.preventDefault();
    if (['teacher', 'admin'].includes(current?.role) || !loaded || !$('code').value.trim() || !confirm('確認提交？')) {
        return;
    }
    $('send').disabled = true;
    try {
        const payload = {
            question_uuid: loaded,
            language: $('lang').value,
            code: $('code').value
        };
        if (Portal.demo) {
            ACG.write('acg_portal_submissions', [...ACG.read('acg_portal_submissions'), payload]);
            Portal.status('本機展示：已暫存，未送伺服器');
        } else {
            const d = await Portal.request('/submissions', 'POST', payload);
            window.markQuestionSubmitted?.(loaded);
            Portal.status('提交成功，UUID：' + d.uuid);
        }
    } catch (e) {
        Portal.status(e.message);
    } finally {
        $('send').disabled = !loaded || ['teacher', 'admin'].includes(current?.role);
    }
};

if (['teacher', 'admin'].includes(current?.role)) $('submit').hidden = true;

// prioritize showing the question directly when URL specifies ?uuid=...; keep picker collapsed by default
const initialUuid = new URLSearchParams(location.search).get('uuid');
if (initialUuid) {
    closeQuestionPicker();
    $('qid').value = initialUuid;
    loadQuestionByUuid(initialUuid, { syncUrl: false });
} else {
    openQuestionPicker();
}
