# backend/services/openai_service.py

import json
from openai import OpenAI

from config import OPENAI_API_KEY


client = OpenAI(api_key=OPENAI_API_KEY)


def analyze_code(problem, student_code, test_results):
    """
    使用 AI 分析學生程式碼。

    Args:
        problem: 題目描述
        student_code: 學生提交的程式碼
        test_results: 測資執行結果

    Returns:
        AI 分析結果
    """

    prompt = f"""
你是一名大學程式設計課程的助教。

請分析學生提交的程式碼。

【題目】
{problem}

【學生程式碼】
{student_code}

【測資執行結果】
{test_results}

請針對以下項目進行評分：

1. code_quality：程式碼品質，0~20
2. efficiency：演算法效率，0~10
3. readability：可讀性，0~10

請提供具體的程式碼改善建議。

請只回傳 JSON，不要加入 Markdown。

格式：

{{
    "code_quality": 0,
    "efficiency": 0,
    "readability": 0,
    "feedback": []
}}
"""

    response = client.responses.create(
        model="gpt-5-mini",
        input=prompt
    )

    result = response.output_text

    try:
        return json.loads(result)

    except json.JSONDecodeError:
        return {
            "code_quality": 0,
            "efficiency": 0,
            "readability": 0,
            "feedback": [
                "AI 回傳格式錯誤"
            ]
        }