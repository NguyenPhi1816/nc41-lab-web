import {
  AlertTriangle,
  Cloud,
  CloudUpload,
  Download,
  Loader2,
  WifiOff,
  X,
} from 'lucide-react';
import { useEffect } from 'react';
import { createPortal } from 'react-dom';

import { AccountSheet } from '@/components/AccountSheet';
import { BottomSheet } from '@/components/BottomSheet';
import { DriveImportSheet } from '@/components/DriveImportSheet';
import { useAuthStore } from '@/store/useAuthStore';
import { useBackendStore } from '@/store/useBackendStore';
import { useDarkroomStore } from '@/store/useDarkroomStore';

export function DarkroomOverlays() {
  const busyMessage = useDarkroomStore((s) => s.busyMessage);
  const toastMessage = useDarkroomStore((s) => s.toastMessage);
  const toastVersion = useDarkroomStore((s) => s.toastVersion);
  const clearToast = useDarkroomStore((s) => s.clearToast);
  const uploadProgress = useDarkroomStore((s) => s.uploadProgress);
  const exportProgress = useDarkroomStore((s) => s.exportProgress);
  const pendingDriveConfirm = useDarkroomStore((s) => s.pendingDriveConfirm);
  const confirmPendingDriveAction = useDarkroomStore(
    (s) => s.confirmPendingDriveAction
  );
  const cancelPendingDriveAction = useDarkroomStore(
    (s) => s.cancelPendingDriveAction
  );
  const showToast = useDarkroomStore((s) => s.showToast);

  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const driveReauthRequired = useAuthStore((s) => s.driveReauthRequired);
  const driveReauthReason = useAuthStore((s) => s.driveReauthReason);
  const isReconnectingDrive = useAuthStore((s) => s.isReconnectingDrive);
  const reconnectGoogleDrive = useAuthStore((s) => s.reconnectGoogleDrive);
  const dismissDriveReauth = useAuthStore((s) => s.dismissDriveReauth);

  const backendNotice = useBackendStore((s) => s.notice);
  const runWithServerReady = useBackendStore((s) => s.runWithServerReady);
  const retryPendingAction = useBackendStore((s) => s.retryPendingAction);
  const dismissBackendNotice = useBackendStore((s) => s.dismissNotice);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => {
      clearToast();
    }, 2800);
    return () => window.clearTimeout(timer);
  }, [toastMessage, toastVersion, clearToast]);

  const hasCloudTargets =
    pendingDriveConfirm?.type === 'DELETE_PHOTOS'
      ? pendingDriveConfirm.targets.some(
          (t) => Boolean(t.syncedToCloud || t.originalDriveFileId) && isAuthenticated
        )
      : pendingDriveConfirm !== null;

  return (
    <>
      {busyMessage && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs">
          <div className="flex items-center gap-3 rounded-2xl border border-[#262626] bg-[#141414] px-5 py-3.5 shadow-2xl">
            <Loader2 className="h-4 w-4 animate-spin text-white" />
            <span className="font-mono-tech text-xs tracking-wide text-white">
              {busyMessage}
            </span>
          </div>
        </div>
      )}

      {exportProgress?.active && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-6 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Đang xuất ảnh"
        >
          <div className="w-full max-w-[320px] rounded-2xl border border-[#262626] bg-[#141414] px-5 py-4 shadow-2xl">
            <div className="mb-2.5 flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2">
                <Download className="h-4 w-4 shrink-0 text-[#E5A93C]" />
                <span className="font-mono-tech truncate text-xs text-white">
                  {exportProgress.stage}
                </span>
              </div>
              <span className="font-mono-tech shrink-0 text-xs font-medium text-[#E5A93C]">
                {Math.round(exportProgress.percent)}%
              </span>
            </div>
            <div
              className="h-1.5 w-full overflow-hidden rounded-full bg-[#262626]"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(exportProgress.percent)}
            >
              <div
                className="h-full rounded-full bg-[#E5A93C] transition-[width] duration-150 ease-out"
                style={{
                  width: `${Math.max(2, Math.min(100, exportProgress.percent))}%`,
                }}
              />
            </div>
          </div>
        </div>
      )}

      {uploadProgress?.active && (
        <div className="pointer-events-none fixed inset-x-0 bottom-20 z-40 flex justify-center px-4">
          <div className="w-full max-w-[400px] rounded-2xl border border-[#2A2A2A] bg-[#141414]/95 px-4 py-3 shadow-2xl backdrop-blur-sm">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <CloudUpload className="h-3.5 w-3.5 shrink-0 text-white" />
                <span className="font-mono-tech truncate text-[11px] text-white">
                  {uploadProgress.stage}
                </span>
              </div>
              <span className="font-mono-tech shrink-0 text-[11px] text-[#9A9A9A]">
                {uploadProgress.percent}%
              </span>
            </div>
            <div className="h-1 w-full overflow-hidden rounded-full bg-[#262626]">
              <div
                className="h-full rounded-full bg-white transition-all duration-150"
                style={{ width: `${uploadProgress.percent}%` }}
              />
            </div>
          </div>
        </div>
      )}

      {toastMessage && (
        <div className="pointer-events-none fixed inset-x-0 top-14 z-50 flex justify-center px-4">
          <div className="max-w-[420px] rounded-full border border-[#2A2A2A] bg-[#1A1A1A] px-4 py-2 text-center shadow-xl">
            <span className="font-mono-tech text-xs text-white">
              {toastMessage}
            </span>
          </div>
        </div>
      )}

      {backendNotice &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="pointer-events-none fixed inset-x-0 top-14 z-[60] flex justify-center px-4"
            role="status"
            aria-live="polite"
          >
            <div
              className={`pointer-events-auto flex w-full max-w-[420px] items-center justify-between gap-3 rounded-2xl border px-3.5 py-2.5 shadow-2xl backdrop-blur-sm ${
                backendNotice.phase === 'offline'
                  ? 'border-[#D93F3F]/35 bg-[#141414]/95'
                  : 'border-[#2A2A2A] bg-[#141414]/95'
              }`}
            >
              <div className="flex min-w-0 items-center gap-2.5">
                {backendNotice.phase === 'waking' ? (
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-white" />
                ) : (
                  <WifiOff className="h-3.5 w-3.5 shrink-0 text-[#FF8A8A]" />
                )}
                <span className="text-xs leading-snug text-[#F0F0F0]">
                  {backendNotice.message}
                </span>
              </div>

              {backendNotice.phase === 'offline' && (
                <div className="flex shrink-0 items-center gap-1.5">
                  {backendNotice.canRetry && (
                    <button
                      type="button"
                      onClick={() => void retryPendingAction()}
                      className="rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-black active:opacity-85"
                    >
                      Thử lại
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={dismissBackendNotice}
                    className="flex h-6 w-6 items-center justify-center rounded-full text-[#9A9A9A] active:bg-[#222222] active:text-white"
                    aria-label="Đóng thông báo"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          </div>,
          document.body
        )}

      {/* Account & Google Sign-In Sheet */}
      <AccountSheet />

      {/* Google Drive Picker Import Progress Sheet */}
      <DriveImportSheet />

      {/* Google Drive Re-authentication Modal */}
      <BottomSheet
        open={driveReauthRequired}
        onClose={dismissDriveReauth}
        title="Kết nối lại Google Drive"
      >
        <div className="flex flex-col gap-4">
          <div className="flex items-start gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3.5">
            <Cloud className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <p className="text-xs leading-relaxed text-[#E5E5E5]">
              {driveReauthReason ||
                'Phiên truy cập Google Drive đã hết hạn. Vui lòng xác thực lại Google để tiếp tục đọc, tải lên hoặc xóa ảnh trên Drive.'}
            </p>
          </div>
          <div className="flex gap-2.5">
            <button
              type="button"
              onClick={dismissDriveReauth}
              className="flex-1 rounded-xl border border-[#262626] bg-[#1A1A1A] py-3 text-xs font-semibold text-white"
            >
              Để sau
            </button>
            <button
              type="button"
              disabled={isReconnectingDrive}
              onClick={() =>
                void runWithServerReady(async () => {
                  const ok = await reconnectGoogleDrive();
                  if (ok) {
                    showToast('Đã kết nối lại Google Drive');
                  }
                })
              }
              className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-white py-3 text-xs font-semibold text-black disabled:opacity-60"
            >
              {isReconnectingDrive && (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              )}
              Kết nối lại Google
            </button>
          </div>
        </div>
      </BottomSheet>

      {/* Mandatory Google Drive Delete / Replace Thumbnail Confirmation Modal */}
      <BottomSheet
        open={Boolean(pendingDriveConfirm)}
        onClose={() => void cancelPendingDriveAction()}
        title={
          pendingDriveConfirm?.type === 'REPLACE_THUMBNAIL'
            ? 'Xác nhận thay thế thumbnail trên Google Drive'
            : pendingDriveConfirm?.type === 'CLEAR_ALL_PHOTOS'
              ? 'Xóa toàn bộ thư viện Google Drive'
              : hasCloudTargets
                ? 'Xác nhận xóa file trên Google Drive'
                : 'Xóa ảnh'
        }
      >
        {pendingDriveConfirm && (
          <div className="flex flex-col gap-4">
            <div className="flex items-start gap-3 rounded-2xl border border-[#D93F3F]/35 bg-[#D93F3F]/10 p-3.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#FF6B6B]" />
              <div className="min-w-0 flex-1 text-xs leading-relaxed text-[#E5E5E5]">
                {pendingDriveConfirm.type === 'DELETE_PHOTOS' && (
                  <>
                    <p className="mb-2">
                      {hasCloudTargets
                        ? `Bạn sắp xóa vĩnh viễn ${pendingDriveConfirm.targets.length} ảnh (gồm cả file gốc & thumbnail) khỏi Google Drive và thư viện NC41 Lab:`
                        : `Xóa ${pendingDriveConfirm.targets.length} ảnh khỏi bộ nhớ trình duyệt?`}
                    </p>
                    <ul className="font-mono-tech space-y-1 text-[11px] text-white">
                      {pendingDriveConfirm.targets.slice(0, 5).map((item) => (
                        <li key={item.id} className="truncate">
                          • {item.displayName}
                        </li>
                      ))}
                      {pendingDriveConfirm.targets.length > 5 && (
                        <li className="text-[#9A9A9A]">
                          ... và {pendingDriveConfirm.targets.length - 5} file
                          khác
                        </li>
                      )}
                    </ul>
                  </>
                )}

                {pendingDriveConfirm.type === 'CLEAR_ALL_PHOTOS' && (
                  <>
                    <p className="mb-2">
                      Hành động này sẽ xóa vĩnh viễn toàn bộ{' '}
                      <span className="font-mono-tech font-semibold text-white">
                        {pendingDriveConfirm.count} ảnh
                      </span>{' '}
                      trong thư mục NC41 Lab trên Google Drive và cơ sở dữ liệu.
                      Không thể hoàn tác.
                    </p>
                    {pendingDriveConfirm.sampleNames.length > 0 && (
                      <ul className="font-mono-tech space-y-1 text-[11px] text-white">
                        {pendingDriveConfirm.sampleNames.map((name, i) => (
                          <li key={`${name}_${i}`} className="truncate">
                            • {name}
                          </li>
                        ))}
                        {pendingDriveConfirm.count >
                          pendingDriveConfirm.sampleNames.length && (
                          <li className="text-[#9A9A9A]">
                            ... và{' '}
                            {pendingDriveConfirm.count -
                              pendingDriveConfirm.sampleNames.length}{' '}
                            file khác
                          </li>
                        )}
                      </ul>
                    )}
                  </>
                )}

                {pendingDriveConfirm.type === 'REPLACE_THUMBNAIL' && (
                  <p>
                    Ảnh{' '}
                    <span className="font-mono-tech font-semibold text-white">
                      "{pendingDriveConfirm.displayName}"
                    </span>{' '}
                    đã có thumbnail cũ trên Google Drive. Xác nhận xóa thumbnail
                    cũ trên Google Drive và thay bằng ảnh xem trước mới sau khi
                    chỉnh màu?
                  </p>
                )}
              </div>
            </div>

            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={() => void cancelPendingDriveAction()}
                className="flex-1 rounded-xl border border-[#262626] bg-[#1A1A1A] py-3 text-xs font-semibold text-white"
              >
                {pendingDriveConfirm.type === 'REPLACE_THUMBNAIL'
                  ? 'Hủy (Giữ ảnh cũ)'
                  : 'Hủy'}
              </button>
              <button
                type="button"
                onClick={() => void confirmPendingDriveAction()}
                className="flex-1 rounded-xl bg-[#D93F3F] py-3 text-xs font-semibold text-white"
              >
                {pendingDriveConfirm.type === 'REPLACE_THUMBNAIL'
                  ? 'Xác nhận thay thế'
                  : 'Xác nhận xóa'}
              </button>
            </div>
          </div>
        )}
      </BottomSheet>
    </>
  );
}
