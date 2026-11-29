// Tôi: hồ sơ, chứng chỉ (BR-NS-51), giấy tờ xe, giao diện, giả lập mất mạng, hàng đợi đồng bộ, đặt lại demo
import { useState } from 'react';
import { BadgeCheck, CloudOff, ExternalLink, FileBadge, IdCard, Monitor, Moon, RotateCcw, Sun, Truck, WifiOff } from 'lucide-react';
import { byId, daysBetween, fmtDate, fmtTime, nowISO } from '@shared';
import { useStore } from '../store';
import { useNet } from '../net';
import { Alert, Cell, Page, Pill, Section, Segmented, Switch } from '../ui/ios';
import { me, myTrips, stageOf } from '../lib';

type Theme = 'auto' | 'light' | 'dark';

function expiryPill(iso: string) {
  const d = daysBetween(nowISO(), iso);
  if (d < 0) return <Pill tone="red">Hết hạn</Pill>;
  if (d <= 30) return <Pill tone="orange">Còn {d} ngày</Pill>;
  return <Pill tone="green">Còn hạn</Pill>;
}

export default function Me() {
  const { state, reset } = useStore();
  const net = useNet();
  const [theme, setTheme] = useState<Theme>(() => (document.documentElement.dataset.theme as Theme) ?? 'auto');
  const [confirmReset, setConfirmReset] = useState(false);
  const d = me(state);
  const user = byId(state.users, d.userId)!;
  const current = myTrips(state).find(t => ['Đang giao', 'Chờ khởi hành', 'Đang xuất', 'Đã nhận'].includes(stageOf(state, t))) ?? myTrips(state).find(t => stageOf(state, t) === 'Chờ nhận');
  const v = current ? byId(state.vehicles, current.vehicleId) : undefined;
  const pendingNotes = net.pending.map(id => byId(state.deliveries, id)!).filter(Boolean);
  const backoffice = location.port === '5180' ? 'http://localhost:5181/' : '/';

  const applyTheme = (t: Theme) => {
    setTheme(t);
    if (t === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
    try { localStorage.setItem('vibeerp-driver-theme', t); } catch { /* bỏ qua */ }
  };

  return (
    <Page title="Tôi" tabs>
      <div className="section">
        <div className="group" style={{ padding: 16, display: 'flex', gap: 14, alignItems: 'center' }}>
          <span className="avatar xl">{d.name.split(' ').slice(-2).map(x => x[0]).join('')}</span>
          <div>
            <div style={{ fontSize: 20, fontWeight: 600 }}>{d.name}</div>
            <div className="muted" style={{ fontSize: 15 }}>{user.title} · {d.code}</div>
            <div className="row" style={{ marginTop: 6 }}><Pill tone={d.onShift ? 'green' : 'gray'}>{d.onShift ? 'Đang trong ca' : 'Ngoài ca'}</Pill><span className="muted" style={{ fontSize: 14 }}>{d.phone}</span></div>
          </div>
        </div>
      </div>

      <Section header="Chứng chỉ bắt buộc" footer="Chứng chỉ hết hạn thì điều độ không gán chuyến được – chặn cứng, không ai bỏ qua (LX-R4). Gia hạn trước khi hết hạn.">
        {d.certs.map(c => <Cell key={c.name} icon={<IdCard size={16} />} iconBg="var(--indigo)" title={c.name} sub={`Hết hạn ${fmtDate(c.expires)}`}>{expiryPill(c.expires)}</Cell>)}
      </Section>

      {v && (
        <Section header={`Xe đang chạy · ${v.plate}`} footer={`${v.model} · ${v.compartments.length} ngăn, tổng ${v.compartments.reduce((a, c) => a + c.capacity, 0).toLocaleString('vi-VN')} L`}>
          {v.docs.map(x => <Cell key={x.name} icon={x.name.includes('Kiểm định') ? <BadgeCheck size={16} /> : x.name.includes('GP') ? <FileBadge size={16} /> : <Truck size={16} />} iconBg="var(--teal)" title={x.name} sub={`Hết hạn ${fmtDate(x.expires)}`}>{expiryPill(x.expires)}</Cell>)}
        </Section>
      )}

      <Section header="Kết nối & đồng bộ" footer="Mất mạng vẫn giao hàng bình thường: phiếu giao nhận lưu trên máy và tự đồng bộ khi có sóng (GN-R1, BR-UX-05).">
        <Cell icon={<WifiOff size={16} />} iconBg="var(--orange)" title="Giả lập mất mạng"><Switch on={net.simulatedOffline} onChange={net.setSimulatedOffline} label="Giả lập mất mạng" /></Cell>
        <Cell title="Trạng thái" value={net.sync === 'offline' ? 'Ngoại tuyến' : net.sync === 'sending' ? 'Đang gửi…' : 'Đã đồng bộ'} />
        <Cell title="Lần đồng bộ gần nhất" value={net.lastSync ? fmtTime(net.lastSync) : '—'} />
        {pendingNotes.length === 0
          ? <Cell title="Hàng đợi" value="Trống" />
          : pendingNotes.map(g => <Cell key={g.id} icon={<CloudOff size={16} />} iconBg="var(--orange)" title={<span className="mono">{g.no}</span>} sub={`Ký lúc ${fmtTime(g.deviceSignedAt)} · lưu trên máy`} />)}
      </Section>

      <Section header="Giao diện">
        <div style={{ padding: 12 }}>
          <Segmented inset value={theme} onChange={applyTheme} options={[
            { key: 'auto', label: <span className="row" style={{ justifyContent: 'center', gap: 5 }}><Monitor size={15} />Tự động</span> },
            { key: 'light', label: <span className="row" style={{ justifyContent: 'center', gap: 5 }}><Sun size={15} />Sáng</span> },
            { key: 'dark', label: <span className="row" style={{ justifyContent: 'center', gap: 5 }}><Moon size={15} />Tối</span> },
          ]} />
        </div>
      </Section>

      <Section header="Demo" footer="Dữ liệu dùng chung với backoffice khi mở qua địa chỉ /driver/ của backoffice (cùng origin).">
        <Cell href={backoffice} icon={<ExternalLink size={16} />} iconBg="var(--gray)" title={<span style={{ color: 'var(--blue)' }}>Mở backoffice</span>} />
        <Cell onClick={() => setConfirmReset(true)} icon={<RotateCcw size={16} />} iconBg="var(--red)" title={<span style={{ color: 'var(--red)' }}>Đặt lại dữ liệu demo</span>} />
      </Section>

      {confirmReset && (
        <Alert title="Đặt lại dữ liệu demo?" message="Toàn bộ thao tác sẽ mất, đồng hồ về 09:20 ngày 26/11/2026." onClose={() => setConfirmReset(false)}
          actions={[{ label: 'Hủy', style: 'cancel' }, { label: 'Đặt lại', style: 'destructive', onPress: reset }]} />
      )}
    </Page>
  );
}
