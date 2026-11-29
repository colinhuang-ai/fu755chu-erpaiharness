import { useState } from 'react';
import { HashRouter, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { Bell, CircleUserRound, Truck, BatteryFull, SignalHigh, Wifi, WifiOff } from 'lucide-react';
import { fmtTime, nowISO } from '@shared';
import { StoreProvider, useStore } from './store';
import { NetProvider, useNet } from './net';
import { GlobalOverlays, OverlayProvider } from './ui/ios';
import { myTrips, stageOf } from './lib';
import Trips from './pages/Trips';
import TripDetail from './pages/TripDetail';
import Delivery from './pages/Delivery';
import Notifications, { mineNotif } from './pages/Notifications';
import Me from './pages/Me';

function StatusBar() {
  const { tick } = useStore();
  const { online } = useNet();
  void tick;
  return (
    <div className="statusbar" aria-hidden="true">
      <span className="num">{fmtTime(nowISO())}</span>
      <span className="island" />
      <span className="icons"><SignalHigh size={17} strokeWidth={2.6} style={{ opacity: online ? 1 : .35 }} />{online ? <Wifi size={16} strokeWidth={2.6} /> : <WifiOff size={16} strokeWidth={2.6} />}<BatteryFull size={24} strokeWidth={1.8} /></span>
    </div>
  );
}

function TabBar() {
  const { state } = useStore();
  const loc = useLocation();
  const pending = myTrips(state).filter(t => stageOf(state, t) === 'Chờ nhận').length;
  const unread = state.notifications.filter(n => mineNotif(n.to as string[]) && !n.read).length;
  if (!['/', '/notifications', '/me'].includes(loc.pathname)) return null;
  return (
    <nav className="tabbar" aria-label="Điều hướng chính">
      <NavLink to="/" end><Truck size={25} strokeWidth={2} />Lệnh{pending > 0 && <span className="tab-badge">{pending}</span>}</NavLink>
      <NavLink to="/notifications"><Bell size={25} strokeWidth={2} />Thông báo{unread > 0 && <span className="tab-badge">{unread}</span>}</NavLink>
      <NavLink to="/me"><CircleUserRound size={25} strokeWidth={2} />Tôi</NavLink>
    </nav>
  );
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
              <Route path="/" element={<Trips />} />
              <Route path="/trips/:id" element={<TripDetail />} />
              <Route path="/deliver/:id" element={<Delivery />} />
              <Route path="/notifications" element={<Notifications />} />
              <Route path="/me" element={<Me />} />
              <Route path="*" element={<Trips />} />
            </Routes>
            <TabBar />
          </div>
          <div className="overlay-root" ref={setOverlay} />
          <GlobalOverlays />
          <div className="home-indicator" />
        </OverlayProvider>
      </div>
      <div className="stage-note">App tài xế · SCR-09 · đăng nhập TX-0127 Nguyễn Văn Hải. Mở trên điện thoại để dùng toàn màn hình.</div>
    </div>
  );
}

export default function App() {
  return (
    <StoreProvider>
      <NetProvider>
        <HashRouter><Phone /></HashRouter>
      </NetProvider>
    </StoreProvider>
  );
}
