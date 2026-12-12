// Shared HTML WYSIWYG / No-Code Visual Question Designer (used by /teacher/questions/create & /teacher/questions/edit)
(function (root) {
  'use strict';

  const BLOCK_META = Object.freeze({
    text: { label: '文字／說明段落', icon: '¶', badgeCls: 'is-text' },
    image: { label: '圖片區塊', icon: '🖼', badgeCls: 'is-image' },
    latex: { label: 'LaTeX 數學公式', icon: '∑', badgeCls: 'is-latex' },
    io: { label: 'I/O 測資展示', icon: '⇄', badgeCls: 'is-io' },
    html: { label: 'Raw HTML 區塊', icon: '</>', badgeCls: 'is-html' },
  });

  const LATEX_SNIPPETS = [
    { label: '分數', code: '\\frac{a}{b}' },
    { label: '總和', code: '\\sum_{i=1}^{n} a_i' },
    { label: '平方根', code: '\\sqrt{x}' },
    { label: '≤', code: '\\le' },
    { label: '≥', code: '\\ge' },
    { label: '×', code: '\\times' },
    { label: '複雜度', code: 'O(n \\log n)' },
  ];

  function escHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatInlineMarkdown(line) {
    // Preserve already-written safe inline HTML tags if user explicitly entered them
    if (/<\/?(?:strong|b|em|i|code|a|span|sub|sup|mark|br)\b/i.test(line)) {
      return line;
    }
    // Split on inline code backticks so code content is strictly escaped without bold/math mangling
    const segments = String(line ?? '').split(/(`[^`]+`)/g);
    return segments.map((seg) => {
      if (seg.startsWith('`') && seg.endsWith('`') && seg.length >= 2) {
        return `<code>${escHtml(seg.slice(1, -1))}</code>`;
      }
      let out = escHtml(seg);
      out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
      return out;
    }).join('');
  }

  function serializeTextBodyToHtml(bodyText) {
    const raw = String(bodyText ?? '').replace(/\r\n?/g, '\n').trim();
    if (!raw) return '';
    // If body already uses explicit HTML block tags (<p>, <ul>, <ol>), keep as-is
    if (/^\s*<(?:p|ul|ol|div|blockquote)\b/i.test(raw)) {
      return raw;
    }
    const lines = raw.split('\n');
    const htmlParts = [];
    let listType = null; // 'ul' | 'ol'
    let listItems = [];
    let paraLines = [];

    const flushPara = () => {
      if (!paraLines.length) return;
      htmlParts.push(`<p>${paraLines.map(formatInlineMarkdown).join('<br />')}</p>`);
      paraLines = [];
    };
    const flushList = () => {
      if (!listItems.length || !listType) return;
      const itemsHtml = listItems.map((it) => `  <li>${formatInlineMarkdown(it)}</li>`).join('\n');
      htmlParts.push(`<${listType}>\n${itemsHtml}\n</${listType}>`);
      listItems = [];
      listType = null;
    };

    for (const line of lines) {
      const ulMatch = line.match(/^\s*[-*•]\s+(.*)$/);
      const olMatch = line.match(/^\s*\d+\.\s+(.*)$/);
      if (ulMatch) {
        flushPara();
        if (listType && listType !== 'ul') flushList();
        listType = 'ul';
        listItems.push(ulMatch[1]);
      } else if (olMatch) {
        flushPara();
        if (listType && listType !== 'ol') flushList();
        listType = 'ol';
        listItems.push(olMatch[1]);
      } else if (!line.trim()) {
        flushPara();
        flushList();
      } else {
        flushList();
        paraLines.push(line);
      }
    }
    flushPara();
    flushList();
    return htmlParts.join('\n');
  }

  function normalizeWidthValue(raw) {
    const val = String(raw ?? '').trim();
    if (!val) return '75%';
    if (/^\d+(?:\.\d+)?(?:%|px)$/.test(val)) return val;
    return '75%';
  }

  function serializeBlock(block) {
    if (!block || !block.type) return '';
    if (block.type === 'text') {
      const heading = String(block.heading ?? '').trim();
      const level = ['h2', 'h3', 'h4'].includes(block.headingLevel) ? block.headingLevel : 'h3';
      const bodyHtml = serializeTextBodyToHtml(block.body || '');
      if (!heading && !bodyHtml) return '';
      const inner = [
        heading ? `  <${level}>${escHtml(heading)}</${level}>` : '',
        bodyHtml ? bodyHtml.split('\n').map((l) => `  ${l}`).join('\n') : '',
      ].filter(Boolean).join('\n');
      return `<section class="acg-q-block acg-q-text" data-block-type="text">\n${inner}\n</section>`;
    }

    if (block.type === 'image') {
      const src = String(block.src ?? '').trim();
      if (!src) return '';
      const alt = String(block.alt ?? '').trim();
      const caption = String(block.caption ?? '').trim();
      const width = normalizeWidthValue(block.width);
      const captionTag = caption ? `\n  <figcaption>${escHtml(caption)}</figcaption>` : '';
      return (
        `<figure class="acg-q-block acg-q-image" data-block-type="image" data-width="${escHtml(width)}">\n`
        + `  <img src="${escHtml(src)}" alt="${escHtml(alt)}" style="width:${escHtml(width)};max-width:100%;" loading="lazy" />`
        + `${captionTag}\n</figure>`
      );
    }

    if (block.type === 'latex') {
      const mode = block.displayMode === 'inline' ? 'inline' : 'block';
      const rawFormula = String(block.formula ?? '').trim();
      if (mode === 'inline') {
        const prefix = String(block.prefix ?? '').trim();
        const suffix = String(block.suffix ?? '').trim();
        if (!rawFormula && !prefix && !suffix) return '';
        const cleanFormula = rawFormula.replace(/^\$+|\$+$/g, '').trim();
        const formulaPart = cleanFormula ? `$${cleanFormula}$` : '';
        const combined = [prefix ? escHtml(prefix) : '', formulaPart, suffix ? escHtml(suffix) : '']
          .filter(Boolean)
          .join(' ');
        return `<p class="acg-q-block acg-q-latex" data-block-type="latex" data-display-mode="inline">${combined}</p>`;
      }
      if (!rawFormula) return '';
      const cleanFormula = rawFormula.replace(/^\$\$|\$\$$/g, '').trim();
      return (
        `<div class="acg-q-block acg-q-latex" data-block-type="latex" data-display-mode="block">\n`
        + `  <div class="acg-q-latex-formula">$$${cleanFormula}$$</div>\n`
        + `</div>`
      );
    }

    if (block.type === 'io') {
      const cases = Array.isArray(block.cases) ? block.cases : [];
      const validCases = cases.filter((c) =>
        String(c?.title ?? '').trim() !== ''
        || String(c?.input ?? '').trim() !== ''
        || String(c?.output ?? '').trim() !== ''
      );
      if (!validCases.length) return '';
      const cardsHtml = validCases.map((c, idx) => {
        const title = String(c.title ?? '').trim() || `範例測資 ${idx + 1}`;
        const input = String(c.input ?? '');
        const output = String(c.output ?? '');
        return (
          `  <div class="acg-q-io-card">\n`
          + `    <div class="acg-q-io-title">${escHtml(title)}</div>\n`
          + `    <div class="acg-q-io-grid">\n`
          + `      <div class="acg-q-io-col">\n`
          + `        <div class="acg-q-io-label">範例輸入</div>\n`
          + `        <pre class="acg-q-io-pre">${escHtml(input)}</pre>\n`
          + `      </div>\n`
          + `      <div class="acg-q-io-col">\n`
          + `        <div class="acg-q-io-label">範例輸出</div>\n`
          + `        <pre class="acg-q-io-pre">${escHtml(output)}</pre>\n`
          + `      </div>\n`
          + `    </div>\n`
          + `  </div>`
        );
      }).join('\n');
      return `<section class="acg-q-block acg-q-io-group" data-block-type="io">\n${cardsHtml}\n</section>`;
    }

    if (block.type === 'html') {
      const rawHtml = String(block.html ?? '').trim();
      if (!rawHtml) return '';
      return `<div class="acg-q-block acg-q-raw-html" data-block-type="html">\n${rawHtml}\n</div>`;
    }

    return '';
  }

  function serializeBlocks(blocks) {
    if (!Array.isArray(blocks) || !blocks.length) return '';
    const rendered = blocks.map(serializeBlock).filter(Boolean);
    if (!rendered.length) return '';
    return `<div class="acg-q-doc" data-acg-doc="1">\n${rendered.join('\n')}\n</div>`;
  }

  function nodeChildrenToEditableText(el) {
    const pieces = [];
    for (const child of Array.from(el.childNodes)) {
      if (child.nodeType === 3) {
        pieces.push(child.nodeValue || '');
      } else if (child.nodeType === 1) {
        const tag = child.tagName.toLowerCase();
        if (tag === 'strong' || tag === 'b') {
          pieces.push(`**${child.textContent || ''}**`);
        } else if (tag === 'code') {
          pieces.push(`\`${child.textContent || ''}\``);
        } else if (tag === 'br') {
          pieces.push('\n');
        } else {
          pieces.push(child.outerHTML);
        }
      }
    }
    return pieces.join('');
  }

  function parseTextBlockElement(el) {
    let heading = '';
    let headingLevel = 'h3';
    const bodySegments = [];

    for (const child of Array.from(el.children)) {
      const tag = child.tagName.toLowerCase();
      if (!heading && (tag === 'h2' || tag === 'h3' || tag === 'h4')) {
        heading = (child.textContent || '').trim();
        headingLevel = tag;
      } else if (tag === 'p') {
        bodySegments.push(nodeChildrenToEditableText(child));
      } else if (tag === 'ul') {
        const items = Array.from(child.querySelectorAll(':scope > li')).map(
          (li) => `- ${nodeChildrenToEditableText(li).trim()}`
        );
        bodySegments.push(items.join('\n'));
      } else if (tag === 'ol') {
        const items = Array.from(child.querySelectorAll(':scope > li')).map(
          (li, idx) => `${idx + 1}. ${nodeChildrenToEditableText(li).trim()}`
        );
        bodySegments.push(items.join('\n'));
      } else {
        bodySegments.push(child.outerHTML);
      }
    }

    return {
      type: 'text',
      heading,
      headingLevel,
      body: bodySegments.join('\n\n').trim(),
    };
  }

  function parseSingleBlockElement(el) {
    const bType = el.getAttribute('data-block-type');
    if (bType === 'text') {
      return parseTextBlockElement(el);
    }
    if (bType === 'image') {
      const img = el.querySelector('img');
      const cap = el.querySelector('figcaption');
      const styleWidth = img?.style?.width || el.getAttribute('data-width') || '75%';
      return {
        type: 'image',
        src: img?.getAttribute('src') || '',
        alt: img?.getAttribute('alt') || '',
        caption: cap ? (cap.textContent || '').trim() : '',
        width: normalizeWidthValue(styleWidth),
      };
    }
    if (bType === 'latex') {
      const mode = el.getAttribute('data-display-mode') === 'inline' ? 'inline' : 'block';
      if (mode === 'inline') {
        const fullText = (el.textContent || '').trim();
        const match = fullText.match(/^(.*?)\$([^$]+)\$(.*)$/s);
        if (match) {
          return {
            type: 'latex',
            displayMode: 'inline',
            prefix: match[1].trim(),
            formula: match[2].trim(),
            suffix: match[3].trim(),
          };
        }
        return {
          type: 'latex',
          displayMode: 'inline',
          prefix: '',
          formula: fullText.replace(/^\$+|\$+$/g, '').trim(),
          suffix: '',
        };
      }
      const formulaNode = el.querySelector('.acg-q-latex-formula') || el;
      const formulaText = (formulaNode.textContent || '').trim().replace(/^\$\$|\$\$$/g, '').trim();
      return {
        type: 'latex',
        displayMode: 'block',
        prefix: '',
        formula: formulaText,
        suffix: '',
      };
    }
    if (bType === 'io') {
      const cards = Array.from(el.querySelectorAll('.acg-q-io-card'));
      const cases = cards.map((card, idx) => {
        const title = (card.querySelector('.acg-q-io-title')?.textContent || '').trim() || `範例測資 ${idx + 1}`;
        const pres = card.querySelectorAll('.acg-q-io-pre');
        return {
          title,
          input: pres[0]?.textContent ?? '',
          output: pres[1]?.textContent ?? '',
        };
      });
      return {
        type: 'io',
        cases: cases.length ? cases : [{ title: '範例測資 1', input: '', output: '' }],
      };
    }
    if (bType === 'html') {
      return {
        type: 'html',
        html: el.innerHTML.trim(),
      };
    }
    return {
      type: 'html',
      html: el.outerHTML.trim(),
    };
  }

  function parseHtmlToBlocks(rawContent) {
    const str = String(rawContent ?? '');
    if (!str.trim()) {
      return [{ type: 'text', heading: '', headingLevel: 'h3', body: '' }];
    }
    const looksLikeHtml = root.QuestionRenderer
      ? root.QuestionRenderer.looksLikeHtml(str)
      : /<\/?(?:div|section|p|figure|table|ul|ol|h[1-6])\b/i.test(str);

    if (!looksLikeHtml) {
      return [{ type: 'text', heading: '', headingLevel: 'h3', body: str }];
    }

    if (typeof DOMParser === 'undefined') {
      return [{ type: 'html', html: str }];
    }

    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(str, 'text/html');
      const acgDoc = doc.body.querySelector(':scope > [data-acg-doc="1"]');
      if (acgDoc) {
        const children = Array.from(acgDoc.children);
        if (children.length) {
          return children.map(parseSingleBlockElement);
        }
      }
      const directBlocks = Array.from(doc.body.querySelectorAll(':scope > [data-block-type]'));
      if (directBlocks.length && directBlocks.length === doc.body.children.length) {
        return directBlocks.map(parseSingleBlockElement);
      }
      return [{ type: 'html', html: str.trim() }];
    } catch {
      return [{ type: 'html', html: str.trim() }];
    }
  }

  function extractBodyFromHtmlFile(rawFileText) {
    const text = String(rawFileText ?? '');
    if (!text.trim()) return '';
    if (typeof DOMParser !== 'undefined' && /<\s*(?:!doctype|html|body)\b/i.test(text)) {
      try {
        const parsed = new DOMParser().parseFromString(text, 'text/html');
        parsed.body.querySelectorAll('script, style').forEach((n) => n.remove());
        return parsed.body.innerHTML.trim();
      } catch {}
    }
    return text.replace(/<\s*script\b[^>]*>[\s\S]*?<\s*\/\s*script\s*>/gi, '').trim();
  }

  function createDefaultBlock(type) {
    switch (type) {
      case 'text':
        return { type: 'text', heading: '', headingLevel: 'h3', body: '' };
      case 'image':
        return { type: 'image', src: '', alt: '', caption: '', width: '75%' };
      case 'latex':
        return { type: 'latex', displayMode: 'block', prefix: '', formula: '\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}', suffix: '' };
      case 'io':
        return { type: 'io', cases: [{ title: '範例測資 1', input: '', output: '' }] };
      case 'html':
      default:
        return { type: 'html', html: '<div style="padding:10px 12px;border-radius:8px;border:1px solid #475569;">\n  <strong>提示：</strong>可在此撰寫自訂 HTML 表格或說明框。\n</div>' };
    }
  }

  function insertAtCursor(textarea, before, after = '', placeholder = '') {
    const start = textarea.selectionStart ?? textarea.value.length;
    const end = textarea.selectionEnd ?? textarea.value.length;
    const selected = textarea.value.slice(start, end) || placeholder;
    const replacement = `${before}${selected}${after}`;
    textarea.value = textarea.value.slice(0, start) + replacement + textarea.value.slice(end);
    const cursorStart = start + before.length;
    const cursorEnd = cursorStart + selected.length;
    textarea.focus();
    textarea.setSelectionRange(cursorStart, cursorEnd);
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
  }

  async function uploadImageAsset(file) {
    const formData = new FormData();
    formData.append('file', file, file.name || 'image');
    const res = await fetch('/api/v1/questions/assets', {
      method: 'POST',
      credentials: 'include',
      body: formData,
    });
    let payload;
    try {
      payload = await res.json();
    } catch {
      throw new Error(`圖片上傳失敗（HTTP ${res.status}）`);
    }
    if (!res.ok || payload.success === false) {
      throw new Error(payload.message || payload.error || `圖片上傳失敗（HTTP ${res.status}）`);
    }
    return payload.data;
  }

  function create({ mountEl, textareaEl, getTests = () => [], onStatus = () => {} }) {
    if (!mountEl || !textareaEl) {
      throw new Error('QuestionDesigner requires mountEl and textareaEl');
    }

    // Hide underlying textarea (kept strictly in sync for form submission & compatibility)
    textareaEl.hidden = true;
    textareaEl.removeAttribute('required');

    let mode = 'visual'; // 'visual' | 'raw'
    let blocks = parseHtmlToBlocks(textareaEl.value || '');
    let rawHtml = textareaEl.value || serializeBlocks(blocks);

    // Build designer skeleton DOM
    const rootEl = document.createElement('div');
    rootEl.className = 'qd-shell';

    // Top bar: mode tabs + load .html + preview toggle
    const topBar = document.createElement('div');
    topBar.className = 'qd-topbar';

    const tabsWrap = document.createElement('div');
    tabsWrap.className = 'qd-mode-tabs';
    tabsWrap.setAttribute('role', 'tablist');

    const visualTabBtn = document.createElement('button');
    visualTabBtn.type = 'button';
    visualTabBtn.className = 'qd-mode-tab is-active';
    visualTabBtn.textContent = '視覺化積木設計（No-Code）';
    visualTabBtn.setAttribute('role', 'tab');

    const rawTabBtn = document.createElement('button');
    rawTabBtn.type = 'button';
    rawTabBtn.className = 'qd-mode-tab';
    rawTabBtn.textContent = 'Raw HTML 原始碼';
    rawTabBtn.setAttribute('role', 'tab');

    tabsWrap.append(visualTabBtn, rawTabBtn);

    const topTools = document.createElement('div');
    topTools.className = 'qd-top-tools';

    const htmlFileInput = document.createElement('input');
    htmlFileInput.type = 'file';
    htmlFileInput.accept = '.html,.htm,text/html';
    htmlFileInput.hidden = true;

    const loadHtmlBtn = document.createElement('button');
    loadHtmlBtn.type = 'button';
    loadHtmlBtn.className = 'qd-tool-btn';
    loadHtmlBtn.textContent = '📄 載入 .html 檔案';
    loadHtmlBtn.onclick = () => htmlFileInput.click();

    const quickImportIoBtn = document.createElement('button');
    quickImportIoBtn.type = 'button';
    quickImportIoBtn.className = 'qd-tool-btn';
    quickImportIoBtn.textContent = '⇄ 匯入下方公開測資卡片';
    quickImportIoBtn.title = '將下方測資列表中的非隱藏測資自動匯入為 I/O 展示區塊';

    topTools.append(htmlFileInput, loadHtmlBtn, quickImportIoBtn);
    topBar.append(tabsWrap, topTools);

    // Main split workspace: Editor (left) + Live Preview (right)
    const workspace = document.createElement('div');
    workspace.className = 'qd-workspace';

    const editorCol = document.createElement('div');
    editorCol.className = 'qd-editor-col';

    // Visual pane
    const visualPane = document.createElement('div');
    visualPane.className = 'qd-visual-pane';

    const addBar = document.createElement('div');
    addBar.className = 'qd-add-bar';
    const addBarLabel = document.createElement('span');
    addBarLabel.className = 'qd-add-bar-label';
    addBarLabel.textContent = '新增區塊：';
    addBar.append(addBarLabel);

    for (const typeKey of ['text', 'image', 'latex', 'io', 'html']) {
      const meta = BLOCK_META[typeKey];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'qd-add-btn';
      btn.textContent = `＋ ${meta.label}`;
      btn.onclick = () => {
        blocks.push(createDefaultBlock(typeKey));
        syncFromVisual();
        renderVisualBlocks();
      };
      addBar.append(btn);
    }

    const blocksListEl = document.createElement('div');
    blocksListEl.className = 'qd-blocks-list';
    visualPane.append(addBar, blocksListEl);

    // Raw HTML pane
    const rawPane = document.createElement('div');
    rawPane.className = 'qd-raw-pane';
    rawPane.hidden = true;

    const rawHint = document.createElement('div');
    rawHint.className = 'qd-raw-hint';
    rawHint.textContent = '可直接編輯 HTML 原始碼與 $...$ / $$...$$ 公式；切回「視覺化積木設計」時會自動還原區塊結構，預覽區與學生端皆會自動過濾危險標籤。';

    const rawTextarea = document.createElement('textarea');
    rawTextarea.className = 'qd-raw-textarea';
    rawTextarea.spellcheck = false;
    rawTextarea.placeholder = '輸入題目 HTML 或純文字內容...';

    rawPane.append(rawHint, rawTextarea);
    editorCol.append(visualPane, rawPane);

    // Live preview column
    const previewCol = document.createElement('div');
    previewCol.className = 'qd-preview-col';

    const previewHead = document.createElement('div');
    previewHead.className = 'qd-preview-head';
    const previewTitle = document.createElement('span');
    previewTitle.className = 'qd-preview-title';
    previewTitle.textContent = '即時渲染預覽（含 KaTeX 與安全消毒）';
    const previewBadge = document.createElement('span');
    previewBadge.className = 'qd-preview-badge';
    previewBadge.textContent = 'Live Preview';
    previewHead.append(previewTitle, previewBadge);

    const previewBody = document.createElement('div');
    previewBody.className = 'qd-preview-body';

    previewCol.append(previewHead, previewBody);
    workspace.append(editorCol, previewCol);

    const designerNote = document.createElement('div');
    designerNote.className = 'qd-status-note';
    designerNote.setAttribute('role', 'status');
    designerNote.setAttribute('aria-live', 'polite');

    rootEl.append(topBar, workspace, designerNote);
    mountEl.replaceChildren(rootEl);

    function setLocalNote(msg, isError = false) {
      designerNote.textContent = msg || '';
      designerNote.classList.toggle('is-error', Boolean(isError));
      if (msg) onStatus(msg, isError);
    }

    function updatePreview(htmlValue) {
      if (root.QuestionRenderer) {
        root.QuestionRenderer.render(previewBody, htmlValue, {
          emptyText: '尚未輸入題目內容，新增區塊或輸入文字即可即時預覽。',
        });
      } else {
        previewBody.textContent = htmlValue;
      }
    }

    function syncFromVisual() {
      rawHtml = serializeBlocks(blocks);
      textareaEl.value = rawHtml;
      rawTextarea.value = rawHtml;
      updatePreview(rawHtml);
    }

    function syncFromRaw() {
      rawHtml = rawTextarea.value;
      textareaEl.value = rawHtml;
      updatePreview(rawHtml);
    }

    function setMode(nextMode) {
      if (mode === nextMode) return;
      if (nextMode === 'raw') {
        rawHtml = serializeBlocks(blocks);
        rawTextarea.value = rawHtml;
        textareaEl.value = rawHtml;
      } else {
        blocks = parseHtmlToBlocks(rawTextarea.value);
        renderVisualBlocks();
        rawHtml = serializeBlocks(blocks);
        textareaEl.value = rawHtml;
      }
      mode = nextMode;
      visualPane.hidden = mode !== 'visual';
      rawPane.hidden = mode !== 'raw';
      visualTabBtn.classList.toggle('is-active', mode === 'visual');
      rawTabBtn.classList.toggle('is-active', mode === 'raw');
      updatePreview(textareaEl.value);
    }

    visualTabBtn.onclick = () => setMode('visual');
    rawTabBtn.onclick = () => setMode('raw');

    rawTextarea.addEventListener('input', () => {
      syncFromRaw();
    });

    function importPublicTestsIntoBlock(targetBlock) {
      const rawTests = Array.isArray(getTests()) ? getTests() : [];
      const publicTests = rawTests.filter(
        (t) => t && !t.hidden && (String(t.input ?? '').trim() !== '' || String(t.output ?? '').trim() !== '')
      );
      if (!publicTests.length) {
        setLocalNote('下方「測資列表」目前沒有可匯入的非隱藏範例測資（請先新增公開測資）。', true);
        return false;
      }
      targetBlock.cases = publicTests.map((t, idx) => ({
        title: `範例測資 ${idx + 1}`,
        input: String(t.input ?? ''),
        output: String(t.output ?? ''),
      }));
      setLocalNote(`已匯入 ${publicTests.length} 組公開範例測資至 I/O 展示區塊。`, false);
      return true;
    }

    function importPublicTestsToIo() {
      if (mode === 'raw') {
        blocks = parseHtmlToBlocks(rawTextarea.value);
      }
      let ioBlock = blocks.find((b) => b.type === 'io');
      if (!ioBlock) {
        ioBlock = { type: 'io', cases: [] };
        blocks.push(ioBlock);
      }
      const ok = importPublicTestsIntoBlock(ioBlock);
      if (!ok) {
        if (!ioBlock.cases.length) {
          blocks = blocks.filter((b) => b !== ioBlock);
        }
        return false;
      }
      if (mode !== 'visual') {
        mode = 'visual';
        visualPane.hidden = false;
        rawPane.hidden = true;
        visualTabBtn.classList.add('is-active');
        rawTabBtn.classList.remove('is-active');
      }
      syncFromVisual();
      renderVisualBlocks();
      return true;
    }

    quickImportIoBtn.onclick = importPublicTestsToIo;

    htmlFileInput.addEventListener('change', async () => {
      const file = htmlFileInput.files?.[0];
      if (!file) return;
      try {
        if (file.size > 2 * 1024 * 1024) {
          setLocalNote('HTML 檔案大小不可超過 2 MB', true);
          return;
        }
        const text = await file.text();
        const extracted = extractBodyFromHtmlFile(text);
        if (!extracted) {
          setLocalNote('載入的 HTML 檔案內容為空', true);
          return;
        }
        rawHtml = extracted;
        textareaEl.value = extracted;
        rawTextarea.value = extracted;
        blocks = parseHtmlToBlocks(extracted);

        // If imported HTML uses structured designer blocks, show visual editor; otherwise switch to Raw HTML for direct inspection
        const isStructured = /data-acg-doc="1"|data-block-type="/i.test(extracted);
        mode = isStructured ? 'visual' : 'raw';
        visualPane.hidden = mode !== 'visual';
        rawPane.hidden = mode !== 'raw';
        visualTabBtn.classList.toggle('is-active', mode === 'visual');
        rawTabBtn.classList.toggle('is-active', mode === 'raw');

        if (mode === 'visual') renderVisualBlocks();
        updatePreview(extracted);
        setLocalNote(`已成功載入「${file.name}」（可於視覺化與 Raw HTML 雙模式間自由切換編輯）。`, false);
      } catch (err) {
        setLocalNote(`載入 HTML 失敗：${err.message}`, true);
      } finally {
        htmlFileInput.value = '';
      }
    });

    function buildBlockCard(block, idx) {
      const meta = BLOCK_META[block.type] || BLOCK_META.html;
      const card = document.createElement('div');
      card.className = 'qd-block-card';

      // Card header
      const head = document.createElement('div');
      head.className = 'qd-block-head';

      const titleGroup = document.createElement('div');
      titleGroup.className = 'qd-block-title-group';
      const badge = document.createElement('span');
      badge.className = `qd-block-badge ${meta.badgeCls}`;
      badge.textContent = `${meta.icon} ${meta.label}`;
      const num = document.createElement('span');
      num.className = 'qd-block-index';
      num.textContent = `#${idx + 1}`;
      titleGroup.append(badge, num);

      const controls = document.createElement('div');
      controls.className = 'qd-block-controls';

      const upBtn = document.createElement('button');
      upBtn.type = 'button';
      upBtn.className = 'qd-mini-btn';
      upBtn.textContent = '↑';
      upBtn.title = '上移區塊';
      upBtn.disabled = idx === 0;
      upBtn.onclick = () => {
        if (idx <= 0) return;
        [blocks[idx - 1], blocks[idx]] = [blocks[idx], blocks[idx - 1]];
        syncFromVisual();
        renderVisualBlocks();
      };

      const downBtn = document.createElement('button');
      downBtn.type = 'button';
      downBtn.className = 'qd-mini-btn';
      downBtn.textContent = '↓';
      downBtn.title = '下移區塊';
      downBtn.disabled = idx === blocks.length - 1;
      downBtn.onclick = () => {
        if (idx >= blocks.length - 1) return;
        [blocks[idx], blocks[idx + 1]] = [blocks[idx + 1], blocks[idx]];
        syncFromVisual();
        renderVisualBlocks();
      };

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'qd-mini-btn is-danger';
      delBtn.textContent = '刪除';
      delBtn.onclick = () => {
        blocks.splice(idx, 1);
        syncFromVisual();
        renderVisualBlocks();
      };

      controls.append(upBtn, downBtn, delBtn);
      head.append(titleGroup, controls);
      card.append(head);

      // Card body by type
      const body = document.createElement('div');
      body.className = 'qd-block-body';

      if (block.type === 'text') {
        const headingRow = document.createElement('div');
        headingRow.className = 'qd-inline-row';

        const levelSel = document.createElement('select');
        levelSel.className = 'qd-compact-select';
        levelSel.add(new Option('H3 小標題', 'h3'));
        levelSel.add(new Option('H2 主標題', 'h2'));
        levelSel.add(new Option('H4 次標題', 'h4'));
        levelSel.value = block.headingLevel || 'h3';
        levelSel.onchange = () => {
          block.headingLevel = levelSel.value;
          syncFromVisual();
        };

        const headingInput = document.createElement('input');
        headingInput.type = 'text';
        headingInput.placeholder = '區塊標題（選填，例如：題目說明、輸入限制）';
        headingInput.value = block.heading || '';
        headingInput.oninput = () => {
          block.heading = headingInput.value;
          syncFromVisual();
        };

        headingRow.append(levelSel, headingInput);

        const fmtBar = document.createElement('div');
        fmtBar.className = 'qd-fmt-bar';

        const ta = document.createElement('textarea');
        ta.rows = 4;
        ta.placeholder = '輸入題目敘述… 支援 **粗體**、`行內程式碼`、- 清單項目，以及行內 $LaTeX$ 公式。';
        ta.value = block.body || '';
        ta.oninput = () => {
          block.body = ta.value;
          syncFromVisual();
        };

        const fmtActions = [
          { label: 'B 粗體', fn: () => insertAtCursor(ta, '**', '**', '重點文字') },
          { label: '</> 行內程式碼', fn: () => insertAtCursor(ta, '`', '`', 'int x') },
          { label: '• 無序清單', fn: () => insertAtCursor(ta, '\n- ', '', '條件項目') },
          { label: '1. 編號清單', fn: () => insertAtCursor(ta, '\n1. ', '', '步驟說明') },
          { label: '$ 行內公式', fn: () => insertAtCursor(ta, '$', '$', '1 \\le N \\le 10^5') },
        ];
        for (const act of fmtActions) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'qd-fmt-btn';
          btn.textContent = act.label;
          btn.onclick = act.fn;
          fmtBar.append(btn);
        }

        body.append(headingRow, fmtBar, ta);
      } else if (block.type === 'image') {
        const uploadRow = document.createElement('div');
        uploadRow.className = 'qd-img-upload-row';

        const fileInput = document.createElement('input');
        fileInput.type = 'file';
        fileInput.accept = 'image/png,image/jpeg,image/gif,image/webp';
        fileInput.hidden = true;

        const uploadBtn = document.createElement('button');
        uploadBtn.type = 'button';
        uploadBtn.className = 'qd-tool-btn';
        uploadBtn.textContent = '⬆ 上傳圖片（PNG / JPG / GIF / WebP）';

        const urlInput = document.createElement('input');
        urlInput.type = 'text';
        urlInput.placeholder = '或直接貼上圖片 URL（例如 /api/v1/questions/assets/... 或 https://...）';
        urlInput.value = block.src || '';

        const thumbWrap = document.createElement('div');
        thumbWrap.className = 'qd-img-thumb-wrap';
        const refreshThumb = () => {
          thumbWrap.replaceChildren();
          const url = String(block.src || '').trim();
          if (!url) return;
          if (root.QuestionRenderer && !root.QuestionRenderer.isSafeUrl(url)) {
            const warn = document.createElement('span');
            warn.className = 'qd-mini-warn';
            warn.textContent = '不支援的圖片 URL 協定（僅允許 / 相對路徑或 http/https）';
            thumbWrap.append(warn);
            return;
          }
          const img = document.createElement('img');
          img.src = url;
          img.alt = block.alt || '圖片預覽';
          img.className = 'qd-img-thumb';
          thumbWrap.append(img);
        };

        urlInput.oninput = () => {
          block.src = urlInput.value.trim();
          refreshThumb();
          syncFromVisual();
        };

        uploadBtn.onclick = () => fileInput.click();
        fileInput.onchange = async () => {
          const f = fileInput.files?.[0];
          if (!f) return;
          if (f.size > 5 * 1024 * 1024) {
            setLocalNote('圖片大小不可超過 5 MB', true);
            fileInput.value = '';
            return;
          }
          uploadBtn.disabled = true;
          const prevTxt = uploadBtn.textContent;
          uploadBtn.textContent = '上傳中...';
          try {
            const uploaded = await uploadImageAsset(f);
            block.src = uploaded.url;
            if (!block.alt) block.alt = f.name.replace(/\.[^.]+$/, '');
            urlInput.value = uploaded.url;
            refreshThumb();
            syncFromVisual();
            setLocalNote(`圖片已上傳：${uploaded.url}`, false);
          } catch (err) {
            setLocalNote(err.message || '圖片上傳失敗', true);
          } finally {
            uploadBtn.disabled = false;
            uploadBtn.textContent = prevTxt;
            fileInput.value = '';
          }
        };

        uploadRow.append(fileInput, uploadBtn, urlInput);

        const metaRow = document.createElement('div');
        metaRow.className = 'qd-img-meta-grid';

        const capInput = document.createElement('input');
        capInput.type = 'text';
        capInput.placeholder = '圖片說明（figcaption，選填）';
        capInput.value = block.caption || '';
        capInput.oninput = () => {
          block.caption = capInput.value;
          syncFromVisual();
        };

        const altInput = document.createElement('input');
        altInput.type = 'text';
        altInput.placeholder = '替代文字 alt（選填）';
        altInput.value = block.alt || '';
        altInput.oninput = () => {
          block.alt = altInput.value;
          syncFromVisual();
        };

        const widthSel = document.createElement('select');
        for (const opt of ['25%', '50%', '75%', '100%']) {
          widthSel.add(new Option(`寬度 ${opt}`, opt));
        }
        const curWidth = normalizeWidthValue(block.width);
        if (!['25%', '50%', '75%', '100%'].includes(curWidth)) {
          widthSel.add(new Option(`寬度 ${curWidth}`, curWidth));
        }
        widthSel.value = curWidth;
        widthSel.onchange = () => {
          block.width = widthSel.value;
          syncFromVisual();
        };

        metaRow.append(capInput, altInput, widthSel);
        refreshThumb();
        body.append(uploadRow, metaRow, thumbWrap);
      } else if (block.type === 'latex') {
        const modeRow = document.createElement('div');
        modeRow.className = 'qd-inline-row';

        const modeSel = document.createElement('select');
        modeSel.className = 'qd-compact-select';
        modeSel.add(new Option('獨立公式（$$...$$）', 'block'));
        modeSel.add(new Option('行內公式（$...$）', 'inline'));
        modeSel.value = block.displayMode === 'inline' ? 'inline' : 'block';

        const snipBar = document.createElement('div');
        snipBar.className = 'qd-fmt-bar';

        const inlineContextRow = document.createElement('div');
        inlineContextRow.className = 'qd-inline-ctx-grid';
        inlineContextRow.hidden = modeSel.value !== 'inline';

        const prefixInput = document.createElement('input');
        prefixInput.type = 'text';
        prefixInput.placeholder = '公式前文字（選填，例如：時間複雜度為）';
        prefixInput.value = block.prefix || '';

        const suffixInput = document.createElement('input');
        suffixInput.type = 'text';
        suffixInput.placeholder = '公式後文字（選填，例如：。）';
        suffixInput.value = block.suffix || '';

        inlineContextRow.append(prefixInput, suffixInput);

        const formulaTa = document.createElement('textarea');
        formulaTa.rows = 3;
        formulaTa.className = 'qd-mono-textarea';
        formulaTa.placeholder = '輸入 LaTeX 語法（不需重複寫 $ 符號），例如：\\sum_{i=1}^{n} a_i';
        formulaTa.value = block.formula || '';

        const miniPreview = document.createElement('div');
        miniPreview.className = 'qd-latex-mini-preview';

        const refreshLatexPreview = () => {
          const snippetHtml = serializeBlock(block);
          if (root.QuestionRenderer) {
            root.QuestionRenderer.render(miniPreview, snippetHtml, {
              emptyText: '輸入 LaTeX 公式以即時預覽渲染結果',
            });
          } else {
            miniPreview.textContent = block.formula || '';
          }
        };

        for (const snip of LATEX_SNIPPETS) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'qd-fmt-btn';
          btn.textContent = snip.label;
          btn.onclick = () => insertAtCursor(formulaTa, snip.code, '', '');
          snipBar.append(btn);
        }

        modeSel.onchange = () => {
          block.displayMode = modeSel.value;
          inlineContextRow.hidden = block.displayMode !== 'inline';
          refreshLatexPreview();
          syncFromVisual();
        };
        prefixInput.oninput = () => {
          block.prefix = prefixInput.value;
          refreshLatexPreview();
          syncFromVisual();
        };
        suffixInput.oninput = () => {
          block.suffix = suffixInput.value;
          refreshLatexPreview();
          syncFromVisual();
        };
        formulaTa.oninput = () => {
          block.formula = formulaTa.value;
          refreshLatexPreview();
          syncFromVisual();
        };

        modeRow.append(modeSel, snipBar);
        refreshLatexPreview();
        body.append(modeRow, inlineContextRow, formulaTa, miniPreview);
      } else if (block.type === 'io') {
        if (!Array.isArray(block.cases)) {
          block.cases = [{ title: '範例測資 1', input: '', output: '' }];
        }
        const ioToolbar = document.createElement('div');
        ioToolbar.className = 'qd-io-toolbar';

        const importBtn = document.createElement('button');
        importBtn.type = 'button';
        importBtn.className = 'qd-tool-btn';
        importBtn.textContent = '⬇ 從下方測資列表匯入非隱藏範例測資';
        importBtn.onclick = () => {
          if (importPublicTestsIntoBlock(block)) {
            syncFromVisual();
            renderVisualBlocks();
          }
        };

        const addCaseBtn = document.createElement('button');
        addCaseBtn.type = 'button';
        addCaseBtn.className = 'qd-tool-btn';
        addCaseBtn.textContent = '＋ 新增自訂 I/O 項';
        addCaseBtn.onclick = () => {
          block.cases.push({
            title: `範例測資 ${block.cases.length + 1}`,
            input: '',
            output: '',
          });
          syncFromVisual();
          renderVisualBlocks();
        };

        ioToolbar.append(importBtn, addCaseBtn);
        body.append(ioToolbar);

        const casesWrap = document.createElement('div');
        casesWrap.className = 'qd-io-cases-list';

        block.cases.forEach((c, cIdx) => {
          const itemBox = document.createElement('div');
          itemBox.className = 'qd-io-item-box';

          const itemHead = document.createElement('div');
          itemHead.className = 'qd-io-item-head';

          const titleIn = document.createElement('input');
          titleIn.type = 'text';
          titleIn.placeholder = `範例測資 ${cIdx + 1}`;
          titleIn.value = c.title ?? '';
          titleIn.oninput = () => {
            c.title = titleIn.value;
            syncFromVisual();
          };

          const delCaseBtn = document.createElement('button');
          delCaseBtn.type = 'button';
          delCaseBtn.className = 'qd-mini-btn is-danger';
          delCaseBtn.textContent = '移除';
          delCaseBtn.onclick = () => {
            block.cases.splice(cIdx, 1);
            syncFromVisual();
            renderVisualBlocks();
          };

          itemHead.append(titleIn, delCaseBtn);

          const ioGrid = document.createElement('div');
          ioGrid.className = 'qd-io-edit-grid';

          const inTa = document.createElement('textarea');
          inTa.rows = 3;
          inTa.className = 'qd-mono-textarea';
          inTa.placeholder = '範例輸入（stdin）';
          inTa.value = c.input ?? '';
          inTa.oninput = () => {
            c.input = inTa.value;
            syncFromVisual();
          };

          const outTa = document.createElement('textarea');
          outTa.rows = 3;
          outTa.className = 'qd-mono-textarea';
          outTa.placeholder = '範例輸出（stdout）';
          outTa.value = c.output ?? '';
          outTa.oninput = () => {
            c.output = outTa.value;
            syncFromVisual();
          };

          ioGrid.append(inTa, outTa);
          itemBox.append(itemHead, ioGrid);
          casesWrap.append(itemBox);
        });

        body.append(casesWrap);
      } else {
        // html block
        const htmlTa = document.createElement('textarea');
        htmlTa.rows = 5;
        htmlTa.className = 'qd-mono-textarea';
        htmlTa.spellcheck = false;
        htmlTa.placeholder = '輸入安全 HTML 片段（例如 <table>、<blockquote>、<details> 等）...';
        htmlTa.value = block.html || '';
        htmlTa.oninput = () => {
          block.html = htmlTa.value;
          syncFromVisual();
        };
        body.append(htmlTa);
      }

      card.append(body);
      return card;
    }

    function renderVisualBlocks() {
      blocksListEl.replaceChildren();
      if (!blocks.length) {
        const empty = document.createElement('div');
        empty.className = 'qd-empty-blocks';
        empty.textContent = '目前沒有任何內容區塊，點擊上方「新增區塊」按鈕即可開始組合題目內容。';
        blocksListEl.append(empty);
        return;
      }
      blocks.forEach((b, idx) => {
        blocksListEl.append(buildBlockCard(b, idx));
      });
    }

    function getValue() {
      if (mode === 'raw') {
        textareaEl.value = rawTextarea.value;
        return rawTextarea.value;
      }
      const serialized = serializeBlocks(blocks);
      textareaEl.value = serialized;
      return serialized;
    }

    function setValue(nextContent) {
      const val = String(nextContent ?? '');
      rawHtml = val;
      textareaEl.value = val;
      rawTextarea.value = val;
      blocks = parseHtmlToBlocks(val);
      if (mode === 'visual') {
        renderVisualBlocks();
      }
      updatePreview(val);
      setLocalNote('');
    }

    // Initial render
    renderVisualBlocks();
    rawTextarea.value = rawHtml;
    updatePreview(rawHtml);

    return {
      getValue,
      setValue,
      getMode: () => mode,
      setMode,
      importPublicTestsToIo,
    };
  }

  const api = {
    create,
    serializeBlocks,
    serializeBlock,
    parseHtmlToBlocks,
    extractBodyFromHtmlFile,
  };

  root.QuestionDesigner = api;
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
