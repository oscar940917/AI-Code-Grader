import json

from openai import OpenAI

from backend.config import OPENAI_API_KEY


# 有 API Key 才建立 OpenAI Client
client = None

if OPENAI_API_KEY:
    client = OpenAI(
        api_key=OPENAI_API_KEY
    )


def analyze_code(problem, student_code, test_results):
    """
    使用 AI 分析學生程式碼。

    如果目前沒有 OpenAI API Key，
    則回傳測試用的假資料。
    """

    # ========================================
    # 尚未設定 API Key
    # ========================================
    if client is None:
        return {
            "code_quality": 15,
            "efficiency": 8,
            "readability": 9,
            "feedback": [
                "目前尚未設定 OpenAI API Key。",
                "這是前後端串接測試結果。",
                "之後設定 API Key 後將改由 GPT 進行實際程式分析。"
            ]
        }

    # ========================================
    # OpenAI Prompt
    # ========================================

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

    try:

        response = client.responses.create(
            model="gpt-5-mini",
            input=prompt
        )

        result = response.output_text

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

    except Exception as error:

        return {
            "code_quality": 0,
            "efficiency": 0,
            "readability": 0,
            "feedback": [
                f"OpenAI API 發生錯誤：{str(error)}"
            ]
        }