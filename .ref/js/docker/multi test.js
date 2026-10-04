import { exec } from 'child_process';
import fs from 'fs';
import path from 'path';

async function runMultipleTestCases(userCppCode, testCases) {
  /*
    testCases 結構範例：
    [
      { id: 1, input: "2 7 11 15\n9", expected: "[0, 1]" },
      { id: 2, input: "3 2 4\n6", expected: "[1, 2]" }
    ]
  */

  const workDir = path.resolve('./sandbox_batch');
  if (!fs.existsSync(workDir)) fs.mkdirSync(workDir, { recursive: true });

  const cppPath = path.join(workDir, 'solution.cpp');
  fs.writeFileSync(cppPath, userCppCode);

  // 1. 在容器內完成「編譯」與「寫入多組測資並逐一測試」的 Shell 腳本
  // 我們寫一個小 script 讓容器依序執行所有測資，並把結果記錄下來
  let testScriptContent = `
    #!/bin/bash
    g++ /app/solution.cpp -o /app/solution 2> /app/compile_err.txt
    if [ $? -ne 0 ]; then
      echo "COMPILE_ERROR"
      cat /app/compile_err.txt
      exit 0
    fi
  `;

  // 為每組測資加上執行與比對邏輯
  testCases.forEach((tc, index) => {
    fs.writeFileSync(path.join(workDir, `input_${index}.txt`), tc.input);
    
    testScriptContent += `
      echo "--- TEST ${tc.id} ---"
      timeout 2 /app/solution < /app/input_${index}.txt > /app/output_${index}.txt 2>&1
      if [ $? -ne 0 ]; then
        echo "TLE_OR_RUNTIME_ERROR"
      else
        cat /app/output_${index}.txt
      fi
    `;
  });

  const scriptPath = path.join(workDir, 'run.sh');
  fs.writeFileSync(scriptPath, testScriptContent);

  // 2. 呼叫 Docker 沙箱執行整套流程
  const dockerCmd = `docker run --rm --network none --memory="256m" -v "${workDir}:/app" gcc:latest bash /app/run.sh`;

  return new Promise((resolve) => {
    exec(dockerCmd, { timeout: 10000 }, (error, stdout, stderr) => {
      // 3. 清理主機暫存檔案（略過不表，實務上建議加上清理）
      
      if (error) {
        return resolve({ success: false, error: stderr || error.message });
      }

      resolve({
        success: true,
        rawLogs: stdout.trim()
      });
    });
  });
}