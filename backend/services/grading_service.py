# backend/services/grading_service.py

from services.openai_service import analyze_code


def grade_submission(problem, student_code, test_results):
    """
    對學生提交的程式進行完整評分。
    """

    # AI 分析
    ai_result = analyze_code(
        problem=problem,
        student_code=student_code,
        test_results=test_results
    )

    # 測資結果
    test_score = calculate_test_score(test_results)

    # AI 分數
    ai_score = (
        ai_result["code_quality"]
        + ai_result["efficiency"]
        + ai_result["readability"]
    )

    # 最終分數
    final_score = test_score + ai_score

    return {
        "test_score": test_score,
        "ai_score": ai_score,
        "final_score": final_score,
        "ai_feedback": ai_result["feedback"]
    }


def calculate_test_score(test_results):
    """
    計算測資分數。

    目前先用簡單版本，
    之後接 code_runner 後再修改。
    """

    total = test_results["total"]
    passed = test_results["passed"]

    if total == 0:
        return 0

    return round((passed / total) * 60)