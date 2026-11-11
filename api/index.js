import 'dotenv/config';
import path from 'path';
import fs from 'fs/promises';
import express from 'express';

import CONFIG from './config.js';
import { exeSB_cpp } from './src/exeSB.js';
import { callAI_after_CPL } from './src/callAI.js';
import APP from './src/app.js';
import DB from './src/db.js';

(async()=>{
  const DB_conf = {
    HOST: process.env.DB_HOST,
    PORT: process.env.DB_PORT,
    USER: process.env.DB_USER,
    PASSWORD: process.env.DB_PASSWORD,
    DATABASE: process.env.DB_DATABASE,
  };
  await DB.begin(DB_conf);
  APP.begin();
})();

// #TODO // account.js (verify by DB and return User-Status{role, avail})
// #TODO // /API/test codes // admin-required
// #TODO // /API/codes/submit (POST) // by users // save to DB

// #TODO
// app->routes/index.js -> routes/api/*
// import app in /index.js

async function main() {
  try {

    console.info(">BEGIN#");

    // path prepare
    const topicPath = path.resolve(CONFIG.PATH_ROOT, '../data/topic/hello_world.json');
    const codesPath = path.resolve(CONFIG.PATH_ROOT, '../data/codes');

    // read topic
    const topic = JSON.parse(await fs.readFile(topicPath));

    // tester function
    async function test(inputCode_raw) {
      // SB tester (in Docker)
      const CPL_result = await exeSB_cpp(topic?.cases ?? [], inputCode_raw);

      // call AI (by API)
      const res = await callAI_after_CPL(topic, CPL_result, inputCode_raw);

      // console.log(`>result:\n{{{\n${JSON.stringify(res.text)}\n\n}}}\n\n`);

      return res;
    };


    for (let i = 1; i <= 4; ++i) {
      const filePath = path.join(codesPath, `t${String(i).padStart(3, '0')}.cpp`);
      const inputCode_raw = await fs.readFile(filePath);
      console.log(`\n>Test case ${i}, path(${filePath}):>\n`);  // debug
      const res = await test(inputCode_raw);
    }

  } catch (e) {
    console.error(">Failed:\n", e);
  } finally {
    console.info(">END#");
  }
};

// main();
