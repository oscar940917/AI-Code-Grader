import { exec, execSync } from 'child_process';
import fs from 'fs';
import path from 'path';

async function evaluateCode(userCppCode, testCases) {
  const workDir = path.resolve('./sandbox_eval');
  if (!fs.existsSync(workDir)) fs.mkdirSync(workDir, { recursive: true });

  const cppPath = path.join(workDir, 'solution.cpp');
  fs.writeFileSync(cppPath, userCppCode);

  // 步驟 1：在 Docker 內「只做編譯」
  const compileCmd = `docker run --rm --network none --memory="256m" \
    -v "${cppPath}:/app/solution.cpp:ro" \
    -v "${workDir}:/app" \
    gcc:latest \
    g++ /app/solution.cpp -o /app/solution`;

  try {
    // 執行編譯
    execSync(compileCmd);
  } catch (compileError) {
    return {
      status: "COMPILATION_ERROR",
      message: compileError.stderr ? compileError.stderr.toString() : "Compile failed"
    };
  }

  // 步驟 2：針對每一組測資，分別啟動已經編譯好的執行檔
  const results = [];

  for (let i = 0; i < testCases.length; i++) {
    const tc = testCases[i];
    
    // 這裡我們用一個共用或獨立的容器去跑已編譯好的 /app/solution
    // 為了安全與簡單，也可以直接在同一個容器生命週期內跑，或者每次用 run 帶入 stdin
    const runResult = await runSingleTestCase(workDir, tc.input);
    
    // 比對輸出與預期答案
    const userOutput = runResult.stdout.trim();
    const expected = tc.expected.trim();
    const passed = (userOutput === expected);

    results.push({
      testCaseId: i + 1,
      passed,
      userOutput,
      expected,
      error: runResult.error
    });
  }

  return { status: "SUCCESS", results };
}

// 輔助函式：單一測資的執行與 stdin 餵入
function runSingleTestCase(workDir, inputData) {
  return new Promise((resolve) => {
    const dockerCmd = `docker run --rm --network none --memory="256m" \
      -v "${workDir}:/app" \
      gcc:latest \
      /app/solution`;

    const child = exec(dockerCmd, { timeout: 3000 }, (error, stdout, stderr) => {
      resolve({
        stdout: stdout || "",
        error: error ? (stderr || error.message) : null
      });
    });

    // 透過 stdin 把測資餵給該次執行
    child.stdin.write(inputData);
    child.stdin.end();
  });
}