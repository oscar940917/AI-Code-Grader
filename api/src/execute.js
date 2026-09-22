import fs from 'fs';
import path from 'path';
import { exec } from 'child_process';

export default async function execute(
  topicPath,  // .json
  inputCode   // cpp in raw
) {
  const SB_DIR = path.resolve('../sandbox');

  if (!fs.existsSync(SB_DIR)) fs.mkdirSync(SB_DIR);

  // prepare file in SB folder
  const codePath = path.join(SB_DIR, 'solution.cpp');
  const inputPath = path.join(SB_DIR, 'input.cpp');
  fs.writeFileSync(codePath, inputCode);
  fs.writeFileSync(inputPath, )

  // #TODO use "PIPE |" instead of input.txt
  // Docker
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

  return new Promise((resolve, reject) => {
    // exe in container
    exec(docker_CMD, {timeout: 5000}, (err, stdout, stderr) => {
      ;
      try {
        ;
      } catch(e) {}
    });
  });
};