const { exec } = require('child_process');
const fs = require('fs');
const path = require('path');

function evaluateCppCode(userCode, inputData) {
    const filePath = path.join(__dirname, 'temp_code.cpp');
    const exePath = path.join(__dirname, 'temp_code.out');

    // 1. 寫入程式碼
    fs.writeFileSync(filePath, userCode);

    return new Promise((resolve, reject) => {
        // 2. 編譯 C++ 程式碼
        exec(`g++ "${filePath}" -o "${exePath}"`, (compileError, stdout, stderr) => {
            if (compileError) {
                // 清理檔案
                cleanup([filePath, exePath]);
                return resolve({ success: false, error: 'Compilation Error: ' + stderr });
            }

            // 3. 執行程式碼並帶入測資 (設定 2 秒逾時避免無限迴圈)
            const child = exec(`"${exePath}"`, { timeout: 2000 }, (runError, runStdout, runStderr) => {
                cleanup([filePath, exePath]);

                if (runError) {
                    if (runError.killed) {
                        return resolve({ success: false, error: 'Time Limit Exceeded (TLE)' });
                    }
                    return resolve({ success: false, error: 'Runtime Error: ' + runStderr });
                }

                return resolve({ success: true, output: runStdout.trim() });
            });

            // 4. 寫入標準輸入 (Stdin) 測資
            child.stdin.write(inputData);
            child.stdin.end();
        });
    });
}

function cleanup(filePaths) {
    filePaths.forEach(file => {
        if (fs.existsSync(file)) fs.unlinkSync(file);
    });
}