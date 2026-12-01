import { useState, type ReactNode } from 'react';
import { HashRouter, Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell, BookOpenText, Check, ChevronRight, ChevronsUpDown, ClipboardCheck, Clock3, FastForward, FileText, Gauge, Landmark,
  LayoutList, Map, Moon, PanelLeft, RefreshCcw, RotateCcw, ScrollText, Smartphone, Monitor, Sun, Truck, Users,
  Warehouse as WarehouseIcon, ChevronDown,
} from 'lucide-react';
import {
  activePeriod, fmtDate, fmtTime, nowISO, upcomingPeriod, weekday, ROLE_LABEL, canApprove, at,
} from '@shared';
import { StoreProvider, useStore } from './store';
import { bo } from './api';
import { HOME, SessionProvider, useSession, type Perm } from './session';
import { GlobalOverlays, usePopover } from './ui/kit';
import { initials } from './ui/domain';
import { AssistantButton, AssistantFab, AssistantPanel } from './ui/Assistant';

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

interface NavItem { to: string; label: string; icon: ReactNode; scr?: string; perm?: Perm; perms?: Perm[]; count?: number }
interface NavGroup { label: string; items: NavItem[] }

const ICON = { size: 16, 'aria-hidden': true } as const;

function useNavGroups(): NavGroup[] {
  const { state } = useStore();
  const { user } = useSession();
  const pendingApprovals = state.approvals.filter(a => canApprove(user.role, user.id, a)).length;
  const draftInv = state.invoices.filter(i => ['Nháp', 'Lỗi phát hành'].includes(i.status)).length;
  const bankQueue = state.bankTxns.filter(t => ['Mới', 'Gợi ý', 'Chưa xác định'].includes(t.status)).length;
  const toDispatch = state.orders.filter(o => o.status === 'Đã duyệt').length + state.releases.filter(r => r.status === 'Mới').length;
  const exportQueue = state.releases.filter(r => ['Tài xế đã nhận', 'Đang xuất'].includes(r.status) || (!r.tripId && r.status === 'Mới')).length;
  const openClaims = state.lossReports.filter(l => l.status !== 'Đóng').length;
  return [
    { label: 'Kinh doanh', items: [
      { to: '/pipeline', label: 'Pipeline đơn hàng', icon: <Gauge {...ICON} />, scr: '14', perm: 'pipeline.view' },
      { to: '/sales', label: 'Báo giá & đơn hàng', icon: <LayoutList {...ICON} />, scr: '01', perms: ['sales.edit', 'sales.approve', 'dispatch', 'invoice.issue', 'cash.allocate'] },
      { to: '/approvals', label: 'Hộp duyệt', icon: <ClipboardCheck {...ICON} />, scr: '05', perm: 'sales.approve', count: pendingApprovals },
      { to: '/debts', label: 'Công nợ khách', icon: <Users {...ICON} />, scr: '13', perm: 'debt.view' },
    ] },
    { label: 'Kho & vận tải', items: [
      { to: '/dispatch', label: 'Bảng điều độ', icon: <Truck {...ICON} />, scr: '06', perm: 'dispatch', count: toDispatch },
      { to: '/tracking', label: 'Theo dõi chuyến', icon: <Map {...ICON} />, scr: '07', perm: 'tracking.view' },
      { to: '/warehouse', label: 'Xuất kho', icon: <WarehouseIcon {...ICON} />, scr: '08', perm: 'warehouse.export', count: exportQueue },
      { to: '/claims', label: 'Hao hụt & khiếu nại', icon: <ScrollText {...ICON} />, scr: '10', perms: ['loss.handle', 'claim.handle'], count: openClaims },
    ] },
    { label: 'Kế toán', items: [
      { to: '/invoices', label: 'Hóa đơn chờ phát hành', icon: <FileText {...ICON} />, scr: '11', perm: 'invoice.issue', count: draftInv },
      { to: '/bank', label: 'Khớp sao kê & thu tiền', icon: <Landmark {...ICON} />, scr: '12', perms: ['cash.allocate', 'cash.receipt'], count: bankQueue },
      { to: '/journal', label: 'Bút toán tự động', icon: <BookOpenText {...ICON} />, perm: 'journal.view' },
    ] },
  ];
}

/** Tên nhóm / trang cho breadcrumb trên topbar */
const EXTRA_CRUMBS: { prefix: string; group: string; label: string }[] = [
  { prefix: '/quotes/new', group: 'Kinh doanh', label: 'Tạo báo giá' },
  { prefix: '/quotes/', group: 'Kinh doanh', label: 'Chi tiết báo giá' },
  { prefix: '/orders/new', group: 'Kinh doanh', label: 'Tạo đơn hàng' },
  { prefix: '/orders/', group: 'Kinh doanh', label: 'Chi tiết đơn hàng' },
  { prefix: '/notifications', group: 'Chung', label: 'Thông báo' },
];
function useCrumb(groups: NavGroup[]) {
  const { pathname } = useLocation();
  for (const e of EXTRA_CRUMBS) if (pathname.startsWith(e.prefix)) return e;
  for (const g of groups) for (const i of g.items) if (pathname === i.to || pathname.startsWith(i.to + '/')) return { group: g.label, label: i.label };
  return null;
}

function Sidebar({ groups, open, onNavigate }: { groups: NavGroup[]; open: boolean; onNavigate(): void }) {
  const { can } = useSession();
  return (
    <aside className={`sidebar${open ? ' open' : ''}`} aria-label="Điều hướng chính">
      <div className="brand">
        <div className="brand-mark" aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M5 6l7 13 7-13" /></svg>
        </div>
        <div className="grow"><b translate="no">VibeERP</b><span>Xăng dầu · Bán buôn</span></div>
      </div>
      <nav className="nav">
        {groups.map(g => {
          const items = g.items.filter(i => (i.perm ? can(i.perm) : true) && (i.perms ? i.perms.some(can) : true));
          if (!items.length) return null;
          return (
            <div key={g.label} role="group" aria-label={g.label}>
              <div className="nav-group">{g.label}</div>
              {items.map(i => (
                <NavLink key={i.to} to={i.to} onClick={onNavigate}>
                  {i.icon}<span>{i.label}</span>
                  {i.count ? <span className="count" aria-label={`${i.count} việc chờ`}>{i.count}</span> : i.scr && <span className="scr">SCR-{i.scr}</span>}
                </NavLink>
              ))}
            </div>
          );
        })}
        <div className="nav-group">Chung</div>
        <NavLink to="/notifications" onClick={onNavigate}><Bell {...ICON} /><span>Thông báo</span></NavLink>
      </nav>
      <div className="sidebar-foot">
        <div className="proto-note"><b>Bản prototype</b>Dữ liệu mẫu theo SPEC-BH-10. Đổi người dùng bên dưới để xem theo vai trò.</div>
        <NavUser />
      </div>
    </aside>
  );
}

function NavUser() {
  const { state } = useStore();
  const { user, setUserId } = useSession();
  const nav = useNavigate();
  const pop = usePopover();
  const staff = state.users.filter(u => u.role !== 'TAIXE' && u.role !== 'STT');
  return (
    <div ref={pop.ref} style={{ position: 'relative' }}>
      <button type="button" className="nav-user" aria-haspopup="menu" aria-expanded={pop.open} onClick={() => pop.setOpen(!pop.open)}>
        <span className="avatar sq">{initials(user.name)}</span>
        <span className="who"><b>{user.name}</b><span>{ROLE_LABEL[user.role]}</span></span>
        <ChevronsUpDown size={15} aria-hidden="true" />
      </button>
      {pop.open && (
        <div className="popover up" role="menu" style={{ maxHeight: 440, overflow: 'auto' }}>
          <div className="menu-label">Đăng nhập demo với vai trò</div>
          {staff.map(u => (
            <button key={u.id} type="button" role="menuitemradio" aria-checked={u.id === user.id} className={`menu-item${u.id === user.id ? ' on' : ''}`} onClick={() => { setUserId(u.id); pop.setOpen(false); nav(HOME[u.role]); }}>
              <span className="avatar">{initials(u.name)}</span>
              <span className="grow" style={{ lineHeight: 1.3 }}><span style={{ display: 'block' }}>{u.name}</span><span className="xs muted">{u.title}</span></span>
              {u.id === user.id && <Check size={15} aria-hidden="true" />}
            </button>
          ))}
        </div>
      )}
    </div>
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
      <span className="clock" title="Đồng hồ giả lập"><Clock3 size={14} aria-hidden="true" /><span>{weekday(n)} {fmtDate(n)}</span><b>{fmtTime(n)}</b></span>
      <span className="period-chip" title="Kỳ giá điều hành đang hiệu lực">{p.code}</span>
      {next && <span className="period-chip next" title="Kỳ giá kế tiếp">{next.code} · {fmtTime(next.effectiveFrom)}</span>}
    </div>
  );
}

function SimMenu() {
  const { act, reset, toast } = useStore();
  const pop = usePopover();
  // Đồng hồ nghiệp vụ nằm ở backend (POST /system/clock – GD, KTT, Điều độ, TP KD).
  const clockTo = (body: object, msg: string) => { pop.setOpen(false); act(() => bo.post('/system/clock', body), msg); };
  return (
    <div ref={pop.ref} style={{ position: 'relative' }}>
      <button type="button" className="btn sm" aria-haspopup="menu" aria-expanded={pop.open} onClick={() => pop.setOpen(!pop.open)}>
        <FastForward size={14} aria-hidden="true" /><span className="hide-sm">Mô phỏng</span><ChevronDown size={14} aria-hidden="true" />
      </button>
      {pop.open && (
        <div className="popover" role="menu" style={{ width: 300 }}>
          <div className="menu-label">Đồng hồ giả lập (backend)</div>
          <button type="button" role="menuitem" className="menu-item" onClick={() => clockTo({ advanceMinutes: 30 }, 'Đã tua đồng hồ +30 phút')}><FastForward size={15} aria-hidden="true" />Tua +30 phút</button>
          <button type="button" role="menuitem" className="menu-item" onClick={() => clockTo({ advanceMinutes: 120 }, 'Đã tua đồng hồ +120 phút')}><FastForward size={15} aria-hidden="true" />Tua +2 giờ</button>
          <button type="button" role="menuitem" className="menu-item" onClick={() => {
            if (new Date(nowISO()) >= new Date(at(0, '15:00'))) { toast('Đồng hồ đã qua 15:00', 'info'); pop.setOpen(false); return; }
            clockTo({ set: at(0, '15:00') }, 'Đã tua đến 15:00 – kỳ giá KG-2611-04 sẽ có hiệu lực');
          }}>
            <Clock3 size={15} aria-hidden="true" /><span className="grow">Tua đến 15:00</span><span className="kbd">AC-05/06</span>
          </button>
          <div className="menu-sep" />
          <div className="menu-label">Hệ thống</div>
          <button type="button" role="menuitem" className="menu-item" onClick={async () => {
            pop.setOpen(false);
            const r = await act(() => bo.post<{ items: { txn: { status: string } }[] }>('/bank-txns/sync'));
            if (r) toast(r.items.length ? `Đồng bộ sao kê: ${r.items.length} giao dịch mới, ${r.items.filter(x => x.txn.status === 'Đã hạch toán').length} tự khớp` : 'Không có giao dịch mới', 'info');
          }}><RefreshCcw size={15} aria-hidden="true" />Đồng bộ sao kê ngân hàng</button>
          <a role="menuitem" className="menu-item" href="/driver/" target="_blank" rel="noreferrer"><Smartphone size={15} aria-hidden="true" />Mở app tài xế</a>
          <div className="menu-sep" />
          <button type="button" role="menuitem" className="menu-item danger-text" onClick={() => { pop.setOpen(false); if (confirm('Đặt lại toàn bộ dữ liệu demo trên backend về ban đầu?')) reset(); }}>
            <RotateCcw size={15} aria-hidden="true" />Đặt lại dữ liệu demo
          </button>
        </div>
      )}
    </div>
  );
}

function ThemeToggle() {
  const [theme, setTheme] = useState<string>(() => document.documentElement.dataset.theme ?? 'auto');
  const next = theme === 'auto' ? 'light' : theme === 'light' ? 'dark' : 'auto';
  const label = theme === 'auto' ? 'tự động' : theme === 'light' ? 'sáng' : 'tối';
  const apply = () => {
    if (next === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = next;
    try { localStorage.setItem('vibeerp-theme', next); } catch { /* bỏ qua */ }
    setTheme(next);
  };
  return (
    <button type="button" className="btn ghost icon sm" onClick={apply} aria-label={`Giao diện: ${label}. Bấm để đổi`} title={`Giao diện: ${label}`}>
      {theme === 'dark' ? <Moon size={16} aria-hidden="true" /> : theme === 'light' ? <Sun size={16} aria-hidden="true" /> : <Monitor size={16} aria-hidden="true" />}
    </button>
  );
}

function BellButton() {
  const { state } = useStore();
  const { user } = useSession();
  const nav = useNavigate();
  const mine = state.notifications.filter(n => (n.to as string[]).some(t => t === user.id || t === user.role) && !n.read);
  return (
    <button type="button" className="btn ghost icon sm" onClick={() => nav('/notifications')} aria-label={mine.length ? `Thông báo, ${mine.length} chưa đọc` : 'Thông báo'}>
      <Bell size={16} aria-hidden="true" />
      {mine.length > 0 && <span className="badge-dot" aria-hidden="true">{mine.length}</span>}
    </button>
  );
}

function Shell() {
  const { user } = useSession();
  const groups = useNavGroups();
  const crumb = useCrumb(groups);
  const [open, setOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  return (
    <div className="shell">
      <a className="skip-link" href="#main" onClick={e => { e.preventDefault(); document.getElementById('main')?.focus(); }}>Bỏ qua tới nội dung</a>
      <Sidebar groups={groups} open={open} onNavigate={() => setOpen(false)} />
      <div className={`backdrop${open ? ' open' : ''}`} onClick={() => setOpen(false)} aria-hidden="true" />
      <div className="main" id="main" tabIndex={-1}>
        <header className="topbar">
          <button type="button" className="btn ghost icon sm show-sm" onClick={() => setOpen(!open)} aria-label="Mở menu" aria-expanded={open}><PanelLeft size={16} aria-hidden="true" /></button>
          <span className="vsep show-sm" />
          {crumb && (
            <nav className="tb-crumb" aria-label="Breadcrumb">
              <span className="grp hide-sm">{crumb.group}</span>
              <ChevronRight size={14} className="hide-sm" aria-hidden="true" />
              <span className="cur" aria-current="page">{crumb.label}</span>
            </nav>
          )}
          <div className="grow" />
          <ClockChip />
          <span className="vsep hide-sm" />
          <SimMenu />
          <ThemeToggle />
          <BellButton />
          <AssistantButton open={aiOpen} onToggle={() => setAiOpen(o => !o)} />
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
      <AssistantFab open={aiOpen} onOpen={() => setAiOpen(true)} />
      <AssistantPanel open={aiOpen} onClose={() => setAiOpen(false)} />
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
