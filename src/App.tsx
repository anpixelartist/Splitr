import React from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { LazyMotion, MotionConfig, domAnimation } from 'motion/react';
import { Home } from './pages/Home';
import { GroupDetails } from './pages/GroupDetails';
import { LoginPage } from './pages/LoginPage';
import { AddPicker } from './pages/AddPicker';
import { SharePage } from './pages/SharePage';
import { SHARE_ENABLED } from './lib/shareInbox';
import { AuthProvider, useAuth } from './context/AuthContext';
import { GroupProvider } from './context/GroupContext';
import { PrefsProvider } from './context/PrefsContext';
import { ToastProvider } from './context/ToastContext';
import { NamePrompt } from './components/NamePrompt';
import { AppLockGate } from './components/AppLockGate';
import { AccountSwitchScene } from './components/AccountSwitchScene';
import { LoadingProvider } from './components/LoadingScreen';
import { track } from './lib/stats';

const RequireAuth: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  // AuthProvider already hides children while loading (renders null)
  if (!user) return <LoginPage />;
  return <AppLockGate>{children}<NamePrompt /></AppLockGate>;
};

/** Counts an app open, then each screen shown (lib/stats.ts) */
const TrackViews: React.FC = () => {
  const { pathname } = useLocation();
  React.useEffect(() => { track('open', pathname); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => { track('view', pathname); }, [pathname]);
  return null;
};

function App() {
  return (
    <LoadingProvider>
    <AuthProvider>
      <ToastProvider>
      <GroupProvider>
      <PrefsProvider>
      {/* Every Motion animation follows the OS "reduce motion" setting. Only
          the animation features the app uses are loaded (m.* components). */}
      <LazyMotion features={domAnimation} strict>
      <MotionConfig reducedMotion="user">
        {/* Signing a guest into an existing Google account, step by step */}
        <AccountSwitchScene />
        <BrowserRouter>
          <TrackViews />
          <Routes>
            <Route path="/" element={<RequireAuth><Home /></RequireAuth>} />
            <Route path="/add" element={<RequireAuth><AddPicker /></RequireAuth>} />
            {SHARE_ENABLED && <Route path="/share" element={<RequireAuth><SharePage /></RequireAuth>} />}
            <Route path="/group/:id" element={<RequireAuth><GroupDetails /></RequireAuth>} />
            <Route path="*" element={<Navigate to="/" />} />
          </Routes>
        </BrowserRouter>
      </MotionConfig>
      </LazyMotion>
      </PrefsProvider>
      </GroupProvider>
      </ToastProvider>
    </AuthProvider>
    </LoadingProvider>
  );
}

export default App;
