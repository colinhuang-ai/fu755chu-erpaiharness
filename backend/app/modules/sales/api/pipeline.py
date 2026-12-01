"""SCR-14 Pipeline."""

from flask_smorest import Blueprint

from app.core.auth import require_roles
from app.modules.sales.schemas import PipelineSchema
from app.modules.sales.services import views as sales_views


bp = Blueprint("BO – Pipeline (SCR-14)", __name__,
                        description="Số đơn và lít theo trạng thái, đơn quá thời hạn xử lý, thời gian trung bình mỗi bước")


@bp.get("/pipeline")
@bp.response(200, PipelineSchema)
@require_roles("TPKD", "GD")
def pipeline():
    """Pipeline đơn hàng (SCR-14)"""
    return sales_views.pipeline()
