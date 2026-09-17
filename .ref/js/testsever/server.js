const express = require('express');
const cors = require('cors');
const fs = require('fs');
const { exec } = require('child_process');
const crypto = require('crypto'); // 用來產生隨機檔名
const path = require('path');

const app = express();
const PORT = 3000;

// 啟用 CORS 與 JSON 解析
app.use(cors());
app.use(express.json());

app.post('/execute', (req, res) => {
    const { language, code } = req.body;

    if (language !== 'cpp') {
        return res.status(400).json({ stderr: '目前僅支援 C++ (cpp)' });
    }

    // 產生一組隨機的檔名，避免多人同時按下執行時檔案互相覆蓋
    const fileId = crypto.randomBytes(8).toString('hex');
    const cppFilePath = path.join(__dirname, `${fileId}.cpp`);
    
    // 根據作業系統決定執行檔的副檔名 (Windows 為 .exe，其餘無副檔名)
    const isWindows = process.platform === 'win32';
    const outFilePath = path.join(__dirname, isWindows ? `${fileId}.exe` : fileId);

    // 1. 將程式碼寫入 .cpp 檔案
    fs.writeFileSync(cppFilePath, code);

    // 2. 組合編譯指令
    const compileCommand = `g++ "${cppFilePath}" -o "${outFilePath}"`;

    // 執行編譯
    exec(compileCommand, (compileError, compileStdout, compileStderr) => {
        if (compileError) {
            // 編譯失敗，清理 .cpp 檔案並回傳錯誤
            fs.unlinkSync(cppFilePath);
            return res.json({ stdout: '', stderr: compileStderr || compileError.message });
        }

        // 3. 編譯成功，組合執行指令 (加入超時限制避免無窮迴圈)
        const executeCommand = isWindows ? `"${outFilePath}"` : `"./${outFilePath}"`;

        // 執行程式碼，設定 timeout 為 3000 毫秒 (3秒)
        exec(executeCommand, { timeout: 3000 }, (execError, execStdout, execStderr) => {
            
            // 4. 清理產生的檔案
            if (fs.existsSync(cppFilePath)) fs.unlinkSync(cppFilePath);
            if (fs.existsSync(outFilePath)) fs.unlinkSync(outFilePath);

            if (execError) {
                // 如果是因為 timeout 被強制中止
                if (execError.killed) {
                    return res.json({ stdout: execStdout, stderr: '❌ 執行超時 (超過 3 秒)，可能是發生了無窮迴圈。' });
                }
                return res.json({ stdout: execStdout, stderr: execStderr || execError.message });
            }

            // 成功執行，回傳結果
            res.json({ stdout: execStdout, stderr: execStderr });
        });
    });
});

app.listen(PORT, () => {
    console.log(`🚀 後端伺服器已啟動於 http://localhost:${PORT}`);
});