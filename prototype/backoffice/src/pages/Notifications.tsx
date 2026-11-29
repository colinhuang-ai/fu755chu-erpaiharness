import { useNavigate } from 'react-router-dom';
import { Bell, CheckCheck } from 'lucide-react';
import { fmtDateTime, relative } from '@shared';
import { useStore } from '../store';
import { useSession } from '../session';
import { PageHead } from '../ui/PageHead';
import { Button, Card, Empty, Pill } from '../ui/kit';

const TONE = { info: 'blue', warn: 'amber', danger: 'red', success: 'green' } as const;

export default function Notifications() {
  const { state, run } = useStore();
  const { user } = useSession();
  const nav = useNavigate();
  const mine = state.notifications.filter(n => (n.to as string[]).some(t => t === user.id || t === user.role));
  const unread = mine.filter(n => !n.read).length;
  const markAll = () => run(s => { for (const n of s.notifications) if ((n.to as string[]).some(t => t === user.id || t === user.role)) n.read = true; });
  return (
    <div className="content">
      <PageHead scr="Mục 13" title="Thông báo" sub={`${unread} chưa đọc · thông báo đẩy theo vai trò ${user.title}`}
        actions={<Button icon={<CheckCheck size={15} />} onClick={markAll} disabled={!unread}>Đánh dấu đã đọc</Button>} />
      <Card tight>
        {mine.length === 0 ? <Empty icon={<Bell size={32} />} title="Chưa có thông báo" /> : (
          <table className="t">
            <tbody>
              {mine.map(n => (
                <tr key={n.id} className="click" onClick={() => { run(s => { const x = s.notifications.find(y => y.id === n.id); if (x) x.read = true; }); if (n.link) nav(n.link); }}>
                  <td style={{ width: 8 }}>{!n.read && <span className="dot" style={{ background: 'var(--accent)' }} />}</td>
                  <td style={{ width: 120 }}><Pill tone={TONE[n.kind ?? 'info']} size="sm">{n.title}</Pill></td>
                  <td className={n.read ? 'muted' : ''}>{n.body}</td>
                  <td className="small muted nowrap" title={fmtDateTime(n.at)}>{relative(n.at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
