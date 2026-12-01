// Bộ UI cơ bản cho backoffice.
import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Info, Inbox, OctagonX, X } from 'lucide-react';
import { toneOf, type Tone } from '@shared';
import { useStore } from '../store';

type BtnVariant = 'default' | 'primary' | 'danger' | 'danger-ghost' | 'ghost';
export function Button({ variant = 'default', size, icon, children, className = '', ...rest }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; size?: 'sm' | 'lg'; icon?: ReactNode }) {
  const cls = ['btn', variant !== 'default' && variant, size, !children && icon && 'icon', className].filter(Boolean).join(' ');
  return <button type="button" className={cls} {...rest}>{icon}{children}</button>;
}

/** Pill trạng thái – màu tự lấy theo tên trạng thái (chú giải của spec) */
export function Pill({ status, tone, children, size }: { status?: string; tone?: Tone; children?: ReactNode; size?: 'sm' }) {
  const t = tone ?? toneOf(status ?? '');
  return <span className={`pill ${t}${size ? ' ' + size : ''}`}>{children ?? status}</span>;
}

export function Card({ title, description, actions, children, tight, className = '', icon }: { title?: ReactNode; description?: ReactNode; actions?: ReactNode; children: ReactNode; tight?: boolean; className?: string; icon?: ReactNode }) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && (
        <div className="card-h">
          {icon}
          {typeof title === 'string'
            ? <div className="grow"><h3>{title}</h3>{description && <div className="card-desc">{description}</div>}</div>
            : <div className="grow">{title}</div>}
          {actions}
        </div>
      )}
      <div className={`card-b${tight ? ' tight' : ''}`}>{children}</div>
    </section>
  );
}

export function Stat({ label, value, unit, hint, icon, tone }: { label: ReactNode; value: ReactNode; unit?: string; hint?: ReactNode; icon?: ReactNode; tone?: 'danger' | 'warn' | 'ok' }) {
  return (
    <div className="stat">
      <div className="label">{icon}{label}</div>
      <div className={`value ${tone === 'danger' ? 'danger-text' : tone === 'warn' ? 'warn-text' : tone === 'ok' ? 'ok-text' : ''}`}>{value}{unit && <small>{unit}</small>}</div>
      {hint && <div className="hint">{hint}</div>}
    </div>
  );
}

export function Callout({ kind = 'info', title, children }: { kind?: 'info' | 'warn' | 'danger' | 'ok' | 'violet'; title?: ReactNode; children?: ReactNode }) {
  const Icon = kind === 'danger' ? OctagonX : kind === 'warn' ? AlertTriangle : kind === 'ok' ? CheckCircle2 : Info;
  return (
    <div className={`callout ${kind}`}>
      <Icon size={16} aria-hidden="true" />
      <div className="grow">{title && <div className="strong">{title}</div>}{children}</div>
    </div>
  );
}

export function Empty({ title = 'Không có dữ liệu', children, icon }: { title?: string; children?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="empty">
      <span className="empty-icon" aria-hidden="true">{icon ?? <Inbox size={20} />}</span>
      <div className="strong">{title}</div>
      {children && <div className="small">{children}</div>}
    </div>
  );
}

export function Field({ label, required, help, children, className = '' }: { label: ReactNode; required?: boolean; help?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={`field ${className}`}>
      <span className="lbl">{label}{required && <span className="req">*</span>}</span>
      {children}
      {help && <span className="help">{help}</span>}
    </div>
  );
}

/** Ô nhập số định dạng vi-VN (1.234.567) */
export function NumInput({ value, onChange, decimals = 0, className = '', ...rest }:
  { value: number | ''; onChange(v: number): void; decimals?: number; className?: string; disabled?: boolean; placeholder?: string; min?: number; autoFocus?: boolean; 'aria-label'?: string }) {
  const fmt = (v: number | '') => v === '' || Number.isNaN(v) ? '' : v.toLocaleString('vi-VN', { maximumFractionDigits: decimals });
  const [text, setText] = useState(fmt(value));
  const focused = useRef(false);
  useEffect(() => { if (!focused.current) setText(fmt(value)); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <input
      className={`input num ${className}`} inputMode="decimal" value={text} {...rest}
      onFocus={() => { focused.current = true; }}
      onBlur={() => { focused.current = false; setText(fmt(value)); }}
      onChange={e => {
        setText(e.target.value);
        const raw = e.target.value.replace(/\./g, '').replace(',', '.').replace(/[^\d.-]/g, '');
        const n = raw === '' ? 0 : Number(raw);
        if (!Number.isNaN(n)) onChange(n);
      }}
    />
  );
}

export function Tabs<const K extends string>({ tabs, value, onChange }: { tabs: { key: K; label: ReactNode; count?: number }[]; value: K; onChange(k: K): void }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map(t => (
        <button key={t.key} type="button" role="tab" aria-selected={t.key === value} className={t.key === value ? 'on' : ''} onClick={() => onChange(t.key)}>
          {t.label}{t.count !== undefined && <span className="count">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}
export function Seg<const K extends string>({ options, value, onChange }: { options: { key: K; label: ReactNode }[]; value: K; onChange(k: K): void }) {
  return <div className="seg" role="group">{options.map(o => <button key={o.key} type="button" aria-pressed={o.key === value} className={o.key === value ? 'on' : ''} onClick={() => onChange(o.key)}>{o.label}</button>)}</div>;
}

export function Modal({ title, sub, onClose, children, footer, wide }: { title: ReactNode; sub?: ReactNode; onClose(): void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEsc(onClose);
  const id = useId();
  return (
    <div className="overlay center" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className={`modal${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby={id}>
        <div className="modal-h"><div className="grow"><h2 id={id}>{title}</h2>{sub && <div className="muted small mt4">{sub}</div>}</div><Button variant="ghost" size="sm" icon={<X size={16} aria-hidden="true" />} onClick={onClose} aria-label="Đóng" /></div>
        <div className="modal-b">{children}</div>
        {footer && <div className="modal-f">{footer}</div>}
      </div>
    </div>
  );
}
export function Drawer({ title, sub, onClose, children, footer, wide }: { title: ReactNode; sub?: ReactNode; onClose(): void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEsc(onClose);
  const id = useId();
  return (
    <div className="overlay" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <aside className={`drawer${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby={id}>
        <div className="drawer-h"><div className="grow"><h2 id={id}>{title}</h2>{sub && <div className="muted small">{sub}</div>}</div><Button variant="ghost" size="sm" icon={<X size={16} aria-hidden="true" />} onClick={onClose} aria-label="Đóng" /></div>
        <div className="drawer-b">{children}</div>
        {footer && <div className="drawer-f">{footer}</div>}
      </aside>
    </div>
  );
}
function useEsc(fn: () => void) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && fn();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [fn]);
}

/** Hộp thoại nhập lý do (bắt buộc) – dùng cho trả lại, từ chối, hủy, đóng thiếu… */
export function ReasonDialog({ title, sub, label = 'Lý do', options, confirmText = 'Xác nhận', danger, onSubmit, onClose, extra }: {
  title: string; sub?: ReactNode; label?: string; options?: string[]; confirmText?: string; danger?: boolean;
  onSubmit(reason: string): void; onClose(): void; extra?: ReactNode;
}) {
  const [opt, setOpt] = useState('');
  const [text, setText] = useState('');
  const reason = options ? (opt === 'Khác' ? text.trim() : opt) : text.trim();
  return (
    <Modal title={title} sub={sub} onClose={onClose} footer={<>
      <Button onClick={onClose}>Hủy</Button>
      <Button variant={danger ? 'danger' : 'primary'} disabled={!reason} onClick={() => onSubmit(options && opt !== 'Khác' && text.trim() ? `${opt} – ${text.trim()}` : reason)}>{confirmText}</Button>
    </>}>
      <div className="col gap12">
        {extra}
        {options && (
          <div className="col gap4">
            <span className="small muted strong">{label}<span className="danger-text">*</span></span>
            {options.map(o => <label key={o} className="check"><input type="radio" name="reason" checked={opt === o} onChange={() => setOpt(o)} />{o}</label>)}
          </div>
        )}
        <Field label={options ? 'Ghi chú' : label} required={!options || opt === 'Khác'}>
          <textarea className="textarea" value={text} onChange={e => setText(e.target.value)} autoFocus={!options} placeholder="Nhập lý do…" />
        </Field>
      </div>
    </Modal>
  );
}

export function ConfirmDialog({ title, children, confirmText = 'Xác nhận', danger, onConfirm, onClose }: { title: string; children?: ReactNode; confirmText?: string; danger?: boolean; onConfirm(): void; onClose(): void }) {
  return (
    <Modal title={title} onClose={onClose} footer={<><Button onClick={onClose}>Hủy</Button><Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm}>{confirmText}</Button></>}>
      {children}
    </Modal>
  );
}

/** Hộp thoại khi lệnh nghiệp vụ bị chặn (ActionError) + toast */
export function GlobalOverlays() {
  const { block, clearBlock, toasts } = useStore();
  return (
    <>
      {block && (
        <Modal title="Không thực hiện được" onClose={clearBlock} footer={<Button variant="primary" onClick={clearBlock}>Đã hiểu</Button>}>
          <Callout kind="danger" title={block.title}>
            {block.details.length > 0 && <ul>{block.details.map((d, i) => <li key={i}>{d}</li>)}</ul>}
          </Callout>
        </Modal>
      )}
      <div className="toasts" aria-live="polite">
        {toasts.map(t => (
          <div key={t.id} className={`toast ${t.kind}`}>
            {t.kind === 'danger' ? <OctagonX size={16} aria-hidden="true" /> : t.kind === 'warn' ? <AlertTriangle size={16} aria-hidden="true" /> : t.kind === 'info' ? <Info size={16} aria-hidden="true" /> : <CheckCircle2 size={16} aria-hidden="true" />}
            <span>{t.text}</span>
          </div>
        ))}
      </div>
    </>
  );
}

/** Popover đơn giản, đóng khi bấm ra ngoài */
export function usePopover() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [open]);
  return { open, setOpen, ref };
}

export function Meter({ value, max, mark, tone }: { value: number; max: number; mark?: number; tone?: 'warn' | 'danger' }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div className={`meter${tone ? ' ' + tone : ''}`}>
      <span style={{ width: `${pct}%` }} />
      {mark !== undefined && max > 0 && <i className="mark" style={{ left: `${Math.min(100, (mark / max) * 100)}%` }} />}
    </div>
  );
}
