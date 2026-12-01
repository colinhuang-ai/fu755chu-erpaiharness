// Thành phần dùng chung của app Sales thị trường.
import { useState, type ReactNode } from 'react';
import { Landmark, RotateCw } from 'lucide-react';
import type { ApiError } from '../api';
import { PAY_NOTE } from '../lib';
import { Cell, Sheet } from './ios';

/** NT-2: Sales không thu tiền hộ – banner trên mọi màn báo giá / đơn */
export function PayBanner({ commission = true }: { commission?: boolean }) {
  return (
    <div className="pay-banner" role="note">
      <Landmark size={18} />
      <div><b>{PAY_NOTE}.</b> Bạn không thu tiền hộ dưới mọi hình thức (NT-2).
        {commission && <> Hoa hồng là thông tin nội bộ, không in lên chứng từ gửi khách.</>}</div>
    </div>
  );
}

export function Loading({ text = 'Đang tải…' }: { text?: string }) {
  return <div className="loading">{text}</div>;
}

export function ErrorBox({ error, onRetry }: { error: ApiError; onRetry?: () => void }) {
  return (
    <div className="callout red" style={{ flexDirection: 'column' }}>
      <div><b>{error.message}</b></div>
      {error.details.length > 0 && <ul style={{ margin: 0, paddingLeft: 18 }}>{error.details.map((d, i) => <li key={i}>{d}</li>)}</ul>}
      {onRetry && <button className="btn sm plain" onClick={onRetry}><RotateCw size={15} />Thử lại</button>}
    </div>
  );
}

/** Dòng nhập liệu: nhãn trái, ô nhập phải */
export function Field({ label, value, onChange, placeholder, type = 'text', inputMode, hint }: {
  label: ReactNode; value: string; onChange(v: string): void; placeholder?: string; type?: string;
  inputMode?: 'text' | 'numeric' | 'tel' | 'email' | 'decimal'; hint?: string;
}) {
  return (
    <Cell>
      <span className="lbl">{label}{hint && <small>{hint}</small>}</span>
      <input className="field-input" type={type} inputMode={inputMode} value={value} placeholder={placeholder}
        aria-label={typeof label === 'string' ? label : undefined} onChange={e => onChange(e.target.value)} />
    </Cell>
  );
}

export function SelectField({ label, value, onChange, options }: {
  label: ReactNode; value: string; onChange(v: string): void; options: { value: string; label: string }[];
}) {
  return (
    <Cell>
      <span className="lbl">{label}</span>
      <select className="field-input" value={value} onChange={e => onChange(e.target.value)} aria-label={typeof label === 'string' ? label : undefined}>
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </Cell>
  );
}

/** Ô nhập OTP 6 số (giả lập: 6 chữ số bất kỳ) */
export function OtpInput({ value, onChange }: { value: string; onChange(v: string): void }) {
  return (
    <input className="form-input otp-input" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="••••••"
      aria-label="Mã OTP" value={value} onChange={e => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))} />
  );
}

/** Sheet xác thực OTP chung */
export function OtpSheet({ title, intro, doneLabel = 'Xác nhận', onCancel, onSubmit, children }: {
  title: string; intro: ReactNode; doneLabel?: string; onCancel(): void; onSubmit(otp: string): void; children?: ReactNode;
}) {
  const [otp, setOtp] = useState('');
  const [sent, setSent] = useState(false);
  return (
    <Sheet title={title} half onCancel={onCancel} onDone={() => onSubmit(otp)} doneLabel={doneLabel} doneDisabled={otp.length !== 6}>
      <div className="callout blue"><div>{intro}</div></div>
      {children}
      <div className="section">
        <div className="section-h"><span>Mã OTP</span>
          <button type="button" className="btn sm tinted" onClick={() => setSent(true)}>{sent ? 'Gửi lại mã' : 'Gửi mã OTP'}</button>
        </div>
        <OtpInput value={otp} onChange={setOtp} />
        <div className="section-f">{sent ? 'Đã gửi mã tới SĐT đăng ký (giả lập: nhập 6 chữ số bất kỳ).' : 'OTP giả lập: nhập 6 chữ số bất kỳ.'}</div>
      </div>
      <div style={{ padding: '0 16px' }}>
        <button className="btn primary" disabled={otp.length !== 6} onClick={() => onSubmit(otp)}>{doneLabel}</button>
      </div>
    </Sheet>
  );
}
