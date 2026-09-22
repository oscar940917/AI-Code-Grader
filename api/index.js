import 'dotenv/config';
import path from 'path';
import fs from 'fs/promises';
import { GoogleGenAI } from '@google/genai';

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

async function main() {
    try {
        console.info(">BEGIN#");

        // SB tester (in Docker)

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
    } catch (e) {
        console.error(">Failed:\n",e);
    } finally {
        console.info(">END#");
    }
};

main();
