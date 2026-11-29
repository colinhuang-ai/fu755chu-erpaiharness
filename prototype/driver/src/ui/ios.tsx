// Bộ thành phần kiểu iOS cho app tài xế.
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, ChevronLeft, ChevronRight, Info, AlertTriangle, CloudOff } from 'lucide-react';
import { toneOf } from '@shared';
import { useStore } from '../store';

// ---------- Overlay root (nằm trong khung điện thoại) ----------
const OverlayCtx = createContext<HTMLElement | null>(null);
export const OverlayProvider = OverlayCtx.Provider;
export function Portal({ children }: { children: ReactNode }) {
  const el = useContext(OverlayCtx);
  return el ? createPortal(children, el) : null;
}

// ---------- Trang có Large Title ----------
export function Page({ title, sub, back, right, children, tabs, actions, compact }: {
  title: string; sub?: ReactNode; back?: { label: string; to?: string; onClick?: () => void }; right?: ReactNode; children: ReactNode;
  tabs?: boolean; actions?: ReactNode; compact?: boolean;
}) {
  const [scrolled, setScrolled] = useState(false);
  const nav = useNavigate();
  return (
    <div className={`page${tabs ? ' with-tabs' : ''}${actions ? ' with-actions' : ''}`} onScroll={e => setScrolled((e.target as HTMLElement).scrollTop > (compact ? 4 : 38))}>
      <div className={`navbar${scrolled ? ' scrolled' : ''}${compact ? ' compact' : ''}`}>
        <div className="navbar-row">
          <div className="navbar-left">
            {back && <button className="back-btn" onClick={() => (back.onClick ? back.onClick() : back.to ? nav(back.to) : nav(-1))}><ChevronLeft size={28} strokeWidth={2.4} />{back.label}</button>}
          </div>
          <div className="navbar-title">{title}</div>
          <div className="navbar-right">{right}</div>
        </div>
      </div>
      {!compact && <div className="large-title">{title}</div>}
      {sub && <div className="large-sub">{sub}</div>}
      {children}
      {actions && <div className="action-bar">{actions}</div>}
    </div>
  );
}

// ---------- Danh sách ----------
export function Section({ header, footer, children, right }: { header?: ReactNode; footer?: ReactNode; children: ReactNode; right?: ReactNode }) {
  return (
    <div className="section">
      {(header || right) && <div className="section-h"><span>{header}</span>{right}</div>}
      <div className="group">{children}</div>
      {footer && <div className="section-f">{footer}</div>}
    </div>
  );
}
export function Cell({ icon, iconBg, title, sub, value, chevron, onClick, href, children, className = '' }: {
  icon?: ReactNode; iconBg?: string; title?: ReactNode; sub?: ReactNode; value?: ReactNode; chevron?: boolean;
  onClick?: () => void; href?: string; children?: ReactNode; className?: string;
}) {
  const inner = (
    <>
      {icon && <span className="sq-icon" style={{ background: iconBg ?? 'var(--blue)' }}>{icon}</span>}
      {(title || sub) && <div className="cell-body"><div className="cell-title">{title}</div>{sub && <div className="cell-sub">{sub}</div>}</div>}
      {children}
      {value !== undefined && <span className="cell-value">{value}</span>}
      {chevron && <ChevronRight size={18} className="cell-chevron" />}
    </>
  );
  const cls = `cell${icon ? ' icon-cell' : ''} ${className}`;
  if (href) return <a className={cls} href={href} target={href.startsWith('http') ? '_blank' : undefined} rel="noreferrer">{inner}</a>;
  if (onClick) return <button type="button" className={cls} onClick={onClick}>{inner}</button>;
  return <div className={cls}>{inner}</div>;
}

export function Pill({ status, tone, children }: { status?: string; tone?: string; children?: ReactNode }) {
  return <span className={`pill ${tone ?? toneOf(status ?? '')}`}>{children ?? status}</span>;
}

export function Segmented<K extends string>({ options, value, onChange, inset }: { options: { key: NoInfer<K>; label: ReactNode }[]; value: K; onChange: (k: NoInfer<K>) => void; inset?: boolean }) {
  return (
    <div className={`seg${inset ? ' inset' : ''}`} role="tablist">
      {options.map(o => <button key={o.key} type="button" className={o.key === value ? 'on' : ''} onClick={() => onChange(o.key)}>{o.label}</button>)}
    </div>
  );
}

export function Switch({ on, onChange, label }: { on: boolean; onChange(v: boolean): void; label?: string }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} className={`switch${on ? ' on' : ''}`} onClick={() => onChange(!on)} />;
}

// ---------- Sheet ----------
export function Sheet({ title, onCancel, onDone, doneLabel = 'Xong', doneDisabled, children, half }: {
  title: string; onCancel(): void; onDone?: () => void; doneLabel?: string; doneDisabled?: boolean; children: ReactNode; half?: boolean;
}) {
  return (
    <Portal>
      <div className="dim" onClick={onCancel} />
      <div className={`sheet${half ? ' half' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="sheet-grab" />
        <div className="sheet-h">
          <button type="button" style={{ justifySelf: 'start' }} onClick={onCancel}>Hủy</button>
          <div className="t">{title}</div>
          {onDone ? <button type="button" className="done" disabled={doneDisabled} onClick={onDone}>{doneLabel}</button> : <span />}
        </div>
        <div className="sheet-b">{children}</div>
      </div>
    </Portal>
  );
}

// ---------- Alert ----------
export interface AlertAction { label: string; style?: 'cancel' | 'destructive' | 'default'; onPress?: () => void }
export function Alert({ title, message, actions, onClose }: { title: string; message?: ReactNode; actions: AlertAction[]; onClose(): void }) {
  return (
    <Portal>
      <div className="alert-wrap">
        <div className="alert" role="alertdialog" aria-label={title}>
          <div className="alert-b"><div className="alert-t">{title}</div>{message && <div className="alert-m">{message}</div>}</div>
          <div className={`alert-actions${actions.length > 2 ? ' stack' : ''}`}>
            {actions.map(a => <button key={a.label} type="button" className={a.style ?? ''} onClick={() => { onClose(); a.onPress?.(); }}>{a.label}</button>)}
          </div>
        </div>
      </div>
    </Portal>
  );
}

/** Banner thông báo + alert khi lệnh nghiệp vụ bị chặn */
export function GlobalOverlays() {
  const { toasts, block, clearBlock } = useStore();
  return (
    <Portal>
      <div className="banners" aria-live="polite">
        {toasts.map(t => (
          <div key={t.id} className="banner">
            <span className="bi" style={{ background: t.kind === 'danger' ? 'var(--red)' : t.kind === 'warn' ? 'var(--orange)' : t.kind === 'info' ? 'var(--blue)' : 'var(--green)' }}>
              {t.kind === 'warn' ? <AlertTriangle size={15} /> : t.kind === 'info' ? (t.text.includes('máy') ? <CloudOff size={15} /> : <Info size={15} />) : <CheckCircle2 size={15} />}
            </span>
            <span>{t.text}</span>
          </div>
        ))}
      </div>
      {block && (
        <div className="alert-wrap">
          <div className="alert" role="alertdialog">
            <div className="alert-b">
              <div className="alert-t">{block.title}</div>
              {block.details.length > 0 && <div className="alert-m"><ul>{block.details.map((d, i) => <li key={i}>{d}</li>)}</ul></div>}
            </div>
            <div className="alert-actions"><button type="button" className="cancel" onClick={clearBlock}>OK</button></div>
          </div>
        </div>
      )}
    </Portal>
  );
}

/** Ô nhập số kiểu vi-VN trong cell */
export function NumField({ value, onChange, decimals = 0, placeholder, suffix, ariaLabel }: { value: number; onChange(v: number): void; decimals?: number; placeholder?: string; suffix?: string; ariaLabel?: string }) {
  const fmt = (v: number) => (Number.isFinite(v) ? v.toLocaleString('vi-VN', { maximumFractionDigits: decimals, useGrouping: decimals === 0 }) : '');
  const [text, setText] = useState(fmt(value));
  const focused = useRef(false);
  useEffect(() => { if (!focused.current) setText(fmt(value)); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <span className="row" style={{ gap: 4, flex: 1, justifyContent: 'flex-end' }}>
      <input
        className="field-input num" inputMode="decimal" aria-label={ariaLabel} placeholder={placeholder} value={text} style={{ width: '100%' }}
        onFocus={e => { focused.current = true; e.target.select(); }}
        onBlur={() => { focused.current = false; setText(fmt(value)); }}
        onChange={e => {
          setText(e.target.value);
          const raw = decimals === 0 ? e.target.value.replace(/[.\s]/g, '').replace(',', '.') : e.target.value.replace(/\s/g, '').replace(',', '.');
          const n = Number(raw.replace(/[^\d.-]/g, ''));
          if (raw !== '' && Number.isFinite(n)) onChange(n);
        }}
      />
      {suffix && <span className="muted" style={{ fontSize: 15 }}>{suffix}</span>}
    </span>
  );
}

/** Mã QR giả lập (dựng từ chuỗi) để thủ kho quét */
export function FakeQR({ text, size = 166 }: { text: string; size?: number }) {
  const n = 25;
  let h = 2166136261;
  const bits: boolean[] = [];
  for (let i = 0; i < n * n; i++) {
    h ^= text.charCodeAt(i % text.length) + i;
    h = Math.imul(h, 16777619) >>> 0;
    bits.push(((h >>> (i % 13)) & 1) === 1);
  }
  const finder = (x: number, y: number) => {
    const inF = (fx: number, fy: number) => x >= fx && x < fx + 7 && y >= fy && y < fy + 7;
    for (const [fx, fy] of [[0, 0], [n - 7, 0], [0, n - 7]]) {
      if (inF(fx, fy)) {
        const dx = x - fx, dy = y - fy;
        return dx === 0 || dx === 6 || dy === 0 || dy === 6 || (dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4) ? 1 : 0;
      }
      if (x >= fx - 1 && x <= fx + 7 && y >= fy - 1 && y <= fy + 7) return 0;
    }
    return -1;
  };
  const cells: ReactNode[] = [];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const f = finder(x, y);
    const on = f === -1 ? bits[y * n + x] : f === 1;
    if (on) cells.push(<rect key={`${x}-${y}`} x={x} y={y} width={1.02} height={1.02} />);
  }
  return (
    <svg viewBox={`0 0 ${n} ${n}`} width={size} height={size} role="img" aria-label={`Mã QR ${text}`} shapeRendering="crispEdges">
      <g fill="#000">{cells}</g>
    </svg>
  );
}
