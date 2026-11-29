// Thành phần dùng riêng cho các màn vận hành.
import { useEffect, useRef, useState } from 'react';
import { Camera, Eraser } from 'lucide-react';
import { at, calendarDays, minutesBetween, nowISO, type Sla } from '@shared';

/** Khung ký tay trên màn hình */
export function SignPad({ label, signed, onChange }: { label: string; signed: boolean; onChange(v: boolean): void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    const c = ref.current!;
    const r = c.getBoundingClientRect();
    c.width = r.width * devicePixelRatio; c.height = r.height * devicePixelRatio;
    const g = c.getContext('2d')!;
    g.scale(devicePixelRatio, devicePixelRatio);
    g.lineWidth = 2.2; g.lineCap = 'round'; g.lineJoin = 'round';
    g.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--text') || '#222';
  }, []);
  useEffect(() => { if (!signed && dirty) clear(); }, [signed]); // eslint-disable-line react-hooks/exhaustive-deps
  const pt = (e: React.PointerEvent) => { const r = ref.current!.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] as const; };
  const clear = () => { const c = ref.current!; c.getContext('2d')!.clearRect(0, 0, c.width, c.height); setDirty(false); onChange(false); };
  return (
    <div>
      <div className="row between small"><span className="strong">{label}</span>{dirty && <button className="btn ghost sm" onClick={clear}><Eraser size={13} />Ký lại</button>}</div>
      <div className={`sigpad mt4${signed ? ' ok' : ''}`}>
        <canvas
          ref={ref}
          onPointerDown={e => { drawing.current = true; const g = ref.current!.getContext('2d')!; const [x, y] = pt(e); g.beginPath(); g.moveTo(x, y); ref.current!.setPointerCapture(e.pointerId); }}
          onPointerMove={e => { if (!drawing.current) return; const g = ref.current!.getContext('2d')!; const [x, y] = pt(e); g.lineTo(x, y); g.stroke(); if (!dirty) setDirty(true); }}
          onPointerUp={() => { drawing.current = false; if (dirty) onChange(true); }}
        />
        {!dirty && <div className="hint">Ký vào đây</div>}
      </div>
    </div>
  );
}

export function PhotoTile({ name, onClick }: { name?: string; onClick?(): void }) {
  return (
    <button className="photo" onClick={onClick} type="button" style={{ cursor: onClick ? 'pointer' : 'default' }}>
      <span><Camera size={18} />{name ?? 'Chụp ảnh'}</span>
    </button>
  );
}

/** §4.5: đơn đã duyệt chưa có LXK – hạn 16:00 ngày trước ngày giao yêu cầu */
export function orderDispatchSla(deliveryDate: string): Sla {
  const dayOffset = calendarDays(at(0, '00:00'), deliveryDate);
  const dueAt = at(dayOffset - 1, '16:00');
  const left = minutesBetween(nowISO(), dueAt);
  return { label: 'Đơn đã duyệt chưa có LXK', holder: 'Điều độ', dueAt, overdue: left < 0, escalated: left < -240, minutesLeft: left };
}

/** Giờ (thập phân) trong ngày giả lập của một ISO, theo giờ VN */
export function hourOf(iso: string) {
  const d = new Date(new Date(iso).getTime() + 7 * 3600_000);
  return d.getUTCHours() + d.getUTCMinutes() / 60;
}
