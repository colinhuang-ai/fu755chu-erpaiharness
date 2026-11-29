import { useEffect, useRef } from 'react';
import { Eraser } from 'lucide-react';

/** Ô ký trên màn hình (pointer events: ngón tay, bút, chuột) */
export function SignaturePad({ onChange, signer }: { onChange(hasInk: boolean): void; signer: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const ink = useRef(false);

  const setup = () => {
    const c = ref.current;
    if (!c) return;
    const r = c.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    c.width = r.width * dpr; c.height = r.height * dpr;
    const ctx = c.getContext('2d')!;
    ctx.scale(dpr, dpr);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = 2.6;
    ctx.strokeStyle = getComputedStyle(c).color || '#000';
  };
  useEffect(setup, []);

  const pos = (e: React.PointerEvent) => { const r = ref.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const clear = () => { setup(); ink.current = false; onChange(false); };

  return (
    <div>
      <div className="sig-pad">
        <canvas
          ref={ref} style={{ color: 'var(--label)' }} aria-label={`Ô ký của ${signer}`}
          onPointerDown={e => { (e.target as HTMLElement).setPointerCapture(e.pointerId); drawing.current = true; last.current = pos(e); }}
          onPointerMove={e => {
            if (!drawing.current || !last.current) return;
            const p = pos(e); const ctx = ref.current!.getContext('2d')!;
            ctx.beginPath(); ctx.moveTo(last.current.x, last.current.y); ctx.lineTo(p.x, p.y); ctx.stroke();
            last.current = p;
            if (!ink.current) { ink.current = true; onChange(true); }
          }}
          onPointerUp={() => { drawing.current = false; last.current = null; }}
          onPointerCancel={() => { drawing.current = false; last.current = null; }}
        />
        <div className="hint"><span>{signer} ký tại đây</span></div>
      </div>
      <div style={{ padding: '8px 16px 0', display: 'flex', justifyContent: 'flex-end' }}>
        <button type="button" className="btn plain sm" onClick={clear}><Eraser size={16} />Ký lại</button>
      </div>
    </div>
  );
}
