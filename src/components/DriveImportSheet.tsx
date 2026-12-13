import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Cloud,
  ExternalLink,
  HardDrive,
  Loader2,
  Minimize2,
  RefreshCw,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';

import { BottomSheet } from '@/components/BottomSheet';
import { useAuthStore } from '@/store/useAuthStore';
import {
  useDarkroomStore,
  type DriveImportItem,
} from '@/store/useDarkroomStore';

function formatFileSize(bytes?: number): string | null {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return null;
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  const kb = bytes / 1024;
  return `${Math.max(1, Math.round(kb))} KB`;
}

function getStepLabel(item: DriveImportItem): string {
  switch (item.step) {
    case 'queued':
      return 'Đang chờ...';
    case 'copying':
      return 'Đang sao chép vào Drive';
    case 'processing':
      return item.subStatus || 'Đang tải & xử lý';
    case 'done':
      return 'Hoàn tất';
    case 'error':
      return item.errorCode ? `Lỗi (${item.errorCode})` : 'Thất bại';
  }
}

function StepStagePill({
  label,
  state,
}: {
  label: string;
  state: 'idle' | 'active' | 'done' | 'error';
}) {
  const styles =
    state === 'done'
      ? 'border-emerald-500/35 bg-emerald-500/12 text-emerald-300'
      : state === 'active'
        ? 'border-white/40 bg-white/12 text-white'
        : state === 'error'
          ? 'border-[#D93F3F]/40 bg-[#D93F3F]/12 text-[#FF8A8A]'
          : 'border-[#262626] bg-[#161616] text-[#6A6A6A]';

  return (
    <span
      className={`font-mono-tech inline-flex items-center rounded-md border px-1.5 py-0.5 text-[9px] font-medium ${styles}`}
    >
      {label}
    </span>
  );
}

export function DriveImportSheet() {
  const navigate = useNavigate();
  const driveImport = useDarkroomStore((s) => s.driveImport);
  const recentEdits = useDarkroomStore((s) => s.recentEdits);
  const retryFailedDriveImports = useDarkroomStore(
    (s) => s.retryFailedDriveImports
  );
  const reauthAndResumeDriveImport = useDarkroomStore(
    (s) => s.reauthAndResumeDriveImport
  );
  const setDriveImportMinimized = useDarkroomStore(
    (s) => s.setDriveImportMinimized
  );
  const closeDriveImportSheet = useDarkroomStore(
    (s) => s.closeDriveImportSheet
  );
  const openRecentInEditor = useDarkroomStore((s) => s.openRecentInEditor);

  const isSigningIn = useAuthStore((s) => s.isSigningIn);
  const isReconnectingDrive = useAuthStore((s) => s.isReconnectingDrive);

  if (!driveImport || !driveImport.open) return null;

  const totalCount = driveImport.items.length;
  const doneCount = driveImport.items.filter((i) => i.step === 'done').length;
  const errorCount = driveImport.items.filter((i) => i.step === 'error').length;
  const queuedCount = driveImport.items.filter(
    (i) => i.step === 'queued'
  ).length;
  const activeItem = driveImport.items.find(
    (i) => i.step === 'copying' || i.step === 'processing'
  );
  const completedRatio =
    totalCount > 0 ? Math.round(((doneCount + errorCount) / totalCount) * 100) : 0;

  const canRetry = !driveImport.isRunning && (errorCount > 0 || queuedCount > 0);
  const targetOpenPhoto = driveImport.lastCreatedPhotoId
    ? recentEdits.find((e) => e.id === driveImport.lastCreatedPhotoId) ?? null
    : null;

  if (driveImport.minimized) {
    return (
      <div className="fixed inset-x-0 bottom-20 z-40 flex justify-center px-4">
        <button
          type="button"
          onClick={() => setDriveImportMinimized(false)}
          className="w-full max-w-[400px] rounded-2xl border border-[#2A2A2A] bg-[#141414]/95 px-4 py-3 text-left shadow-2xl backdrop-blur-sm active:opacity-85"
        >
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              {driveImport.isRunning ? (
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-white" />
              ) : errorCount > 0 ? (
                <AlertCircle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              )}
              <span className="font-mono-tech truncate text-[11px] text-white">
                {driveImport.isRunning
                  ? activeItem
                    ? `${getStepLabel(activeItem)}: ${activeItem.fileName}`
                    : `Đang import từ Google Drive (${doneCount}/${totalCount})`
                  : `Import Drive: ${doneCount}/${totalCount} hoàn tất`}
              </span>
            </div>
            <span className="font-mono-tech shrink-0 text-[11px] text-[#9A9A9A]">
              {doneCount}/{totalCount}
            </span>
          </div>
          <div className="h-1 w-full overflow-hidden rounded-full bg-[#262626]">
            <div
              className="h-full rounded-full bg-white transition-all duration-200"
              style={{
                width: `${Math.max(driveImport.isRunning ? 8 : 0, completedRatio)}%`,
              }}
            />
          </div>
        </button>
      </div>
    );
  }

  const sheetTitle = driveImport.isRunning
    ? `Import Google Drive (${doneCount}/${totalCount})`
    : errorCount > 0
      ? `Import hoàn tất (${doneCount} thành công · ${errorCount} lỗi)`
      : `Đã import ${doneCount} ảnh từ Drive`;

  return (
    <BottomSheet
      open={driveImport.open}
      onClose={closeDriveImportSheet}
      title={sheetTitle}
    >
      <div className="flex flex-col gap-3.5">
        {/* Overall progress bar */}
        <div className="rounded-xl border border-[#262626] bg-[#101010] px-3.5 py-2.5">
          <div className="mb-1.5 flex items-center justify-between text-[11px]">
            <span className="flex items-center gap-1.5 text-[#B8B8B8]">
              <HardDrive className="h-3.5 w-3.5 text-white" />
              NC41 Lab/originals
            </span>
            <span className="font-mono-tech text-white">
              {doneCount}/{totalCount}
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#262626]">
            <div
              className={`h-full rounded-full transition-all duration-200 ${
                errorCount > 0 && !driveImport.isRunning
                  ? 'bg-amber-400'
                  : 'bg-white'
              }`}
              style={{
                width: `${
                  driveImport.isRunning
                    ? Math.max(10, completedRatio)
                    : Math.max(0, completedRatio)
                }%`,
              }}
            />
          </div>
        </div>

        {/* 401 Google Drive Re-Auth Banner */}
        {driveImport.needsGoogleReauth && !driveImport.isRunning && (
          <div className="flex flex-col gap-2.5 rounded-2xl border border-amber-500/35 bg-amber-500/10 p-3.5">
            <div className="flex items-start gap-2.5">
              <Cloud className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <p className="text-xs leading-relaxed text-amber-100">
                Phiên Google Drive đã hết hạn trong quá trình import. Đăng nhập
                lại Google để làm mới token và tiếp tục các ảnh còn lại.
              </p>
            </div>
            <button
              type="button"
              disabled={isSigningIn || isReconnectingDrive}
              onClick={() => void reauthAndResumeDriveImport()}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-white py-2.5 text-xs font-semibold text-black active:opacity-85 disabled:opacity-60"
            >
              {(isSigningIn || isReconnectingDrive) && (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              )}
              Đăng nhập lại Google & tiếp tục
            </button>
          </div>
        )}

        {/* Per-file progress list */}
        <div className="max-h-[42vh] space-y-2 overflow-y-auto pr-0.5">
          {driveImport.items.map((item) => {
            const sizeLabel = formatFileSize(item.fileSizeBytes);
            const copyStageState: 'idle' | 'active' | 'done' | 'error' =
              item.step === 'copying'
                ? 'active'
                : item.step === 'processing' || item.step === 'done'
                  ? 'done'
                  : item.step === 'error' && !item.importedMeta
                    ? 'error'
                    : item.importedMeta
                      ? 'done'
                      : 'idle';

            const processStageState: 'idle' | 'active' | 'done' | 'error' =
              item.step === 'processing'
                ? 'active'
                : item.step === 'done'
                  ? 'done'
                  : item.step === 'error' && Boolean(item.importedMeta)
                    ? 'error'
                    : 'idle';

            const doneStageState: 'idle' | 'active' | 'done' | 'error' =
              item.step === 'done' ? 'done' : 'idle';

            return (
              <div
                key={item.id}
                className={`rounded-xl border p-3 ${
                  item.step === 'error'
                    ? 'border-[#D93F3F]/35 bg-[#D93F3F]/8'
                    : item.step === 'done'
                      ? 'border-emerald-500/25 bg-[#121212]'
                      : 'border-[#262626] bg-[#121212]'
                }`}
              >
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex min-w-0 flex-1 items-start gap-2.5">
                    <div className="mt-0.5 shrink-0">
                      {item.step === 'copying' || item.step === 'processing' ? (
                        <Loader2 className="h-4 w-4 animate-spin text-white" />
                      ) : item.step === 'done' ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                      ) : item.step === 'error' ? (
                        <AlertCircle className="h-4 w-4 text-[#FF6B6B]" />
                      ) : (
                        <Clock className="h-4 w-4 text-[#7A7A7A]" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-white">
                        {item.fileName}
                      </p>
                      <p className="font-mono-tech mt-0.5 text-[10px] text-[#9A9A9A]">
                        {getStepLabel(item)}
                        {sizeLabel ? ` · ${sizeLabel}` : ''}
                        {item.step === 'done' && item.megapixelsText
                          ? ` · ${item.megapixelsText}`
                          : ''}
                      </p>
                    </div>
                  </div>
                </div>

                {/* 3-stage pipeline badges */}
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <StepStagePill
                    label="1. Sao chép Drive"
                    state={copyStageState}
                  />
                  <span className="text-[10px] text-[#525252]">→</span>
                  <StepStagePill
                    label="2. Tải & xử lý"
                    state={processStageState}
                  />
                  <span className="text-[10px] text-[#525252]">→</span>
                  <StepStagePill label="3. Hoàn tất" state={doneStageState} />
                </div>

                {/* Per-file error detail */}
                {item.step === 'error' && item.error && (
                  <p className="mt-2 rounded-lg bg-black/40 px-2.5 py-1.5 text-[11px] leading-relaxed text-[#FF9B9B]">
                    {item.error}
                  </p>
                )}
              </div>
            );
          })}
        </div>

        {/* Footer actions */}
        <div className="flex gap-2.5 pt-1">
          {driveImport.isRunning ? (
            <button
              type="button"
              onClick={() => setDriveImportMinimized(true)}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#262626] bg-[#1A1A1A] py-3 text-xs font-semibold text-white active:opacity-80"
            >
              <Minimize2 className="h-3.5 w-3.5" />
              Thu gọn chạy nền
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={closeDriveImportSheet}
                className="flex-1 rounded-xl border border-[#262626] bg-[#1A1A1A] py-3 text-xs font-semibold text-white active:opacity-80"
              >
                Đóng
              </button>

              {canRetry && !driveImport.needsGoogleReauth && (
                <button
                  type="button"
                  onClick={() => void retryFailedDriveImports()}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-white/25 bg-[#1F1F1F] py-3 text-xs font-semibold text-white active:opacity-80"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Thử lại ({errorCount + queuedCount})
                </button>
              )}

              {targetOpenPhoto && (
                <button
                  type="button"
                  onClick={async () => {
                    closeDriveImportSheet();
                    const ok = await openRecentInEditor(targetOpenPhoto);
                    if (ok) {
                      navigate('/editor');
                    }
                  }}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-white py-3 text-xs font-semibold text-black active:opacity-85"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Mở Darkroom
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </BottomSheet>
  );
}
