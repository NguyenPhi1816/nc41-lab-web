import {
  ArrowLeft,
  BookmarkPlus,
  ChevronLeft,
  ChevronRight,
  Share2,
  Sliders,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { BottomSheet } from '@/components/BottomSheet';
import { StoredThumbImage } from '@/components/StoredThumbImage';
import { useDarkroomStore } from '@/store/useDarkroomStore';
import { buildViewerTechLine } from '@/utils/formatters';

export function ViewerPage() {
  const navigate = useNavigate();
  const recentEdits = useDarkroomStore((s) => s.recentEdits);
  const recipes = useDarkroomStore((s) => s.recipes);
  const viewerPhotoId = useDarkroomStore((s) => s.viewerPhotoId);
  const viewerPhotoListIds = useDarkroomStore((s) => s.viewerPhotoListIds);
  const setViewerTarget = useDarkroomStore((s) => s.setViewerTarget);
  const openRecentInEditor = useDarkroomStore((s) => s.openRecentInEditor);
  const shareRecentPhotos = useDarkroomStore((s) => s.shareRecentPhotos);
  const requestDeleteRecentEdits = useDarkroomStore(
    (s) => s.requestDeleteRecentEdits
  );
  const saveRecipeFromViewerPhoto = useDarkroomStore(
    (s) => s.saveRecipeFromViewerPhoto
  );

  const [saveSheetOpen, setSaveSheetOpen] = useState(false);
  const [recipeName, setRecipeName] = useState('');

  const orderedList = useMemo(() => {
    if (!viewerPhotoListIds || viewerPhotoListIds.length === 0) {
      return recentEdits;
    }
    const map = new Map(recentEdits.map((e) => [e.id, e]));
    return viewerPhotoListIds
      .map((id) => map.get(id))
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
  }, [recentEdits, viewerPhotoListIds]);

  const currentIdx = useMemo(() => {
    if (orderedList.length === 0) return -1;
    if (!viewerPhotoId) return 0;
    const found = orderedList.findIndex((e) => e.id === viewerPhotoId);
    return found >= 0 ? found : 0;
  }, [orderedList, viewerPhotoId]);

  const currentPhoto = currentIdx >= 0 ? orderedList[currentIdx] : null;

  const goRelative = (delta: number) => {
    if (orderedList.length <= 1) return;
    const nextIdx =
      (currentIdx + delta + orderedList.length) % orderedList.length;
    setViewerTarget(
      orderedList[nextIdx].id,
      orderedList.map((e) => e.id)
    );
  };

  if (!currentPhoto) {
    return (
      <div className="flex min-h-dvh flex-col p-4">
        <header className="flex items-center justify-between border-b border-[#262626] pb-3">
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-[#262626] bg-[#121212] text-white"
            aria-label="Quay lại"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <span className="font-mono-tech text-xs text-white">XEM ẢNH</span>
          <div className="w-9" />
        </header>
        <div className="flex flex-1 items-center justify-center">
          <p className="font-mono-tech text-xs text-[#7A7A7A]">
            Không có ảnh để hiển thị.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-dvh flex-col bg-black">
      <header className="flex shrink-0 items-center justify-between border-b border-[#262626] px-3 py-2.5">
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="flex h-9 w-9 items-center justify-center rounded-full border border-[#262626] bg-[#121212] text-white"
          aria-label="Quay lại"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>

        <div className="min-w-0 flex-1 px-3 text-center">
          <p className="truncate text-xs font-semibold text-white">
            {currentPhoto.displayName}
          </p>
          <p className="font-mono-tech truncate text-[10px] text-[#7A7A7A]">
            {currentPhoto.exifSummary}
          </p>
        </div>

        <button
          type="button"
          onClick={() =>
            requestDeleteRecentEdits([currentPhoto], () => {
              if (orderedList.length <= 1) navigate('/library');
            })
          }
          className="flex h-9 w-9 items-center justify-center rounded-full border border-[#262626] bg-[#121212] text-[#FF6B6B]"
          aria-label="Xóa ảnh"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </header>

      {/* Main Photo Preview */}
      <div className="relative flex min-h-0 flex-1 items-center justify-center bg-black p-2">
        <StoredThumbImage
          storageKey={currentPhoto.thumbnailKey}
          driveFileId={currentPhoto.thumbnailDriveFileId}
          contentPath={currentPhoto.thumbnailContentPath}
          originalDriveFileId={currentPhoto.originalDriveFileId}
          originalContentPath={currentPhoto.originalContentPath}
          originalFileName={
            currentPhoto.originalFileName || currentPhoto.displayName
          }
          originalMimeType={currentPhoto.originalMimeType}
          alt={currentPhoto.displayName}
          className="max-h-full max-w-full object-contain"
          compact={false}
        />

        {orderedList.length > 1 && (
          <>
            <button
              type="button"
              onClick={() => goRelative(-1)}
              className="absolute left-3 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-black/70 text-white"
              aria-label="Ảnh trước"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => goRelative(1)}
              className="absolute right-3 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-black/70 text-white"
              aria-label="Ảnh tiếp theo"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          </>
        )}
      </div>

      {/* Bottom HUD & Actions */}
      <footer className="shrink-0 border-t border-[#262626] bg-[#0B0B0B] px-4 pb-6 pt-3">
        <p className="font-mono-tech mb-3 truncate text-center text-[11px] text-[#B8B8B8]">
          {buildViewerTechLine(currentPhoto, recipes)}
        </p>
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={async () => {
              const ok = await openRecentInEditor(currentPhoto);
              if (ok) navigate('/editor');
            }}
            className="flex items-center justify-center gap-1.5 rounded-xl bg-white py-2.5 text-xs font-semibold text-black"
          >
            <Sliders className="h-3.5 w-3.5" />
            Chỉnh sửa
          </button>

          <button
            type="button"
            onClick={() => {
              setRecipeName('');
              setSaveSheetOpen(true);
            }}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-[#262626] bg-[#121212] py-2.5 text-xs font-medium text-white"
          >
            <BookmarkPlus className="h-3.5 w-3.5" />
            Công thức
          </button>

          <button
            type="button"
            onClick={() => void shareRecentPhotos([currentPhoto])}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-[#262626] bg-[#121212] py-2.5 text-xs font-medium text-white"
          >
            <Share2 className="h-3.5 w-3.5" />
            Xuất ảnh
          </button>
        </div>
      </footer>

      <BottomSheet
        open={saveSheetOpen}
        onClose={() => setSaveSheetOpen(false)}
        title="Lưu công thức từ ảnh"
      >
        <input
          type="text"
          value={recipeName}
          onChange={(e) => setRecipeName(e.target.value)}
          placeholder="Tên công thức..."
          className="mb-3 w-full rounded-lg border border-[#262626] bg-[#1A1A1A] px-3 py-2.5 text-sm text-white outline-none focus:border-white"
        />
        <button
          type="button"
          onClick={async () => {
            await saveRecipeFromViewerPhoto(
              currentPhoto,
              recipeName || 'Công thức đã lưu'
            );
            setSaveSheetOpen(false);
          }}
          className="w-full rounded-xl bg-white py-3 text-xs font-semibold text-black"
        >
          Lưu vào công thức của tôi
        </button>
      </BottomSheet>
    </div>
  );
}
