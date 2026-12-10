let allQuestions = [];

function renderQuestionPicker() {
    const list = $('pickList');
    if (!list) return;
    list.replaceChildren();

    const chapterVal = $('chapter').value;
    const diffVal = $('difficulty').value;
    const keywordVal = $('keyword').value.trim().toLowerCase();
    const activeUuid = window.getLoadedQuestionUuid?.();

    const filtered = allQuestions.filter((q) =>
        (!chapterVal || q.grades?.chapter === chapterVal)
        && (!diffVal || q.grades?.difficulty === diffVal)
        && [q.title, q.description, q.grades?.keywords]
            .join(' ')
            .toLowerCase()
            .includes(keywordVal)
    );

    if (!filtered.length) {
        const empty = document.createElement('p');
        empty.textContent = '沒有符合條件的題目';
        list.append(empty);
        return;
    }

    for (const q of filtered) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'q-pick-item' + (q.uuid === activeUuid ? ' is-active' : '');

        const titleEl = document.createElement('strong');
        titleEl.textContent = q.title;
        const metaEl = document.createElement('small');
        metaEl.textContent = [
            q.grades?.chapter || '未分類',
            q.grades?.difficulty || '未設定',
        ].join(' · ');

        btn.append(titleEl, metaEl);
        btn.onclick = () => {
            window.loadQuestionByUuid(q.uuid, { syncUrl: true });
        };
        list.append(btn);
    }
}

window.renderQuestionPicker = renderQuestionPicker;

Portal.request('/questions')
    .then((r) => {
        allQuestions = (r.data || []).map((q) => ({
            ...q,
            grades: typeof q.grades === 'string' ? JSON.parse(q.grades) : q.grades,
        }));
        for (const c of new Set(allQuestions.map((q) => q.grades?.chapter).filter(Boolean))) {
            $('chapter').add(new Option(c, c));
        }
        for (const k of ['chapter', 'difficulty', 'keyword']) {
            $(k).oninput = renderQuestionPicker;
        }
        renderQuestionPicker();
    })
    .catch((e) => {
        Portal.status(e.message);
    });
