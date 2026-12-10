(() => {
    const teacher = document.body.dataset.navRole === 'teacher';
    const $ = id => document.getElementById(id);
    let items = [];

    const node = (tag, text) => {
        const e = document.createElement(tag);
        e.textContent = text;
        return e;
    };
    const button = (text, fn) => {
        const e = node('button', text);
        e.onclick = async () => {
            try {
                await fn();
            } catch (err) {
                $('status').textContent = err.message;
            }
        };
        return e;
    };

    async function load() {
        items = (await Portal.request('/materials')).data;
        draw();
    }

    function draw() {
        const q = $('search').value.toLowerCase();
        $('list').replaceChildren();
        for (const m of items.filter(x => (x.title + ' ' + x.chapter + ' ' + x.description).toLowerCase().includes(q))) {
            const card = node('section', '');
            card.append(
                node('h2', m.title),
                node('p', `${m.chapter || '未分類'} · ${Math.ceil(m.size_bytes / 1024)} KB${teacher ? ' · ' + (m.published ? '已公布' : '未公布') : ''}`),
                node('p', m.description)
            );
            const url = '/api/v1/materials/' + encodeURIComponent(m.uuid) + '/file';
            const a = node('a', '下載');
            a.href = url;
            card.append(a);

            if (/\.(pdf|txt|cpp)$/i.test(m.filename)) {
                card.append(button('線上閱讀', () => {
                    const f = $('viewer');
                    f.src = url + '?preview=1';
                    f.hidden = false;
                    $('closeViewer').hidden = false;
                    f.scrollIntoView({ behavior: 'smooth' });
                }));
            }
            if (m.question_uuid) {
                const link = node('a', '相關練習');
                link.href = '/questions?uuid=' + encodeURIComponent(m.question_uuid);
                card.append(link);
            }
            if (teacher) {
                card.append(
                    button('修改資訊', () => edit(m)),
                    button(m.published ? '取消公布' : '公布', async () => {
                        await Portal.request('/materials/' + encodeURIComponent(m.uuid), 'PATCH', {
                            ...m,
                            published: !m.published
                        });
                        await load();
                    }),
                    button('刪除', async () => {
                        if (confirm('確定刪除教材？')) {
                            await Portal.request('/materials/' + encodeURIComponent(m.uuid), 'DELETE');
                            await load();
                        }
                    })
                );
            }
            $('list').append(card);
        }
        if (!$('list').children.length) {
            $('list').append(node('p', q ? '沒有符合搜尋條件的教材' : '目前尚無已公布的教材'));
        }
    }

    function edit(m) {
        const d = $('edit');
        for (const k of ['title', 'chapter', 'description', 'sort_order', 'question_uuid']) {
            d.elements[k].value = m[k] ?? '';
        }
        d.elements.published.checked = !!m.published;
        d.onsubmit = async (e) => {
            e.preventDefault();
            try {
                const b = Object.fromEntries(new FormData(d));
                b.published = d.elements.published.checked;
                b.question_uuid = b.question_uuid ? b.question_uuid.trim() : null;
                await Portal.request('/materials/' + encodeURIComponent(m.uuid), 'PATCH', b);
                $('dialog').close();
                await load();
            } catch (err) {
                $('status').textContent = err.message;
                $('dialog').close();
            }
        };
        $('dialog').showModal();
    }

    async function upload(files) {
        for (const f of files) {
            if (f.size > 20 * 1024 * 1024) {
                $('status').textContent = f.name + ' 超過 20 MB';
                continue;
            }
            try {
                const r = await fetch('/api/v1/materials?filename=' + encodeURIComponent(f.name), {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/octet-stream' },
                    body: f,
                    credentials: 'include'
                });
                if (!r.ok) throw Error('上傳失敗 HTTP ' + r.status);
                $('status').textContent = f.name + ' 已上傳（未公布）';
            } catch (e) {
                $('status').textContent = e.message;
            }
        }
        await load();
    }

    $('search').oninput = draw;
    $('closeViewer').onclick = () => {
        $('viewer').src = 'about:blank';
        $('viewer').hidden = true;
        $('closeViewer').hidden = true;
    };
    if (teacher && $('files')) {
        $('files').onchange = () => upload($('files').files).catch(e => $('status').textContent = e.message);
        const drop = $('drop');
        drop.ondragover = e => e.preventDefault();
        drop.ondrop = e => {
            e.preventDefault();
            upload(e.dataTransfer.files).catch(e => $('status').textContent = e.message);
        };
    }
    load().catch(e => $('status').textContent = e.message);
})();
