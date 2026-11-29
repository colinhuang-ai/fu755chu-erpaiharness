// SCR-09 – Lệnh của tôi
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Droplets, Inbox, MapPin, Route as RouteIcon, Truck } from 'lucide-react';
import { fmtDate, nowISO, weekday } from '@shared';
import { useStore } from '../store';
import { Page, Segmented } from '../ui/ios';
import { TripCard } from '../ui/trip';
import { SyncBadge } from '../ui/SyncBadge';
import { bucketOf, me, myTrips, releasesOf, stageOf, type Bucket } from '../lib';

export default function Trips() {
  const { state } = useStore();
  const nav = useNavigate();
  const [tab, setTab] = useState<Bucket>('today');
  const d = me(state);
  const trips = myTrips(state);
  const list = trips.filter(t => bucketOf(t) === tab).sort((a, b) => tab === 'history' ? b.plannedOut.localeCompare(a.plannedOut) : a.plannedOut.localeCompare(b.plannedOut));
  const pending = trips.filter(t => stageOf(state, t) === 'Chờ nhận');
  const active = trips.filter(t => ['Đang giao', 'Chờ khởi hành', 'Đang xuất', 'Đã nhận'].includes(stageOf(state, t)));
  const today = trips.filter(t => bucketOf(t) === 'today' && t.status !== 'Đã hủy');

  // thống kê hôm nay
  let litersDone = 0, stopsDone = 0, stopsAll = 0;
  for (const t of today) for (const r of releasesOf(state, t)) {
    if (r.status === 'Đã hủy') continue;
    stopsAll++;
    if (r.status === 'Đã giao') {
      stopsDone++;
      const g = state.deliveries.find(x => x.releaseId === r.id);
      litersDone += (g?.readings ?? []).reduce((a, x) => a + x.l15, 0);
    }
  }
  const n = nowISO();
  const featured = tab === 'today' ? [...pending, ...active] : [];
  const rest = list.filter(t => !featured.includes(t));
  const initials = d.name.split(' ').slice(-2).map(x => x[0]).join('');

  return (
    <Page title="Lệnh của tôi" tabs sub={`${weekday(n)}, ${fmtDate(n)} · ${d.code}`}
      right={<><SyncBadge /><button type="button" className="icon-btn" onClick={() => nav('/me')} aria-label="Cá nhân"><span className="avatar">{initials}</span></button></>}>
      <div className="stats">
        <div className="stat"><div className="stat-h" style={{ color: 'var(--orange)' }}><Droplets size={15} />Đã giao hôm nay</div><div className="stat-v">{litersDone.toLocaleString('vi-VN')}<small>L15</small></div></div>
        <div className="stat"><div className="stat-h" style={{ color: 'var(--blue)' }}><MapPin size={15} />Điểm giao</div><div className="stat-v">{stopsDone}<small>/ {stopsAll} điểm</small></div></div>
      </div>
      <Segmented value={tab} onChange={setTab} options={[
        { key: 'today', label: `Hôm nay${today.length ? ` (${today.length})` : ''}` },
        { key: 'upcoming', label: 'Sắp tới' },
        { key: 'history', label: 'Lịch sử' },
      ]} />
      {featured.length > 0 && (
        <>
          <div className="section-h" style={{ padding: '0 32px 7px' }}><span>Cần làm ngay</span></div>
          {featured.map(t => <TripCard key={t.id} s={state} t={t} highlight />)}
        </>
      )}
      {rest.length > 0 && (
        <>
          <div className="section-h" style={{ padding: '10px 32px 7px' }}><span>{tab === 'history' ? 'Đã chạy' : tab === 'upcoming' ? 'Đã lên lịch' : 'Khác trong ngày'}</span><span>{rest.length} chuyến</span></div>
          {rest.map(t => <TripCard key={t.id} s={state} t={t} />)}
        </>
      )}
      {list.length === 0 && featured.length === 0 && (
        <div className="empty">{tab === 'upcoming' ? <RouteIcon size={40} /> : tab === 'history' ? <Inbox size={40} /> : <Truck size={40} />}<div>{tab === 'upcoming' ? 'Chưa có lệnh cho các ngày tới' : tab === 'history' ? 'Chưa có chuyến nào' : 'Hôm nay chưa có lệnh'}</div></div>
      )}
    </Page>
  );
}
