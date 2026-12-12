import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';

import { DarkroomOverlays } from '@/components/DarkroomOverlays';
import { MobileShell } from '@/components/MobileShell';
import { EditorPage } from '@/pages/EditorPage';
import { HomePage } from '@/pages/HomePage';
import { LibraryPage } from '@/pages/LibraryPage';
import { RecipeEditorPage } from '@/pages/RecipeEditorPage';
import { ViewerPage } from '@/pages/ViewerPage';
import { useDarkroomStore } from '@/store/useDarkroomStore';

export function App() {
  const hydrate = useDarkroomStore((s) => s.hydrate);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  return (
    <BrowserRouter>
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
    </BrowserRouter>
  );
}

export default App;
