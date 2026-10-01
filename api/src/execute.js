const root = import.meta.dirname;
import fs from 'fs';
import path from 'path';
import { exec, execSync } from 'child_process';

/**
 *  docker compile and test
 * @param {string} topicPath the path of topic
 * @param {string} inputCode raw code
 * @returns {obj} { status, results[], message }
 */
export default async function execute(
  topicPath,  // .json    // topicPath: case[]{input,output}
  inputCode   // cpp in raw
) {
  const SB_DIR = path.resolve(import.meta.dirname, '../sandbox');

  if (!fs.existsSync(SB_DIR)) fs.mkdirSync(SB_DIR);

  // prepare file in SB folder
  const codePath = path.join(SB_DIR, 'solution.cpp');
  fs.writeFileSync(codePath, inputCode);

  // read file
  const topic = JSON.parse(fs.readFileSync(topicPath));
  const topic_cases = topic?.cases ?? [];

  // Docker
  const docker_CMD_compile =  // compile to /app/solution
  `docker run --rm --network none --memory="256m" \
  -v "${codePath}:/app/solution.cpp:ro" \
  -v "${SB_DIR}:/app" \
  gcc:latest \
  g++ /app/solution.cpp -o /app/solution`;

  // compile
  // at /app/solution
  try {
    execSync(docker_CMD_compile);
  } catch(cpl_err) {  // error
    return {
      status: "COMPILATION_ERROR",
      message: cpl_err.stderr ? cpl_err.stderr.toString() : "Compile failed",
      topic
    };
  }

  // test
  const results = [];
  for (let i = 0; i < topic_cases?.length || 0; ++i) {
    // cases[].input;
    const run_res = await runCase(SB_DIR, topic_cases[i]?.input || "");
    results.push({
      id: i,
      passed: (run_res.stdout == topic_cases[i].output),
      userOutput: run_res.stdout,
      standardOutput: topic_cases[i].output,
      error: run_res.error
    });
  }
  return {
    status: "SUCCESS",
    results,
    topic
  };
};

function runCase(SB_DIR, input) {
  return new Promise((resolve, reject) => {
    const docker_CMD_run =  // run /app/solution
    `docker run --rm --network none --memory="256m" \
    -v "${SB_DIR}:/app" \
    gcc:latest \
    /app/solution`;

    const child = exec(docker_CMD_run, {timeout: 3000},
      (error, stdout, stderr) => {
        resolve({
          stdout: stdout || "",
          error: error ? (stderr || error.message) : null
        });
      });
    child.stdin.write(input);
    child.stdin.end();
  });
};



// abandon
  /*
  const docker_CMD =
  `docker run --rm \
  --network none \
  --memory="256m" \
  --read-only \
  -v "${SB_DIR}:/app:ro" \
  --user 1000:1000 \
  --cap-drop=ALL \
  gcc:latest \
  bash -c "g++ /app/solution.cpp -o /app/solution && timeout 3 /app/solution < /app/input.txt"`;
  // --tmpfs /tmp:rw,noexec,nosuid,size=50m
  */
