// Thông báo cho tài xế (mục 13): lệnh mới, lệnh bị hủy
import { useNavigate } from 'react-router-dom';
import { Bell, BellOff, CircleX, Truck } from 'lucide-react';
import { fmtDateTime, relative } from '@shared';
import { useStore } from '../store';
import { Page } from '../ui/ios';
import { ACTOR } from '../lib';

export const mineNotif = (to: string[]) => to.includes(ACTOR.id) || to.includes('TAIXE');

export default function Notifications() {
  const { state, run } = useStore();
  const nav = useNavigate();
  const list = state.notifications.filter(n => mineNotif(n.to as string[]));
  const unread = list.filter(n => !n.read).length;
  const open = (id: string, link?: string) => {
    run(s => { const n = s.notifications.find(x => x.id === id); if (n) n.read = true; });
    if (link?.startsWith('/trips/')) nav(link);
  };
  return (
    <Page title="Thông báo" tabs sub={unread ? `${unread} chưa đọc` : 'Đã đọc hết'}
      right={unread ? <button type="button" className="back-btn" style={{ padding: '8px 8px' }} onClick={() => run(s => { s.notifications.forEach(n => { if (mineNotif(n.to as string[])) n.read = true; }); })}>Đọc hết</button> : undefined}>
      {list.length === 0 ? <div className="empty"><BellOff size={40} /><div>Chưa có thông báo</div></div> : (
        <div className="section">
          <div className="group">
            {list.map(n => {
              const cancel = n.kind === 'danger';
              return (
                <button key={n.id} type="button" className="cell icon-cell" onClick={() => open(n.id, n.link)}>
                  <span className="sq-icon" style={{ background: cancel ? 'var(--red)' : n.title.includes('mới') ? 'var(--blue)' : 'var(--gray)' }}>{cancel ? <CircleX size={17} /> : n.title.includes('mới') ? <Truck size={17} /> : <Bell size={17} />}</span>
                  <div className="cell-body">
                    <div className="row"><span className="cell-title grow" style={{ fontWeight: n.read ? 400 : 600 }}>{n.title}</span><span className="muted" style={{ fontSize: 13 }} title={fmtDateTime(n.at)}>{relative(n.at)}</span></div>
                    <div className="cell-sub">{n.body}</div>
                  </div>
                  {!n.read && <span style={{ width: 10, height: 10, borderRadius: 5, background: 'var(--blue)', flex: 'none' }} aria-label="Chưa đọc" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </Page>
  );
}
