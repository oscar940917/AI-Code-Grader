// 宣告全域變數來儲存編輯器實例
let editor;
const exam = JSON.parse(sessionStorage.getItem("acg_live_exam") || "null")?.uuid === new URLSearchParams(location.search).get("exam") ? JSON.parse(sessionStorage.getItem("acg_live_exam")) : null;
let qi = 0;
const drafts = ACG.user() && exam ? ACG.read("acg_draft:" + JSON.stringify([ACG.user().uuid, exam.uuid]), {}) : {};
// 設定 Monaco Editor 的 CDN 路徑
require.config({ paths: { 'vs': 'https://cdnjs.cloudflare.com/ajax/libs/monaco-editor/0.43.0/min/vs' } });
// 載入編輯器核心並初始化
require(['vs/editor/editor.main'], function () {
    editor = monaco.editor.create(document.getElementById('editor-container'), {
        value: '#include <iostream>\nusing namespace std;\nint main() {\n    cout << "Hello World!";\n    return 0;\n}',
        language: 'cpp',
        theme: 'vs-dark',
        automaticLayout: true,
        fontSize: 16,
        minimap: { enabled: false } // 關閉右側的程式碼縮圖以節省空間
    });
    if (exam) {
        setupExamSidebar();
        loadQuestion();
        editor.onDidChangeModelContent(saveExamDraft);
        tickExam();
    }
});
// 處理按下執行的邏輯
async function runCode() {
    if (exam && typeof window.runExamSandbox === 'function') {
        return window.runExamSandbox();
    }
    const runBtn = document.getElementById('run-btn');
    const outputDiv = document.getElementById('output');
    // 確認 Monaco Editor 是否載入完成
    if (!editor) {
        outputDiv.style.color = '#ff5555';
        outputDiv.innerText = '❌ 編輯器尚未載入完成';
        return;
    }
    // 取得學生程式碼
    const code = editor.getValue();
    // 更新 UI 狀態
    runBtn.disabled = true;
    runBtn.innerText = 'AI 評分中...';
    outputDiv.style.color = '#ccc';
    outputDiv.innerText = '正在送出程式碼...\n';
    try {
        // ================================
        // 呼叫 FastAPI
        // ================================
        const response = await fetch('/api/grading/', {
            method: 'POST',
            credentials: 'include',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                problem: '請撰寫一個 C++ 程式，在螢幕上輸出 Hello World!。請使用 cout 輸出文字，並以 return 0; 結束程式。',
                student_code: code,
                language: 'cpp'
            })
        });
        // ================================
        // 取得 Backend 回傳
        // ================================
        const result = await response.json();
        // ================================
        // 檢查 HTTP 狀態
        // ================================
        if (!response.ok) {
            throw new Error(result.detail || '後端發生錯誤');
        }
        // ================================
        // 顯示評分結果
        // ================================
        outputDiv.style.color = '#00ff00';
        outputDiv.innerText =
            `✅ 評分完成\n\n` +
                `測資分數：${result.test_score} / 60\n` +
                `AI 評分：${result.ai_score} / 40\n` +
                `最終分數：${result.final_score} / 100\n\n` +
                `========== AI 建議 ==========\n\n` +
                result.ai_feedback.join('\n\n');
    }
    catch (error) {
        // ================================
        // 發生錯誤
        // ================================
        outputDiv.style.color = '#ff5555';
        outputDiv.innerText =
            `❌ 發生錯誤\n\n` +
                `${error.message}\n\n` +
                `請確認 FastAPI Backend 是否啟動。`;
    }
    finally {
        // 恢復按鈕
        runBtn.disabled = false;
        runBtn.innerText = '▶ 執行程式碼';
    }
}
