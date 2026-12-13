import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import type { JSX } from 'react';

import './i18n/index.js';
import { SplashScreen } from './components/SplashScreen.js';
import { AuthProvider, useAuth } from './context/AuthContext.js';
import { queryClient } from './lib/query-client.js';
import { router } from './router.js';

function AppContent(): JSX.Element {
  const { status } = useAuth();

  if (status === 'loading') {
    return <SplashScreen />;
  }

  return <RouterProvider router={router} context={{ auth: { status } }} />;
}

export function App(): JSX.Element {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider queryClient={queryClient}>
        <AppContent />
      </AuthProvider>
    </QueryClientProvider>
  );
}
