import json
import os
from openai import OpenAI
from dotenv import load_dotenv
from pathlib import Path

# 直接寫死專案根目錄的 .env 絕對路徑
env_path = Path(r"C:\Users\user\Desktop\github\AI-Code-Grader\.env")
load_dotenv(dotenv_path=env_path)

OPENAI_API_KEY = os.getenv("OPENAI_API_KEY")

# 檢查是否有成功讀到金鑰
if not OPENAI_API_KEY:
    print("❌ 警告：依然讀不到 OPENAI_API_KEY，請確認 .env 是否存在於該路徑！")
else:
    print("✅ 成功讀取 OpenAI API Key！")

# 初始化 OpenAI Client
client = OpenAI(api_key=OPENAI_API_KEY)


def analyze_code_with_rubrics(problem_title: str, student_code: str, rubrics: list):
    """
    依據老師自定義的規準 (Rubrics) 對學生程式碼進行部分給分與行號標註。

    Args:
        problem_title: 題目名稱
        student_code: 學生提交的 C++ 程式碼
        rubrics: 老師設定的規準清單 [{'name': '...', 'max_score': 20}, ...]

    Returns:
        dict: 包含 AI 部分給分結果、評語與對應行號的字典
    """

    # 格式化規準內容供 Prompt 使用
    rubric_text = "\n".join([
        f"- 規準項目：{r['name']}（最高分：{r['max_score']} 分）"
        for r in rubrics
    ])

    prompt = f"""
你是一名大學 C++ 程式設計課程的專業助教。請針對學生提交的 C++ 程式碼，嚴格依據老師設定的【評分規準 (Rubrics)】進行部分給分評估與行號標註。

【題目名稱】
{problem_title}

【老師設定的評分規準】
{rubric_text}

【學生提交的 C++ 程式碼】
{student_code}

【評分原則與輸出要求】
請逐一檢視上方老師提供的「評分規準」。
針對每一項規準，計算該項獲得的分數 (earned_score)，並給出具體的評語 (comment)。
請精準找出學生程式碼中與該規準最相關的「起始行號 (start_line)」與「結束行號 (end_line)」（以 1 為起始的行號）。若完全未用到，行號請填 null。
計算 AI 總分 (ai_total_score)。
請務必只回傳標準 JSON 格式，不要包含 Markdown 標記，格式範例如下：
{{
"rubric_evaluations": [
{{
"rule_name": "是否有正確使用 for 或 while 迴圈",
"max_score": 20,
"earned_score": 20,
"start_line": 11,
"end_line": 15,
"comment": "學生在第 11~15 行正確使用了 for 迴圈來進行走訪。"
}}
],
"ai_total_score": 85,
"overall_feedback": "整體架構良好，邏輯清晰。"
}}
"""

    try:
        response = client.chat.completions.create(
            model="gpt-4o-mini",
            messages=[{"role": "user", "content": prompt}],
            response_format={"type": "json_object"},
            temperature=0.2
        )

        result_content = response.choices[0].message.content
        return json.loads(result_content)

    except Exception as e:
        print(f"OpenAI API 呼叫失敗: {e}")
        return {
            "rubric_evaluations": [],
            "ai_total_score": 0,
            "overall_feedback": f"AI 評分過程發生錯誤: {str(e)}"
        }