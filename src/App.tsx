import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';

import { DarkroomOverlays } from '@/components/DarkroomOverlays';
import { MobileShell } from '@/components/MobileShell';
import { EditorPage } from '@/pages/EditorPage';
import { HomePage } from '@/pages/HomePage';
import { LibraryPage } from '@/pages/LibraryPage';
import { PrivacyPolicyPage } from '@/pages/PrivacyPolicyPage';
import { RecipeEditorPage } from '@/pages/RecipeEditorPage';
import { TermsOfServicePage } from '@/pages/TermsOfServicePage';
import { ViewerPage } from '@/pages/ViewerPage';
import { useAuthStore } from '@/store/useAuthStore';
import { useDarkroomStore } from '@/store/useDarkroomStore';

function DarkroomAppShell() {
  return (
    <MobileShell>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/editor" element={<EditorPage />} />
        <Route path="/recipe-editor" element={<RecipeEditorPage />} />
        <Route path="/library" element={<LibraryPage />} />
        <Route path="/viewer" element={<ViewerPage />} />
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

  useEffect(() => {
    let active = true;
    const init = async () => {
      await hydrate();
      const restored = await bootstrapSession();
      if (active && restored) {
        await syncFromCloud();
      }
    };
    void init();
    return () => {
      active = false;
    };
  }, [hydrate, bootstrapSession, syncFromCloud]);

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/privacy" element={<PrivacyPolicyPage />} />
        <Route path="/terms" element={<TermsOfServicePage />} />
        <Route path="/*" element={<DarkroomAppShell />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
