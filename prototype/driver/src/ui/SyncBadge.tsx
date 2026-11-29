import { useNavigate } from 'react-router-dom';
import { Cloud, CloudOff, RefreshCw } from 'lucide-react';
import { useNet } from '../net';

/** Trạng thái đồng bộ luôn nhìn thấy: đã lưu trên máy / đang gửi / đã đồng bộ */
export function SyncBadge() {
  const { sync, pending } = useNet();
  const nav = useNavigate();
  const label = sync === 'offline' ? (pending.length ? `${pending.length} lưu trên máy` : 'Ngoại tuyến') : sync === 'sending' ? 'Đang gửi' : 'Đã đồng bộ';
  return (
    <button type="button" className={`sync-ind ${sync}`} onClick={() => nav('/me')} aria-label={`Trạng thái đồng bộ: ${label}`}>
      {sync === 'offline' ? <CloudOff size={15} /> : sync === 'sending' ? <RefreshCw size={14} className="spin" /> : <Cloud size={15} />}
      {label}
    </button>
  );
}
