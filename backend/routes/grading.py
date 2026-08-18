from fastapi import APIRouter

from backend.models.grading import GradingRequest
from backend.services.grading_service import grade_submission


router = APIRouter(
    prefix="/api/grading",
    tags=["Grading"]
)


@router.post("/")
def grading(request: GradingRequest):
    """
    AI 程式評分 API
    """

    # ========================================
    # 暫時假造測資結果
    # ========================================
    # 之後會由 code_runner 提供

    test_results = {
        "total": 5,
        "passed": 4
    }

    # ========================================
    # 執行評分
    # ========================================

    result = grade_submission(
        problem=request.problem,
        student_code=request.student_code,
        test_results=test_results
    )

    return result