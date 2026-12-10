(() => {
    if (ACG.user()?.role !== 'teacher') return;
    const rows = document.getElementById('materialRows');
    const status = document.getElementById('materialStatus');
    if (!rows) return;

    const node = (tag, text, cls) => {
        const e = document.createElement(tag);
        e.textContent = text ?? '';
        e.className = cls || '';
        return e;
    };
    const patch = (m, changes) => Portal.request('/materials/' + encodeURIComponent(m.uuid), 'PATCH', {
        title: m.title,
        chapter: m.chapter || '',
        description: m.description || '',
        sort_order: m.sort_order || 0,
        question_uuid: m.question_uuid || null,
        published: !!m.published,
        ...changes
    });

    function action(text, fn, cls) {
        const b = node('button', text, cls || 'text-indigo-300 hover:text-white');
        b.type = 'button';
        b.onclick = async () => {
            b.disabled = true;
            try {
                await fn();
            } catch (e) {
                status.textContent = e.message;
            } finally {
                b.disabled = false;
            }
        };
        return b;
    }

    async function load() {
        status.textContent = '載入教材中…';
        rows.replaceChildren();
        try {
            const d = await Portal.request('/materials');
            if (!Array.isArray(d.data)) throw Error('教材 API 回傳格式錯誤');
            status.textContent = d.data.length ? '共 ' + d.data.length + ' 份教材' : '目前尚未上傳教材';

            for (const m of d.data) {
                const tr = node('tr', '');
                const cols = [
                    [m.chapter || '未分類', 'text-indigo-400'],
                    [m.title, ''],
                    [(m.filename || '').split('.').pop().toUpperCase(), 'text-slate-300'],
                    [m.created_at ? new Date(m.created_at).toLocaleDateString('zh-TW') : '—', 'text-slate-400'],
                    [m.published ? '已公布' : '未公布', m.published ? 'text-green-400' : 'text-amber-400']
                ];
                for (const [v, c] of cols) {
                    tr.append(node('td', v, 'py-3 ' + c));
                }

                const td = node('td', '', 'py-3 text-right space-x-2');
                const a = node('a', '下載', 'text-indigo-300');
                a.href = '/api/v1/materials/' + encodeURIComponent(m.uuid) + '/file';

                td.append(
                    a,
                    action('編輯', async () => {
                        const title = prompt('教材標題', m.title);
                        if (title === null) return;
                        const chapter = prompt('週次（例如 Week 01）', m.chapter || '');
                        if (chapter === null) return;
                        const description = prompt('教材說明', m.description || '');
                        if (description === null) return;
                        const order = prompt('顯示順序', m.sort_order || 0);
                        if (order === null) return;
                        const q = prompt('關聯題目 UUID（可留空）', m.question_uuid || '');
                        if (q === null) return;
                        await patch(m, {
                            title,
                            chapter,
                            description,
                            sort_order: order,
                            question_uuid: q.trim() || null
                        });
                        await load();
                    }),
                    action(m.published ? '取消公布' : '公布', async () => {
                        await patch(m, { published: !m.published });
                        await load();
                    }),
                    action('刪除', async () => {
                        if (confirm('確定刪除 ' + m.title + '？')) {
                            await Portal.request('/materials/' + encodeURIComponent(m.uuid), 'DELETE');
                            await load();
                        }
                    }, 'text-red-400')
                );

                if (/\.(pdf|txt|cpp)$/i.test(m.filename)) {
                    const p = node('a', '預覽', 'text-indigo-300');
                    p.href = a.href + '?preview=1';
                    p.target = '_blank';
                    p.rel = 'noopener';
                    td.prepend(p);
                }
                tr.append(td);
                rows.append(tr);
            }
        } catch (e) {
            status.textContent = '教材載入失敗：' + e.message;
        }
    }

    load();
})();
