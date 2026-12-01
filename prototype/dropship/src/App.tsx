import { useEffect, useState } from 'react';
import { HashRouter, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { BatteryFull, CircleUserRound, FileText, House, SignalHigh, Users, Wallet, Wifi } from 'lucide-react';
import { SessionProvider, useSession } from './session';
import { GlobalOverlays, OverlayProvider } from './ui/ios';
import { Loading } from './ui/common';
import { fmtTime, SELLING_STATUSES, toISO } from './lib';
import Login from './pages/Login';
import Onboarding from './pages/Onboarding';
import Home from './pages/Home';
import Customers from './pages/Customers';
import Sales from './pages/Sales';
import NewDoc from './pages/NewDoc';
import QuoteDetail from './pages/QuoteDetail';
import OrderDetail from './pages/OrderDetail';
import Commissions from './pages/Commissions';
import StatementPage from './pages/Statement';
import Referral from './pages/Referral';
import Profile from './pages/Profile';
import Notifications from './pages/Notifications';
import PublicReferral from './pages/PublicReferral';

function StatusBar() {
  const [t, setT] = useState(() => toISO(new Date()));
  useEffect(() => { const h = setInterval(() => setT(toISO(new Date())), 30_000); return () => clearInterval(h); }, []);
  return (
    <div className="statusbar" aria-hidden="true">
      <span className="num">{fmtTime(t)}</span>
      <span className="island" />
      <span className="icons"><SignalHigh size={17} strokeWidth={2.6} /><Wifi size={16} strokeWidth={2.6} /><BatteryFull size={24} strokeWidth={1.8} /></span>
    </div>
  );
}

const TAB_PATHS = ['/', '/customers', '/sales', '/commissions', '/profile'];

function TabBar() {
  const loc = useLocation();
  if (!TAB_PATHS.includes(loc.pathname)) return null;
  return (
    <nav className="tabbar" aria-label="Điều hướng chính">
      <NavLink to="/" end><House size={24} strokeWidth={2} />Trang chủ</NavLink>
      <NavLink to="/customers"><Users size={24} strokeWidth={2} />Khách</NavLink>
      <NavLink to="/sales"><FileText size={24} strokeWidth={2} />Báo giá & đơn</NavLink>
      <NavLink to="/commissions"><Wallet size={24} strokeWidth={2} />Hoa hồng</NavLink>
      <NavLink to="/profile"><CircleUserRound size={24} strokeWidth={2} />Hồ sơ</NavLink>
    </nav>
  );
}

function MainApp() {
  return (
    <>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/customers" element={<Customers />} />
        <Route path="/sales" element={<Sales />} />
        <Route path="/new" element={<NewDoc />} />
        <Route path="/quotes/:id" element={<QuoteDetail />} />
        <Route path="/orders/:id" element={<OrderDetail />} />
        <Route path="/commissions" element={<Commissions />} />
        <Route path="/statements/:id" element={<StatementPage />} />
        <Route path="/referral" element={<Referral />} />
        <Route path="/profile" element={<Profile />} />
        <Route path="/notifications" element={<Notifications />} />
        <Route path="*" element={<Home />} />
      </Routes>
      <TabBar />
    </>
  );
}

/** Chưa đăng nhập → chọn tài khoản; chưa "Hoạt động" → luồng ST-01 (không vào màn bán hàng – AC-02) */
function Gate() {
  const { userId, me } = useSession();
  if (!userId) return <Login />;
  if (!me) return <div className="page"><div style={{ paddingTop: 120 }}><Loading text="Đang tải hồ sơ…" /></div></div>;
  if (!SELLING_STATUSES.includes(me.status)) return <Onboarding />;
  return <MainApp />;
}

function Phone() {
  const [overlay, setOverlay] = useState<HTMLDivElement | null>(null);
  return (
    <div className="stage">
      <div className="phone">
        <OverlayProvider value={overlay}>
          <StatusBar />
          <div className="screen">
            <Routes>
              <Route path="/r/:code" element={<PublicReferral />} />
              <Route path="*" element={<Gate />} />
            </Routes>
          </div>
          <div className="overlay-root" ref={setOverlay} />
          <GlobalOverlays />
          <div className="home-indicator" />
        </OverlayProvider>
      </div>
      <div className="stage-note">App Sales thị trường · ST-01…ST-08 (SPEC-BH-50) · dữ liệu thật từ backend. Mở trên điện thoại để dùng toàn màn hình.</div>
    </div>
  );
}

export default function App() {
  return (
    <SessionProvider>
      <HashRouter><Phone /></HashRouter>
    </SessionProvider>
  );
}
