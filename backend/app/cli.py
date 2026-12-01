"""Lệnh quản trị: `flask erp seed | seed-channel | tick | clock`."""

from datetime import datetime

import click
from flask import Flask
from flask.cli import AppGroup

from .extensions import db

erp = AppGroup("erp", help="Lệnh nghiệp vụ VibeERP")


@erp.command("seed")
@click.option("--real-clock", is_flag=True, help="Không bật đồng hồ giả lập (mặc định bật mốc 26/11/2026 09:20)")
def seed_cmd(real_clock: bool):
    """Xóa dữ liệu và nạp dữ liệu mẫu từ seed/seed.json."""
    from .seed import clear_all, load_seed
    from .core import clock

    from .modules.dropship.seed import load_channel_seed

    clear_all()
    counts = load_seed()
    load_channel_seed()
    if not real_clock:
        clock.set_clock(clock.SIM_START)
    db.session.commit()
    click.echo("Đã nạp: " + ", ".join(f"{k}={v}" for k, v in counts.items() if v))
    click.echo(f"Đồng hồ nghiệp vụ: {clock.now().isoformat()} ({'giả lập' if clock.is_simulated() else 'giờ thật'})")


@erp.command("seed-channel")
def seed_channel_cmd():
    """Nạp thêm dữ liệu mẫu kênh Sales thị trường (SPEC-BH-50) vào DB đang có – không xóa dữ liệu."""
    from .modules.dropship.seed import load_channel_seed

    load_channel_seed()
    db.session.commit()
    click.echo("Đã nạp dữ liệu mẫu kênh Sales thị trường (bỏ qua nếu đã có)")


@erp.command("tick")
def tick_cmd():
    """Chạy tác vụ định kỳ: đổi kỳ giá (GIA-R5), báo giá hết hiệu lực (BG-R3), kênh Sales thị trường. Cron mỗi phút."""
    from .modules.dropship.services import channel_tick
    from .modules.sales.services.pricing import system_tick

    msgs = system_tick() + channel_tick()
    db.session.commit()
    click.echo("\n".join(msgs) if msgs else "Không có thay đổi")


@erp.command("clock")
@click.option("--set", "set_to", help="Đặt đồng hồ, ví dụ 2026-11-26T15:05:00+07:00")
@click.option("--advance", type=int, help="Tua tới N phút")
@click.option("--sim-start", is_flag=True, help="Về mốc demo 26/11/2026 09:20")
@click.option("--reset", is_flag=True, help="Về giờ thật")
def clock_cmd(set_to, advance, sim_start, reset):
    """Xem / đặt đồng hồ nghiệp vụ."""
    from .core import clock

    if reset:
        clock.reset_clock()
    elif sim_start:
        clock.set_clock(clock.SIM_START)
    elif set_to:
        clock.set_clock(datetime.fromisoformat(set_to))
    elif advance:
        clock.advance_clock(advance)
    db.session.commit()
    click.echo(f"{clock.now().isoformat()} ({'giả lập' if clock.is_simulated() else 'giờ thật'})")


def register_cli(app: Flask) -> None:
    app.cli.add_command(erp)
