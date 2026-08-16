# backend/routes/grading.py

from fastapi import APIRouter

from services.grading_service import grade_submission


router = APIRouter(
    prefix="/api/grading",
    tags=["Grading"]
)


@router.post("/")
def grading(
    problem: str,
    student_code: str
):
    """
    AI 程式評分 API
    """

    # 暫時假造測資結果
    # 之後會由 code_runner 提供
    test_results = {
        "total": 5,
        "passed": 4
    }

    result = grade_submission(
        problem=problem,
        student_code=student_code,
        test_results=test_results
    )

    return result