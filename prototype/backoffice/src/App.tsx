import { useState } from 'react';
import { HashRouter, Navigate, NavLink, Route, Routes, useNavigate } from 'react-router-dom';
import {
  Bell, BookOpenText, ClipboardCheck, Clock3, FastForward, FileText, Gauge, Landmark, LayoutList, Map, Menu, Moon,
  RefreshCcw, RotateCcw, Sun, Truck, Users, Warehouse as WarehouseIcon, ScrollText, ChevronDown, Smartphone, Monitor,
} from 'lucide-react';
import {
  activePeriod, advanceClock, fmtDate, fmtTime, nowISO, runBankSync, setClockTo, upcomingPeriod, weekday, ROLE_LABEL, canApprove, at,
} from '@shared';
import { StoreProvider, useStore } from './store';
import { HOME, SessionProvider, useSession, type Perm } from './session';
import { GlobalOverlays, usePopover } from './ui/kit';
import { initials } from './ui/domain';

import SalesList from './pages/sales/SalesList';
import QuoteNew from './pages/sales/QuoteNew';
import QuoteDetail from './pages/sales/QuoteDetail';
import OrderNew from './pages/sales/OrderNew';
import OrderDetail from './pages/sales/OrderDetail';
import Approvals from './pages/sales/Approvals';
import Debts from './pages/sales/Debts';
import Pipeline from './pages/sales/Pipeline';
import Dispatch from './pages/ops/Dispatch';
import Tracking from './pages/ops/Tracking';
import Warehouse from './pages/ops/Warehouse';
import Claims from './pages/ops/Claims';
import Invoices from './pages/acc/Invoices';
import Bank from './pages/acc/Bank';
import Journal from './pages/acc/Journal';
import Notifications from './pages/Notifications';

interface NavItem { to: string; label: string; icon: React.ReactNode; scr?: string; perm?: Perm; perms?: Perm[]; count?: number }

function Sidebar({ open, onNavigate }: { open: boolean; onNavigate(): void }) {
  const { state } = useStore();
  const { user, can } = useSession();
  const pendingApprovals = state.approvals.filter(a => canApprove(user.role, user.id, a)).length;
  const draftInv = state.invoices.filter(i => ['Nháp', 'Lỗi phát hành'].includes(i.status)).length;
  const bankQueue = state.bankTxns.filter(t => ['Mới', 'Gợi ý', 'Chưa xác định'].includes(t.status)).length;
  const toDispatch = state.orders.filter(o => o.status === 'Đã duyệt').length + state.releases.filter(r => r.status === 'Mới').length;
  const exportQueue = state.releases.filter(r => ['Tài xế đã nhận', 'Đang xuất'].includes(r.status) || (!r.tripId && r.status === 'Mới')).length;
  const openClaims = state.lossReports.filter(l => l.status !== 'Đóng').length;

  const groups: { label: string; items: NavItem[] }[] = [
    { label: 'Kinh doanh', items: [
      { to: '/pipeline', label: 'Pipeline đơn hàng', icon: <Gauge size={16} />, scr: '14', perm: 'pipeline.view' },
      { to: '/sales', label: 'Báo giá & đơn hàng', icon: <LayoutList size={16} />, scr: '01', perms: ['sales.edit', 'sales.approve', 'dispatch', 'invoice.issue', 'cash.allocate'] },
      { to: '/approvals', label: 'Hộp duyệt', icon: <ClipboardCheck size={16} />, scr: '05', perm: 'sales.approve', count: pendingApprovals },
      { to: '/debts', label: 'Công nợ khách', icon: <Users size={16} />, scr: '13', perm: 'debt.view' },
    ] },
    { label: 'Kho & vận tải', items: [
      { to: '/dispatch', label: 'Bảng điều độ', icon: <Truck size={16} />, scr: '06', perm: 'dispatch', count: toDispatch },
      { to: '/tracking', label: 'Theo dõi chuyến', icon: <Map size={16} />, scr: '07', perm: 'tracking.view' },
      { to: '/warehouse', label: 'Xuất kho', icon: <WarehouseIcon size={16} />, scr: '08', perm: 'warehouse.export', count: exportQueue },
      { to: '/claims', label: 'Biên bản hao hụt / KN', icon: <ScrollText size={16} />, scr: '10', perms: ['loss.handle', 'claim.handle'], count: openClaims },
    ] },
    { label: 'Kế toán', items: [
      { to: '/invoices', label: 'Hóa đơn chờ phát hành', icon: <FileText size={16} />, scr: '11', perm: 'invoice.issue', count: draftInv },
      { to: '/bank', label: 'Khớp sao kê & thu tiền', icon: <Landmark size={16} />, scr: '12', perms: ['cash.allocate', 'cash.receipt'], count: bankQueue },
      { to: '/journal', label: 'Bút toán tự động', icon: <BookOpenText size={16} />, perm: 'journal.view' },
    ] },
  ];
  return (
    <aside className={`sidebar${open ? ' open' : ''}`}>
      <div className="brand"><div className="brand-mark">V</div><div><b>VibeERP Xăng dầu</b><span>Bán buôn · SPEC-BH-10</span></div></div>
      <nav className="nav">
        {groups.map(g => {
          const items = g.items.filter(i => (i.perm ? can(i.perm) : true) && (i.perms ? i.perms.some(can) : true));
          if (!items.length) return null;
          return (
            <div key={g.label}>
              <div className="nav-group">{g.label}</div>
              {items.map(i => (
                <NavLink key={i.to} to={i.to} onClick={onNavigate}>
                  {i.icon}<span>{i.label}</span>
                  {i.count ? <span className="count">{i.count}</span> : i.scr && <span className="scr">SCR-{i.scr}</span>}
                </NavLink>
              ))}
            </div>
          );
        })}
        <div className="nav-group">Chung</div>
        <NavLink to="/notifications" onClick={onNavigate}><Bell size={16} /><span>Thông báo</span></NavLink>
      </nav>
      <div className="sidebar-foot">Bản prototype · dữ liệu mẫu<br />Đăng nhập: {user.name}</div>
    </aside>
  );
}

function ClockChip() {
  const { state, tick } = useStore();
  void tick;
  const p = activePeriod(state);
  const next = upcomingPeriod(state);
  const n = nowISO();
  return (
    <div className="row gap8 hide-sm">
      <div className="clock"><Clock3 size={14} /><span>{weekday(n)} {fmtDate(n)}</span><b>{fmtTime(n)}</b></div>
      <span className="period-chip" title="Kỳ giá điều hành đang hiệu lực">{p.code}</span>
      {next && <span className="period-chip next" title="Kỳ giá kế tiếp">{next.code} từ {fmtTime(next.effectiveFrom)}</span>}
    </div>
  );
}

function SimMenu() {
  const { run, reset, toast } = useStore();
  const pop = usePopover();
  const jump = (mins: number) => { advanceClock(mins); toast(`Đã tua đồng hồ +${mins} phút`, 'info'); pop.setOpen(false); };
  return (
    <div className="search" ref={pop.ref} style={{ position: 'relative' }}>
      <button className="btn sm" onClick={() => pop.setOpen(!pop.open)}><FastForward size={14} />Mô phỏng<ChevronDown size={14} /></button>
      {pop.open && (
        <div className="popover" style={{ width: 300 }}>
          <div className="menu-label">Đồng hồ giả lập</div>
          <button className="menu-item" onClick={() => jump(30)}><FastForward size={15} />Tua +30 phút</button>
          <button className="menu-item" onClick={() => jump(120)}><FastForward size={15} />Tua +2 giờ</button>
          <button className="menu-item" onClick={() => { setClockTo(at(0, '15:00')); toast('Đã tua đến 15:00 – kỳ giá KG-2611-04 sẽ có hiệu lực', 'info'); pop.setOpen(false); }}><Clock3 size={15} />Tua đến 15:00 (đổi kỳ giá, AC-05/06)</button>
          <div className="menu-sep" />
          <div className="menu-label">Hệ thống</div>
          <button className="menu-item" onClick={() => {
            const r = run(s => runBankSync(s));
            if (r) toast(r.length ? `Đồng bộ sao kê: ${r.length} giao dịch mới, ${r.filter(x => x.txn.status === 'Đã hạch toán').length} tự khớp` : 'Không có giao dịch mới', 'info');
            pop.setOpen(false);
          }}><RefreshCcw size={15} />Đồng bộ sao kê ngân hàng</button>
          <a className="menu-item" href="/driver/" target="_blank" rel="noreferrer"><Smartphone size={15} />Mở app tài xế</a>
          <div className="menu-sep" />
          <button className="menu-item danger-text" onClick={() => { if (confirm('Đặt lại toàn bộ dữ liệu demo về ban đầu?')) reset(); pop.setOpen(false); }}><RotateCcw size={15} />Đặt lại dữ liệu demo</button>
        </div>
      )}
    </div>
  );
}

function UserMenu() {
  const { state } = useStore();
  const { user, setUserId } = useSession();
  const nav = useNavigate();
  const pop = usePopover();
  const staff = state.users.filter(u => u.role !== 'TAIXE');
  return (
    <div ref={pop.ref} style={{ position: 'relative' }}>
      <button className="btn ghost" style={{ height: 40 }} onClick={() => pop.setOpen(!pop.open)}>
        <span className="avatar">{initials(user.name)}</span>
        <span style={{ textAlign: 'left', lineHeight: 1.2 }} className="hide-sm"><span style={{ display: 'block', fontSize: 13 }}>{user.name}</span><span className="xs muted">{ROLE_LABEL[user.role]}</span></span>
        <ChevronDown size={14} />
      </button>
      {pop.open && (
        <div className="popover" style={{ width: 300, maxHeight: 460, overflow: 'auto' }}>
          <div className="menu-label">Đăng nhập demo với vai trò</div>
          {staff.map(u => (
            <button key={u.id} className={`menu-item${u.id === user.id ? ' on' : ''}`} onClick={() => { setUserId(u.id); pop.setOpen(false); nav(HOME[u.role]); }}>
              <span className="avatar">{initials(u.name)}</span>
              <span className="grow"><span style={{ display: 'block' }}>{u.name}</span><span className="xs muted">{u.title}</span></span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function ThemeToggle() {
  const [theme, setTheme] = useState<string>(() => document.documentElement.dataset.theme ?? 'auto');
  const next = theme === 'auto' ? 'light' : theme === 'light' ? 'dark' : 'auto';
  const apply = () => {
    if (next === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = next;
    try { localStorage.setItem('vibeerp-theme', next); } catch { /* bỏ qua */ }
    setTheme(next);
  };
  return <button className="btn ghost icon" onClick={apply} title={`Giao diện: ${theme === 'auto' ? 'tự động' : theme === 'light' ? 'sáng' : 'tối'}`}>{theme === 'dark' ? <Moon size={16} /> : theme === 'light' ? <Sun size={16} /> : <Monitor size={16} />}</button>;
}

function Bellbutton() {
  const { state } = useStore();
  const { user } = useSession();
  const nav = useNavigate();
  const mine = state.notifications.filter(n => (n.to as string[]).some(t => t === user.id || t === user.role) && !n.read);
  return (
    <button className="btn ghost icon" style={{ position: 'relative' }} onClick={() => nav('/notifications')} title="Thông báo">
      <Bell size={17} />
      {mine.length > 0 && <span style={{ position: 'absolute', top: 2, right: 2, background: '#e8590c', color: '#fff', borderRadius: 99, fontSize: 10, fontWeight: 700, minWidth: 16, height: 16, display: 'grid', placeItems: 'center', padding: '0 4px' }}>{mine.length}</span>}
    </button>
  );
}

function Shell() {
  const { user } = useSession();
  const [open, setOpen] = useState(false);
  return (
    <div className="shell">
      <Sidebar open={open} onNavigate={() => setOpen(false)} />
      <div className="main">
        <header className="topbar">
          <button className="btn ghost icon show-sm" onClick={() => setOpen(!open)} aria-label="Menu"><Menu size={18} /></button>
          <ClockChip />
          <div className="grow" />
          <SimMenu />
          <ThemeToggle />
          <Bellbutton />
          <UserMenu />
        </header>
        <Routes>
          <Route path="/" element={<Navigate to={HOME[user.role]} replace />} />
          <Route path="/pipeline" element={<Pipeline />} />
          <Route path="/sales" element={<SalesList />} />
          <Route path="/quotes/new" element={<QuoteNew />} />
          <Route path="/quotes/:id" element={<QuoteDetail />} />
          <Route path="/orders/new" element={<OrderNew />} />
          <Route path="/orders/:id" element={<OrderDetail />} />
          <Route path="/approvals" element={<Approvals />} />
          <Route path="/debts" element={<Debts />} />
          <Route path="/debts/:id" element={<Debts />} />
          <Route path="/dispatch" element={<Dispatch />} />
          <Route path="/tracking" element={<Tracking />} />
          <Route path="/warehouse" element={<Warehouse />} />
          <Route path="/warehouse/:id" element={<Warehouse />} />
          <Route path="/claims" element={<Claims />} />
          <Route path="/claims/:id" element={<Claims />} />
          <Route path="/invoices" element={<Invoices />} />
          <Route path="/bank" element={<Bank />} />
          <Route path="/journal" element={<Journal />} />
          <Route path="/notifications" element={<Notifications />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </div>
      <GlobalOverlays />
    </div>
  );
}

export default function App() {
  return (
    <StoreProvider>
      <SessionProvider>
        <HashRouter><Shell /></HashRouter>
      </SessionProvider>
    </StoreProvider>
  );
}
