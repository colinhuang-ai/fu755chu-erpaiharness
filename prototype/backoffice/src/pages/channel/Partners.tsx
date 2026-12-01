// ST-10 – Danh sách Sales thị trường: hàng chờ xét duyệt hồ sơ, cảnh báo trùng (ST-R1), hạng, chính sách, đổi tài khoản.
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Landmark, ShieldAlert, UserCheck, UsersRound } from 'lucide-react';
import { fmtDate, fmtDateTime, vnd } from '@shared';
import { useStore } from '../../store';
import { bo } from '../../api';
import { useSession } from '../../session';
import { PageHead } from '../../ui/PageHead';
import { Button, Callout, Card, Empty, Field, Modal, Pill, ReasonDialog, Seg } from '../../ui/kit';
import { HistoryTimeline, UserChip } from '../../ui/domain';
import { useChannel, type Partner, type PartnerDetail, type Policy } from './channelApi';
import './channel.css';

type Filter = 'queue' | 'active' | 'all';
const QUEUE = ['Đã đăng ký', 'Chờ xét duyệt', 'Bổ sung hồ sơ', 'Chờ ký hợp đồng'];
const TIERS = ['Đồng', 'Bạc', 'Vàng'];

export default function Partners() {
  const { id } = useParams();
  const nav = useNavigate();
  const [filter, setFilter] = useState<Filter>('all');
  const { data, error } = useChannel<Partner[]>('/channel/partners');
  const all = data ?? [];
  const list = all.filter(p => filter === 'all' || (filter === 'queue' ? QUEUE.includes(p.status) : p.status === 'Hoạt động'));
  const sel = id ?? list[0]?.id;
  const queue = all.filter(p => p.status === 'Chờ xét duyệt').length;
  return (
    <div className="content">
      <PageHead scr="ST-10" title="Sales thị trường" sub="Cộng tác viên bên ngoài: hồ sơ, xét duyệt, hạng và chính sách hoa hồng (mục 4)"
        actions={<Seg<Filter> options={[{ key: 'all', label: 'Tất cả' }, { key: 'queue', label: `Chờ xử lý${queue ? ` (${queue})` : ''}` }, { key: 'active', label: 'Hoạt động' }]} value={filter} onChange={setFilter} />} />
      {error && <Callout kind="danger" title="Không tải được danh sách">{error}</Callout>}
      <div className="ch-layout">
        <div>
          {data && list.length === 0 && <Card><Empty icon={<UsersRound size={28} />} title="Không có Sales nào" /></Card>}
          {list.map(p => (
            <div key={p.id} className={`ch-item${p.id === sel ? ' on' : ''}`} onClick={() => nav(`/channel/partners/${p.id}`)}>
              <div className="row between"><b className="mono small">{p.code}</b><Pill status={p.status} size="sm" /></div>
              <div className="strong small mt4">{p.name}</div>
              <div className="xs muted mt4">{p.kind} · {p.region ?? '—'} · hạng {p.tier}{p.policy ? ` · ${p.policy.code}` : ''}</div>
              {p.pendingBank && <div className="xs warn-text mt4">Chờ duyệt đổi tài khoản nhận tiền</div>}
            </div>
          ))}
        </div>
        <div>{sel ? <PartnerPanel key={sel} id={sel} /> : null}</div>
      </div>
    </div>
  );
}

function PartnerPanel({ id }: { id: string }) {
  const { act } = useStore();
  const { user, can } = useSession();
  const { data: p } = useChannel<PartnerDetail>(`/channel/partners/${id}`);
  const { data: policies } = useChannel<Policy[]>('/channel/policies');
  const [dlg, setDlg] = useState<'' | 'approve' | 'more' | 'reject' | 'suspend' | 'terminate' | 'assign' | 'bankNo'>('');
  if (!p) return <Card><div className="muted small">Đang tải…</div></Card>;
  const isQLK = user.role === 'QLK';
  const manage = can('channel.manage');
  const reviewable = p.status === 'Chờ xét duyệt'; // ST-R2: chỉ xét hồ sơ Sales đã nộp
  const blocked = p.flags.some(f => f.level === 'block');
  const post = (path: string, body: object, msg: string) => { setDlg(''); return act(() => bo.post(`/channel/partners/${p.id}${path}`, body), msg); };
  const active = (policies ?? []).filter(x => x.status === 'Hiệu lực');

  return (
    <div className="col gap16">
      <Card title={<div><div className="row gap8 wrap"><b className="mono">{p.code}</b><Pill status={p.status} /><Pill tone="gray" size="sm">{p.kind}</Pill></div>
        <div className="strong mt4">{p.name}</div></div>}
        actions={<div className="btn-group">
          {isQLK && reviewable && <>
            <Button variant="primary" icon={<UserCheck size={15} />} disabled={blocked || p.missing.length > 0} onClick={() => setDlg('approve')}>Duyệt hồ sơ</Button>
            <Button onClick={() => setDlg('more')}>Yêu cầu bổ sung</Button>
            <Button variant="danger-ghost" onClick={() => setDlg('reject')}>Từ chối</Button>
          </>}
          {manage && p.status === 'Hoạt động' && <Button onClick={() => setDlg('suspend')}>Tạm ngưng</Button>}
          {manage && p.status === 'Tạm ngưng' && <Button onClick={() => post('/reactivate', { note: 'Mở lại' }, 'Đã mở lại tài khoản Sales')}>Mở lại</Button>}
          {manage && ['Hoạt động', 'Tạm ngưng'].includes(p.status) && <Button variant="danger-ghost" onClick={() => setDlg('terminate')}>Chấm dứt</Button>}
        </div>}>
        <dl className="kv">
          <dt>CCCD / GPKD</dt><dd className="mono">{p.idNo ?? '—'}</dd>
          <dt>Mã số thuế</dt><dd className="mono">{p.taxCode ?? '—'}</dd>
          <dt>SĐT · email</dt><dd>{p.phone} · {p.email ?? '—'}</dd>
          <dt>Khu vực</dt><dd>{p.region ?? '—'}</dd>
          <dt>Tài khoản nhận tiền</dt><dd>{p.bankAccount ? <><span className="mono">{p.bankAccount}</span> · {p.bankName}</> : '—'}</dd>
          <dt>Hạng · chính sách</dt><dd className="row gap8 wrap">{p.tier} · {p.policy ? <span><b className="mono">{p.policy.code}</b> {p.policy.name} (cách {p.policy.method})</span> : <span className="muted">chưa gán</span>}
            {isQLK && p.status === 'Hoạt động' && <Button size="sm" variant="ghost" onClick={() => setDlg('assign')}>Đổi</Button>}</dd>
          <dt>Hợp đồng cộng tác</dt><dd>{p.contractSignedAt ? `${p.contractVersion} · ký ${fmtDateTime(p.contractSignedAt)}` : <span className="muted">chưa ký</span>}</dd>
          <dt>Mã giới thiệu</dt><dd className="mono">{p.referralCode ?? '—'}</dd>
          <dt>Quản lý kênh</dt><dd><UserChip id={p.managerId} /></dd>
          <dt>Cam kết</dt><dd className="small">{p.notEmployee ? '✓ không phải nhân viên' : '✗ chưa cam kết không phải nhân viên'} · {p.dataConsent ? '✓ đồng ý xử lý dữ liệu' : '✗ chưa đồng ý dữ liệu'} · {p.kycPhotos ? '✓ ảnh giấy tờ' : '✗ thiếu ảnh giấy tờ'}</dd>
          {p.relatedTaxCodes.length > 0 && <><dt>MST người liên quan</dt><dd className="mono small">{p.relatedTaxCodes.join(', ')}</dd></>}
          {p.receivable > 0 && <><dt>Phải thu Sales</dt><dd className="danger-text strong">{vnd(p.receivable)} (thu hồi sau chấm dứt – TK 1388)</dd></>}
          {p.suspendReason && <><dt>Lý do tạm ngưng</dt><dd>{p.suspendReason}</dd></>}
          {p.reviewNote && <><dt>Ghi chú xét duyệt</dt><dd>{p.reviewNote}</dd></>}
        </dl>
      </Card>

      {p.flags.length > 0 && (
        <Callout kind={blocked ? 'danger' : 'warn'} title="Kiểm tra trùng (ST-R1)">
          <ul>{p.flags.map((f, i) => <li key={i}>{f.text}</li>)}</ul>
        </Callout>
      )}
      {reviewable && p.missing.length > 0 && (
        <Callout kind="warn" title="Hồ sơ còn thiếu (mục 4.1)"><ul>{p.missing.map(m => <li key={m}>{m}</li>)}</ul></Callout>
      )}
      {reviewable && !blocked && p.missing.length === 0 && <Callout kind="ok" title="Hồ sơ đủ, không trùng nhân viên hay Sales khác">Duyệt xong Sales chuyển sang Chờ ký hợp đồng (ST-R2, ST-R3).</Callout>}

      {p.pendingBank && (
        <Card title="Yêu cầu đổi tài khoản nhận hoa hồng" icon={<Landmark size={16} />}
          actions={isQLK && <div className="btn-group">
            <Button variant="primary" onClick={() => post('/bank', { approve: true }, 'Đã duyệt đổi tài khoản')}>Duyệt</Button>
            <Button variant="danger-ghost" onClick={() => setDlg('bankNo')}>Từ chối</Button></div>}>
          <div className="small">Tài khoản mới <b className="mono">{p.pendingBank.account}</b> · {p.pendingBank.name} · yêu cầu {fmtDateTime(p.pendingBank.requestedAt)}</div>
          <div className="xs muted mt4">Sau khi đổi, lệnh chi tạm giữ 24 giờ và gọi xác nhận với Sales (BM-R4).</div>
        </Card>
      )}

      <Card title="Nhật ký"><HistoryTimeline history={p.history} /></Card>
      <div className="xs muted">Đăng ký {fmtDate(p.createdAt)}</div>

      {dlg === 'approve' && <ReviewDialog p={p} policies={active} onClose={() => setDlg('')}
        onSubmit={(policyId, tier, note) => post('/review', { action: 'approve', policyId, tier, note }, 'Đã duyệt hồ sơ – chờ Sales ký hợp đồng')} />}
      {dlg === 'more' && <ReasonDialog title="Yêu cầu bổ sung hồ sơ" label="Nội dung cần bổ sung" onClose={() => setDlg('')}
        onSubmit={note => post('/review', { action: 'request_more', note }, 'Đã yêu cầu Sales bổ sung hồ sơ')} />}
      {dlg === 'reject' && <ReasonDialog title="Từ chối hồ sơ Sales" danger onClose={() => setDlg('')}
        onSubmit={note => post('/review', { action: 'reject', note }, 'Đã từ chối hồ sơ')} />}
      {dlg === 'suspend' && <SuspendDialog onClose={() => setDlg('')} onSubmit={(reason, fraud) => post('/suspend', { reason, fraud }, 'Đã tạm ngưng Sales')} />}
      {dlg === 'terminate' && <ReasonDialog title="Chấm dứt hợp đồng cộng tác" sub="Khách đang bảo vệ chuyển về công ty; hoa hồng đủ điều kiện vẫn được chi (ST-R5)." danger confirmText="Chấm dứt" onClose={() => setDlg('')}
        onSubmit={reason => post('/terminate', { reason }, 'Đã chấm dứt hợp đồng Sales')} />}
      {dlg === 'assign' && <ReviewDialog p={p} policies={active} title="Gán hạng và chính sách" onClose={() => setDlg('')}
        onSubmit={(policyId, tier) => post('/assign', { policyId, tier }, 'Đã cập nhật hạng và chính sách')} />}
      {dlg === 'bankNo' && <ReasonDialog title="Từ chối đổi tài khoản" onClose={() => setDlg('')}
        onSubmit={note => post('/bank', { approve: false, note }, 'Đã từ chối đổi tài khoản')} />}
    </div>
  );
}

function ReviewDialog({ p, policies, title = 'Duyệt hồ sơ Sales', onClose, onSubmit }: {
  p: PartnerDetail; policies: Policy[]; title?: string; onClose(): void; onSubmit(policyId: string, tier: string, note: string): void;
}) {
  const [policyId, setPolicyId] = useState(p.policyId ?? policies[0]?.id ?? '');
  const [tier, setTier] = useState(p.tier || 'Đồng');
  const [note, setNote] = useState('');
  return (
    <Modal title={title} sub={`${p.code} · ${p.name}`} onClose={onClose} footer={<>
      <Button onClick={onClose}>Hủy</Button>
      <Button variant="primary" disabled={!policyId} onClick={() => onSubmit(policyId, tier, note)}>Xác nhận</Button></>}>
      <div className="col gap12">
        <Field label="Chính sách hoa hồng" required>
          <select className="select" value={policyId} onChange={e => setPolicyId(e.target.value)}>
            {policies.map(x => <option key={x.id} value={x.id}>{x.code} – {x.name} (cách {x.method})</option>)}
          </select>
        </Field>
        <Field label="Hạng"><select className="select" value={tier} onChange={e => setTier(e.target.value)}>{TIERS.map(t => <option key={t}>{t}</option>)}</select></Field>
        <Field label="Ghi chú"><textarea className="textarea" value={note} onChange={e => setNote(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

function SuspendDialog({ onClose, onSubmit }: { onClose(): void; onSubmit(reason: string, fraud: boolean): void }) {
  const [fraud, setFraud] = useState(false);
  return (
    <ReasonDialog title="Tạm ngưng Sales thị trường" sub="Sales không tạo được báo giá, đơn hay đăng ký khách mới (ST-R4)." confirmText="Tạm ngưng" danger
      onClose={onClose} onSubmit={r => onSubmit(r, fraud)}
      extra={<label className="check"><input type="checkbox" checked={fraud} onChange={e => setFraud(e.target.checked)} />
        <ShieldAlert size={14} aria-hidden="true" />Nghi gian lận – tạm giữ hoa hồng chờ chi</label>} />
  );
}
