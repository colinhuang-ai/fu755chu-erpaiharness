"""Nghiệp vụ kênh Sales thị trường."""


def channel_tick() -> list[str]:
    """Tác vụ định kỳ của kênh (gọi từ /system/tick hoặc cron)."""
    from app.modules.dropship.services import commissions, registrations, statements

    return [*registrations.tick(), *commissions.tick(), *statements.tick()]
