import { lazy, Suspense, useCallback, useState } from 'react';
import { Navigate, Outlet, useNavigate } from 'react-router';

import { useAuth } from '../auth/AuthProvider';
import type { WorkspaceOutletContext } from './workspace-context';

const PasswordSettingsModal = lazy(() => import('../components/PasswordSettingsModal'));

export default function RootLayout() {
  const navigate = useNavigate();
  const { status, user, bindProvider, signOut } = useAuth();
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);

  const openPasswordSettings = useCallback(() => {
    setPasswordModalOpen(true);
  }, []);

  const handleSignOut = useCallback(async () => {
    await signOut();
    navigate('/login', { replace: true });
  }, [navigate, signOut]);

  const context: WorkspaceOutletContext = {
    user,
    openPasswordSettings,
    bindProvider,
    signOut: handleSignOut,
  };

  if (status === 'unauthenticated') {
    return <Navigate to="/login" replace />;
  }
  if (!user) {
    return <Outlet context={context} />;
  }

  return (
    <>
      <Outlet context={context} />
      {passwordModalOpen && user && (
        <Suspense fallback={null}>
          <PasswordSettingsModal
            hasPassword={user.hasPassword}
            onClose={() => setPasswordModalOpen(false)}
          />
        </Suspense>
      )}
    </>
  );
}
