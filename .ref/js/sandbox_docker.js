import { exec } from 'child_process';
import fs from 'fs';
import path from 'path';

// 模擬執行 C++ 程式碼並進行測試
async function runCppSandbox(userCppCode, inputData) {
  const workDir = path.resolve('./sandbox_temp');
  
  // 1. 確保暫存資料夾存在
  if (!fs.existsSync(workDir)) {
    fs.mkdirSync(workDir);
  }

  const cppFilePath = path.join(workDir, 'solution.cpp');
  const inputFilePath = path.join(workDir, 'input.txt');

  // 2. 將使用者傳來的 C++ 程式碼與測試輸入寫入暫存檔
  fs.writeFileSync(cppFilePath, userCppCode);
  fs.writeFileSync(inputFilePath, inputData);

  // 3. 建構 Docker 指令
  // 說明：
  // - --rm : 執行完自動刪除容器
  // - --network none : 完全禁聯網（防禦跳板攻擊）
  // - --memory="256m" : 限制記憶體最多 256MB
  // - 挂載暫存資料夾到容器內的 /app
  // - 動作：1. 編譯 (g++) 2. 執行並餵入測資 (限時 3 秒)
  const dockerCommand = `docker run --rm --network none --memory="256m" -v "${workDir}:/app" gcc:latest bash -c "g++ /app/solution.cpp -o /app/solution && timeout 3 /app/solution < /app/input.txt"`;

  return new Promise((resolve, reject) => {
    // 執行安全沙箱
    exec(dockerCommand, { timeout: 5000 }, (error, stdout, stderr) => {
      // 清理主機上的暫存檔案
      try {
        fs.unlinkSync(cppFilePath);
        fs.unlinkSync(inputFilePath);
        const execFile = path.join(workDir, 'solution');
        if (fs.existsSync(execFile)) fs.unlinkSync(execFile);
      } catch (e) {}

      if (error) {
        // 如果是逾時、編譯錯誤或執行期錯誤 (Segmentation fault 等)
        return resolve({
          success: false,
          error: stderr || error.message
        });
      }

      // 執行成功，回傳標準輸出 (stdout)
      resolve({
        success: true,
        output: stdout.trim()
      });
    });
  });
}

// --- 測試範例 ---
const maliciousOrNormalCode = `
#include <iostream>
using namespace std;
int main() {
    int a, b;
    if (cin >> a >> b) {
        cout << a + b << endl;
    }
    return 0;
}
`;

// 測試輸入
const testInput = "10 20";

runCppSandbox(maliciousOrNormalCode, testInput).then(result => {
  console.log("沙箱執行結果：", result);
});