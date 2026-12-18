// /questions - Wide modal question picker with search, chapter/difficulty/completion filters & 2-column cards
let allQuestions = [];
const submittedQuestionUuids = new Set();
const gradedQuestionMap = new Map(); // question_uuid -> { score, max_score }

let isStudentViewer = current?.role === 'student';

function syncCompletionFilterUi() {
    const wrap = $('completionFilterWrap');
    if (!isStudentViewer) {
        if (wrap) wrap.hidden = true;
        $('pickerFiltersBar')?.classList.add('no-status-filter');
    } else {
        if (wrap) wrap.hidden = false;
        $('pickerFiltersBar')?.classList.remove('no-status-filter');
    }
}
syncCompletionFilterUi();

function getCompletionState(questionUuid) {
    if (!isStudentViewer) return null;
    if (gradedQuestionMap.has(questionUuid)) {
        const info = gradedQuestionMap.get(questionUuid);
        return {
            key: 'done',
            cls: 'q-tag-status-done',
            label: `已批改 ${info.score}/${info.max_score}`,
        };
    }
    if (submittedQuestionUuids.has(questionUuid)) {
        return {
            key: 'submitted',
            cls: 'q-tag-status-submitted',
            label: '已繳交',
        };
    }
    return {
        key: 'todo',
        cls: 'q-tag-status-todo',
        label: '未作答',
    };
}

function getDifficultyBadge(difficulty) {
    const d = String(difficulty ?? '').trim();
    if (d === '簡單') return { cls: 'q-tag-diff-easy', label: d };
    if (d === '中等') return { cls: 'q-tag-diff-mid', label: d };
    if (d === '困難') return { cls: 'q-tag-diff-hard', label: d };
    return { cls: 'q-tag-diff-none', label: d || '未設定難度' };
}

function renderQuestionPicker() {
    const list = $('pickList');
    if (!list) return;
    list.replaceChildren();

    const chapterVal = $('chapter')?.value || '';
    const diffVal = $('difficulty')?.value || '';
    const statusVal = isStudentViewer ? ($('completionFilter')?.value || '') : '';
    const keywordVal = ($('keyword')?.value || '').trim().toLowerCase();
    const activeUuid = window.getLoadedQuestionUuid?.();

    const filtered = allQuestions.filter((q) => {
        if (chapterVal && q.grades?.chapter !== chapterVal) return false;
        if (diffVal && q.grades?.difficulty !== diffVal) return false;
        if (statusVal) {
            const st = getCompletionState(q.uuid);
            if (!st || st.key !== statusVal) return false;
        }
        if (!keywordVal) return true;
        const renderer = window.ACGQuestionRenderer || window.QuestionRenderer;
        const plainDesc = renderer
            ? renderer.toPlainText(q.description)
            : (q.description || '');
        return [q.title, plainDesc, q.grades?.chapter, q.grades?.keywords]
            .join(' ')
            .toLowerCase()
            .includes(keywordVal);
    });

    const countEl = $('pickerCount');
    if (countEl) {
        countEl.textContent = `顯示 ${filtered.length} / 共 ${allQuestions.length} 題`;
    }

    if (!filtered.length) {
        const empty = document.createElement('div');
        empty.className = 'q-pick-empty';
        empty.textContent = allQuestions.length
            ? '沒有符合目前篩選條件的題目。'
            : '目前題庫尚無題目。';
        list.append(empty);
        return;
    }

    for (const q of filtered) {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'q-pick-card' + (q.uuid === activeUuid ? ' is-active' : '');

        const head = document.createElement('div');
        head.className = 'q-pick-card-head';

        const titleEl = document.createElement('span');
        titleEl.className = 'q-pick-card-title';
        titleEl.textContent = q.title;
        head.append(titleEl);

        const completion = getCompletionState(q.uuid);
        if (completion) {
            const statusTag = document.createElement('span');
            statusTag.className = `q-tag ${completion.cls}`;
            statusTag.textContent = completion.label;
            head.append(statusTag);
        }

        const tags = document.createElement('div');
        tags.className = 'q-pick-tags';

        const chTag = document.createElement('span');
        chTag.className = 'q-tag q-tag-chapter';
        chTag.textContent = q.grades?.chapter || '未分類';

        const diffInfo = getDifficultyBadge(q.grades?.difficulty);
        const diffTag = document.createElement('span');
        diffTag.className = `q-tag ${diffInfo.cls}`;
        diffTag.textContent = diffInfo.label;

        tags.append(chTag, diffTag);
        card.append(head, tags);

        const kwText = String(q.grades?.keywords ?? '').trim();
        if (kwText) {
            const kwEl = document.createElement('div');
            kwEl.className = 'q-pick-keywords';
            kwEl.textContent = `關鍵字：${kwText}`;
            card.append(kwEl);
        }

        card.onclick = () => {
            window.loadQuestionByUuid(q.uuid, { syncUrl: true });
        };
        list.append(card);
    }
}

window.renderQuestionPicker = renderQuestionPicker;
window.markQuestionSubmitted = (uuid) => {
    if (uuid) {
        submittedQuestionUuids.add(uuid);
        renderQuestionPicker();
    }
};

(async () => {
    const sessionUser = await acgSessionReady;
    if (!sessionUser) return;
    current = sessionUser;
    isStudentViewer = current?.role === 'student';
    syncCompletionFilterUi();
    try {
        const requests = [Portal.request('/questions')];
        if (isStudentViewer && !Portal.demo) {
            requests.push(Portal.request('/submissions'), Portal.request('/grades'));
        }

        const [qSettled, subSettled, gradeSettled] = await Promise.allSettled(requests);
        if (qSettled.status !== 'fulfilled') {
            throw qSettled.reason;
        }

        allQuestions = (qSettled.value.data || []).map((q) => ({
            ...q,
            grades: typeof q.grades === 'string' ? JSON.parse(q.grades) : q.grades,
        }));

        if (subSettled?.status === 'fulfilled' && Array.isArray(subSettled.value?.data)) {
            for (const s of subSettled.value.data) {
                if (s?.question_uuid) submittedQuestionUuids.add(s.question_uuid);
            }
        }
        if (gradeSettled?.status === 'fulfilled' && Array.isArray(gradeSettled.value?.data)) {
            for (const g of gradeSettled.value.data) {
                if (g?.question_uuid) {
                    gradedQuestionMap.set(g.question_uuid, {
                        score: g.score,
                        max_score: g.max_score ?? 100,
                    });
                }
            }
        }

        for (const c of new Set(allQuestions.map((q) => q.grades?.chapter).filter(Boolean))) {
            $('chapter').add(new Option(c, c));
        }
        for (const k of ['chapter', 'difficulty', 'keyword', 'completionFilter']) {
            const el = $(k);
            if (!el) continue;
            el.oninput = renderQuestionPicker;
            el.onchange = renderQuestionPicker;
        }
        renderQuestionPicker();
    } catch (e) {
        Portal.status(e.message);
    }
})();
