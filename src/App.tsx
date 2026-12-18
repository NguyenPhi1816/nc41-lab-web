import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';

import { DarkroomOverlays } from '@/components/DarkroomOverlays';
import { MobileShell } from '@/components/MobileShell';
import { useBackendWarmup } from '@/hooks/useBackendWarmup';
import { AdminCommunityRecipesPage } from '@/pages/AdminCommunityRecipesPage';
import { CommunityRecipesPage } from '@/pages/CommunityRecipesPage';
import { EditorPage } from '@/pages/EditorPage';
import { HomePage } from '@/pages/HomePage';
import { LibraryPage } from '@/pages/LibraryPage';
import { PrivacyPolicyPage } from '@/pages/PrivacyPolicyPage';
import { RecipeEditorPage } from '@/pages/RecipeEditorPage';
import { TermsOfServicePage } from '@/pages/TermsOfServicePage';
import { UserPage } from '@/pages/UserPage';
import { ViewerPage } from '@/pages/ViewerPage';
import { useAuthStore } from '@/store/useAuthStore';
import { useBackendStore } from '@/store/useBackendStore';
import { useDarkroomStore } from '@/store/useDarkroomStore';

let startupSessionRestoreStarted = false;

function DarkroomAppShell() {
  return (
    <MobileShell>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/community" element={<CommunityRecipesPage />} />
        <Route path="/editor" element={<EditorPage />} />
        <Route path="/recipe-editor" element={<RecipeEditorPage />} />
        <Route path="/library" element={<LibraryPage />} />
        <Route path="/viewer" element={<ViewerPage />} />
        <Route path="/user" element={<UserPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <DarkroomOverlays />
    </MobileShell>
  );
}

export function App() {
  const hydrate = useDarkroomStore((s) => s.hydrate);
  const syncFromCloud = useDarkroomStore((s) => s.syncFromCloud);
  const bootstrapSession = useAuthStore((s) => s.bootstrapSession);
  const backendStatus = useBackendStore((s) => s.status);

  // Fire-and-forget warm-up on launch; never blocks offline/guest editing
  useBackendWarmup();

  // Immediately hydrate local recipes & edits from IndexedDB
  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  // Silently restore existing session & sync once backend reports ready (single-flight across StrictMode)
  useEffect(() => {
    if (backendStatus !== 'ready' || startupSessionRestoreStarted) {
      return;
    }
    startupSessionRestoreStarted = true;

    void (async () => {
      if (useAuthStore.getState().isAuthenticated) {
        return;
      }
      const restored = await bootstrapSession();
      if (restored) {
        await syncFromCloud();
      }
    })();
  }, [backendStatus, bootstrapSession, syncFromCloud]);

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/admin" element={<AdminCommunityRecipesPage />} />
        <Route path="/privacy" element={<PrivacyPolicyPage />} />
        <Route path="/terms" element={<TermsOfServicePage />} />
        <Route path="/*" element={<DarkroomAppShell />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
