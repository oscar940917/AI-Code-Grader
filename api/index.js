const root = import.meta.dirname;
import 'dotenv/config';
import path from 'path';
import fs from 'fs/promises';
import { GoogleGenAI } from '@google/genai';

import execute from './src/execute.js';

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

async function main() {
    try {
        const test_nums = 4;

        console.info(">BEGIN#");

        // path prepare
        const topicPath = path.resolve(root, '../data/topic/hello_world.json');
        const codesPath = path.resolve(root, '../data/codes');

        // SB tester (in Docker)
        for (let i = 1; i <= test_nums; ++i) {
            const inputCode = await fs.readFile(path.join(codesPath, `t${String(i).padStart(3, '0')}.cpp`));
            const re = await execute(topicPath, inputCode);
            console.log(`>Test No.${i}`);
            console.log(JSON.stringify(re, 2, null));
        }

        /*

        // CMD get
        const systemInstruction = ``;
        const contents = ``;

        // API call
        const response = await ai.models.generateContent({
            model: 'gemini-3.6-flash',
            config: {
                systemInstruction,
                responseMimeType: "application/json"
            },
            contents
        });

        */

    } catch (e) {
        console.error(">Failed:\n",e);
    } finally {
        console.info(">END#");
    }
};

main();
