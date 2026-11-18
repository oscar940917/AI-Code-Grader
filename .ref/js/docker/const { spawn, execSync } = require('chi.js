const { spawn, execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

// 設定路徑（程式碼與測資嚴格分開）
const codeDir = path.resolve('./user_code'); // 放 solution.cpp 的目錄
const secretDir = path.resolve('./secret_inputs'); // 放密碼測資的目錄（不掛載）
const containerName = `oj_sandbox_${Date.now()}`; // 產生唯一的容器名稱

async function runMultipleTests() {
  try {
    // ==========================================
    // 1. 啟動背景安全容器 (只掛載程式碼唯讀)
    // ==========================================
    console.log('正在啟動安全沙箱...');
    execSync(`docker run -d --name ${containerName} \
      --network none \
      --memory="256m" \
      --read-only \
      --tmpfs /tmp:rw,noexec,nosuid,size=50m \
      -v "${codeDir}:/app:ro" \
      gcc:latest tail -f /dev/null`);

    // ==========================================
    // 2. 在容器內編譯程式碼 (只編譯一次，輸出到 /tmp)
    // ==========================================
    console.log('正在編譯程式碼...');
    try {
      execSync(`docker exec ${containerName} g++ /app/solution.cpp -o /tmp/solution`);
      console.log('編譯成功！開始進行多筆測資測試...\n');
    } catch (compileError) {
      console.error('編譯失敗：', compileError.stderr?.toString() || compileError.message);
      return;
    }

    // ==========================================
    // 3. 輪流執行多筆測資
    // ==========================================
    const testCases = ['input1.txt', 'input2.txt', 'input3.txt'];

    for (const testFile of testCases) {
      const inputPath = path.join(secretDir, testFile);
      
      console.log(`--- 正在測試: ${testFile} ---`);
      const result = await executeSingleTest(containerName, inputPath);
      
      console.log(`[退出碼]: ${result.code}`);
      console.log(`[C++ 輸出]:\n${result.stdout.trim()}`);
      if (result.stderr) {
        console.error(`[錯誤訊息]:\n${result.stderr.trim()}`);
      }
      console.log('-----------------------------\n');
    }

  } catch (err) {
    console.error('系統發生非預期錯誤:', err);
  } finally {
    // ==========================================
    // 4. 清理善後：強制刪除容器
    // ==========================================
    console.log('正在清理並關閉沙箱...');
    try {
      execSync(`docker rm -f ${containerName}`, { stdio: 'ignore' });
      console.log('沙箱關閉成功。');
    } catch (e) {
      // 忽略清理時的錯誤
    }
  }
}

// 核心函式：負責單次測資的管道傳送與超時控制
function executeSingleTest(cName, inputFilePath) {
  return new Promise((resolve) => {
    // 使用 docker exec -i 啟動容器內的執行檔
    // 注意：加上 timeout 3 防止受測程式無窮迴圈
    const runner = spawn('docker', [
      'exec', '-i', 
      '--user', '1000:1000', // 降權執行
      cName, 
      'timeout', '3', '/tmp/solution'
    ]);

    let stdout = '';
    let stderr = '';

    // 將外部的測資檔案，透過管道灌入 docker exec 的標準輸入
    const fsStream = fs.createReadStream(inputFilePath);
    fsStream.pipe(runner.stdin);

    runner.stdout.on('data', (data) => { stdout += data.toString(); });
    runner.stderr.on('data', (data) => { stderr += data.toString(); });

    runner.on('close', (code) => {
      // Linux timeout 工具超時引發退出時，狀態碼通常是 124
      if (code === 124) {
        resolve({ code: 124, stdout, stderr: 'Error: Time Limit Exceeded (TLE)\n' + stderr });
      } else {
        resolve({ code, stdout, stderr });
      }
    });
  });
}

// 執行主程式
runMultipleTests();
