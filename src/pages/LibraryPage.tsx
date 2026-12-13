import {
  ArrowLeft,
  CheckSquare,
  Download,
  FolderOpen,
  Grid2x2,
  Grid3x3,
  HardDrive,
  ImagePlus,
  Loader2,
  Share2,
  Trash2,
} from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { BottomSheet } from '@/components/BottomSheet';
import { StoredThumbImage } from '@/components/StoredThumbImage';
import { useAuthStore } from '@/store/useAuthStore';
import { useDarkroomStore } from '@/store/useDarkroomStore';
import { FILM_STOCK_META } from '@/types/film';
import { groupPhotosByDateLabel } from '@/utils/formatters';

export function LibraryPage() {
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recentEdits = useDarkroomStore((s) => s.recentEdits);
  const photosMeta = useDarkroomStore((s) => s.photosMeta);
  const isLoadingMorePhotos = useDarkroomStore((s) => s.isLoadingMorePhotos);
  const loadMoreCloudPhotos = useDarkroomStore((s) => s.loadMoreCloudPhotos);
  const openFileInEditor = useDarkroomStore((s) => s.openFileInEditor);
  const startGoogleDriveImport = useDarkroomStore(
    (s) => s.startGoogleDriveImport
  );
  const setViewerTarget = useDarkroomStore((s) => s.setViewerTarget);
  const shareRecentPhotos = useDarkroomStore((s) => s.shareRecentPhotos);
  const exportRecentPhotosBatch = useDarkroomStore(
    (s) => s.exportRecentPhotosBatch
  );
  const requestDeleteRecentEdits = useDarkroomStore(
    (s) => s.requestDeleteRecentEdits
  );
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);

  const [columns, setColumns] = useState<2 | 3>(3);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [importSheetOpen, setImportSheetOpen] = useState(false);

  const handleFileSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const ok = await openFileInEditor(file);
    if (ok) {
      navigate('/editor');
    }
  };

  const groups = useMemo(
    () => groupPhotosByDateLabel(recentEdits),
    [recentEdits]
  );

  const selectedTargets = useMemo(
    () => recentEdits.filter((e) => selectedIds.has(e.id)),
    [recentEdits, selectedIds]
  );

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="flex min-h-dvh flex-col bg-black px-4 pb-24 pt-3">
      <input
        ref={fileInputRef}
        type="file"
        accept=".raf,.dng,.cr2,.cr3,.nef,.arw,.orf,.rw2,image/*"
        className="hidden"
        onChange={handleFileSelected}
      />

      <header className="mb-4 flex items-center justify-between border-b border-[#262626] pb-3">
        <button
          type="button"
          onClick={() => navigate('/')}
          className="flex h-9 w-9 items-center justify-center rounded-full border border-[#262626] bg-[#121212] text-white"
          aria-label="Back"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>

        <span className="font-mono-tech text-xs font-semibold tracking-wider text-white">
          LIBRARY ({recentEdits.length})
        </span>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setImportSheetOpen(true)}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-[#262626] bg-[#121212] text-white active:bg-[#1A1A1A]"
            aria-label="Import ảnh"
          >
            <ImagePlus className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => setColumns((c) => (c === 2 ? 3 : 2))}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-[#262626] bg-[#121212] text-white"
            aria-label="Toggle Grid Columns"
          >
            {columns === 2 ? (
              <Grid3x3 className="h-4 w-4" />
            ) : (
              <Grid2x2 className="h-4 w-4" />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setSelectMode((v) => !v);
              setSelectedIds(new Set());
            }}
            className={`flex h-9 w-9 items-center justify-center rounded-full border ${
              selectMode
                ? 'border-white bg-white text-black'
                : 'border-[#262626] bg-[#121212] text-white'
            }`}
            aria-label="Select Multiple"
          >
            <CheckSquare className="h-4 w-4" />
          </button>
        </div>
      </header>

      {groups.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 px-2 text-center">
          <div className="flex flex-col items-center gap-1.5">
            <ImagePlus className="h-8 w-8 text-white/80" />
            <p className="text-sm font-semibold text-white">
              Chưa có ảnh nào trong thư viện
            </p>
            <p className="font-mono-tech text-[11px] text-[#7A7A7A]">
              Import từ thiết bị hoặc chọn trực tiếp từ Google Drive
            </p>
          </div>
          <div className="flex w-full max-w-[300px] flex-col gap-2.5">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center justify-center gap-2 rounded-2xl bg-white py-3.5 text-xs font-semibold text-black active:opacity-85"
            >
              <FolderOpen className="h-4 w-4" />
              Chọn ảnh từ thiết bị
            </button>
            <button
              type="button"
              onClick={() => void startGoogleDriveImport()}
              className="flex items-center justify-center gap-2 rounded-2xl border border-[#262626] bg-[#121212] py-3.5 text-xs font-semibold text-white active:bg-[#1A1A1A]"
            >
              <HardDrive className="h-4 w-4" />
              Import từ Google Drive
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          {groups.map((group) => (
            <section key={group.label}>
              <h2 className="font-mono-tech mb-2.5 text-[11px] font-semibold tracking-widest text-[#7A7A7A]">
                {group.label}
              </h2>
              <div
                className={`grid gap-1.5 ${
                  columns === 2 ? 'grid-cols-2' : 'grid-cols-3'
                }`}
              >
                {group.items.map((item) => {
                  const isSelected = selectedIds.has(item.id);
                  return (
                    <div
                      key={item.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => {
                        if (selectMode) {
                          toggleSelect(item.id);
                        } else {
                          setViewerTarget(
                            item.id,
                            recentEdits.map((e) => e.id)
                          );
                          navigate('/viewer');
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          if (selectMode) {
                            toggleSelect(item.id);
                          } else {
                            setViewerTarget(
                              item.id,
                              recentEdits.map((e) => e.id)
                            );
                            navigate('/viewer');
                          }
                        }
                      }}
                      className={`relative aspect-square cursor-pointer overflow-hidden rounded-lg border bg-[#121212] ${
                        isSelected ? 'border-2 border-white' : 'border-[#262626]'
                      }`}
                    >
                      <StoredThumbImage
                        storageKey={item.thumbnailKey}
                        driveFileId={item.thumbnailDriveFileId}
                        contentPath={item.thumbnailContentPath}
                        originalDriveFileId={item.originalDriveFileId}
                        originalContentPath={item.originalContentPath}
                        originalFileName={
                          item.originalFileName || item.displayName
                        }
                        originalMimeType={item.originalMimeType}
                        alt={item.displayName}
                        compact
                      />
                      <span className="font-mono-tech pointer-events-none absolute bottom-1 left-1 rounded bg-black/75 px-1.5 py-0.5 text-[9px] text-white">
                        {FILM_STOCK_META[item.filmStock].canisterTitle}
                      </span>
                      {selectMode && (
                        <span
                          className={`pointer-events-none absolute right-1.5 top-1.5 h-4 w-4 rounded-full border ${
                            isSelected
                              ? 'border-black bg-white'
                              : 'border-white/70 bg-black/50'
                          }`}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          ))}

          {isAuthenticated && photosMeta.page < photosMeta.totalPages && (
            <button
              type="button"
              disabled={isLoadingMorePhotos}
              onClick={() => void loadMoreCloudPhotos()}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#262626] bg-[#121212] py-3 text-xs font-semibold text-white active:opacity-80 disabled:opacity-50"
            >
              {isLoadingMorePhotos && (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              )}
              Tải thêm ảnh ({recentEdits.length}/{photosMeta.total})
            </button>
          )}
        </div>
      )}

      {selectMode && selectedTargets.length > 0 && (
        <div className="fixed bottom-4 left-1/2 z-30 flex w-[calc(100%-32px)] max-w-[448px] -translate-x-1/2 items-center justify-between rounded-2xl border border-[#2A2A2A] bg-[#141414] px-4 py-3 shadow-2xl">
          <span className="font-mono-tech text-xs text-white">
            {selectedTargets.length} selected
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void shareRecentPhotos(selectedTargets)}
              className="flex h-9 w-9 items-center justify-center rounded-full border border-[#262626] bg-[#1A1A1A] text-white"
              aria-label="Share"
            >
              <Share2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => void exportRecentPhotosBatch(selectedTargets)}
              className="flex h-9 w-9 items-center justify-center rounded-full border border-[#262626] bg-[#1A1A1A] text-white"
              aria-label="Export"
            >
              <Download className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() =>
                requestDeleteRecentEdits(selectedTargets, () => {
                  setSelectMode(false);
                  setSelectedIds(new Set());
                })
              }
              className="flex h-9 w-9 items-center justify-center rounded-full border border-[#D93F3F]/40 bg-[#D93F3F]/15 text-[#FF6B6B]"
              aria-label="Delete"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      <BottomSheet
        open={importSheetOpen}
        onClose={() => setImportSheetOpen(false)}
        title="Chọn nguồn import"
      >
        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            onClick={() => {
              setImportSheetOpen(false);
              fileInputRef.current?.click();
            }}
            className="flex items-center justify-between rounded-2xl bg-white px-4 py-4 text-black active:opacity-90"
          >
            <div className="flex items-center gap-3">
              <FolderOpen className="h-5 w-5" />
              <span className="text-[15px] font-semibold">Từ thiết bị</span>
            </div>
            <span className="font-mono-tech text-[11px] font-medium text-black/80">
              RAF · DNG
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setImportSheetOpen(false);
              void startGoogleDriveImport();
            }}
            className="flex items-center justify-between rounded-2xl border border-[#262626] bg-[#1A1A1A] px-4 py-4 text-white active:opacity-85"
          >
            <div className="flex items-center gap-3">
              <HardDrive className="h-5 w-5" />
              <span className="text-[15px] font-semibold">
                Import từ Google Drive
              </span>
            </div>
            <span className="font-mono-tech text-[11px] text-white/70">
              PICKER
            </span>
          </button>
        </div>
      </BottomSheet>
    </div>
  );
}
