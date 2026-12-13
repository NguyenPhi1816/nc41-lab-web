import {
  Check,
  Cloud,
  CloudOff,
  CloudUpload,
  Edit3,
  HardDrive,
  Loader2,
  LogOut,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

import { BottomSheet } from '@/components/BottomSheet';
import { Nc41Logo } from '@/components/Nc41Logo';
import { isSafeHttpUrl } from '@/services/googleAuth';
import { useAuthStore } from '@/store/useAuthStore';
import { useBackendStore } from '@/store/useBackendStore';
import { useDarkroomStore } from '@/store/useDarkroomStore';

function formatBytes(bytesLike: number | string | null | undefined): string {
  const bytes = Number(bytesLike ?? 0);
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(2)} GB`;
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  const kb = bytes / 1024;
  return `${Math.max(1, Math.round(kb))} KB`;
}

export function AccountSheet() {
  const open = useAuthStore((s) => s.accountSheetOpen);
  const setOpen = useAuthStore((s) => s.setAccountSheetOpen);
  const user = useAuthStore((s) => s.user);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const isSigningIn = useAuthStore((s) => s.isSigningIn);
  const isReconnectingDrive = useAuthStore((s) => s.isReconnectingDrive);
  const isDisconnectingDrive = useAuthStore((s) => s.isDisconnectingDrive);
  const hasDriveToken = useAuthStore((s) => s.hasDriveToken);
  const driveQuota = useAuthStore((s) => s.driveQuota);
  const authError = useAuthStore((s) => s.authError);
  const clearAuthError = useAuthStore((s) => s.clearAuthError);
  const signInWithGoogle = useAuthStore((s) => s.signInWithGoogle);
  const reconnectGoogleDrive = useAuthStore((s) => s.reconnectGoogleDrive);
  const disconnectGoogleDrive = useAuthStore((s) => s.disconnectGoogleDrive);
  const refreshProfile = useAuthStore((s) => s.refreshProfile);
  const updateProfile = useAuthStore((s) => s.updateProfile);
  const refreshDriveQuota = useAuthStore((s) => s.refreshDriveQuota);
  const signOut = useAuthStore((s) => s.signOut);

  const isSyncingCloud = useDarkroomStore((s) => s.isSyncingCloud);
  const recentEdits = useDarkroomStore((s) => s.recentEdits);
  const syncAfterLogin = useDarkroomStore((s) => s.syncAfterLogin);
  const syncFromCloud = useDarkroomStore((s) => s.syncFromCloud);
  const resetToGuestView = useDarkroomStore((s) => s.resetToGuestView);
  const uploadLocalEditToCloud = useDarkroomStore(
    (s) => s.uploadLocalEditToCloud
  );
  const requestClearAllCloudPhotos = useDarkroomStore(
    (s) => s.requestClearAllCloudPhotos
  );
  const showToast = useDarkroomStore((s) => s.showToast);
  const runWithServerReady = useBackendStore((s) => s.runWithServerReady);

  const [editingName, setEditingName] = useState(false);
  const [nameInput, setNameInput] = useState('');
  const [savingName, setSavingName] = useState(false);
  const [uploadingUnsynced, setUploadingUnsynced] = useState(false);
  const [waitingAction, setWaitingAction] = useState<
    'signin' | 'reconnect' | 'disconnect' | 'sync' | 'upload' | 'quota' | null
  >(null);

  const unsyncedEdits = recentEdits.filter(
    (e) => !e.syncedToCloud && !e.originalDriveFileId
  );

  useEffect(() => {
    if (open && isAuthenticated && hasDriveToken && !driveQuota) {
      void refreshDriveQuota();
    }
  }, [open, isAuthenticated, hasDriveToken, driveQuota, refreshDriveQuota]);

  const handleGoogleSignIn = async () => {
    if (isSigningIn || waitingAction === 'signin') return;
    setWaitingAction('signin');
    try {
      await runWithServerReady(async () => {
        setWaitingAction(null);
        const ok = await signInWithGoogle();
        if (ok) {
          await syncAfterLogin({ syncGuestRecipes: true });
          showToast('Đã đăng nhập Google & kết nối Google Drive');
        }
      });
    } finally {
      setWaitingAction((cur) => (cur === 'signin' ? null : cur));
    }
  };

  const handleReconnectDrive = async () => {
    if (isReconnectingDrive || waitingAction === 'reconnect') return;
    setWaitingAction('reconnect');
    try {
      await runWithServerReady(async () => {
        setWaitingAction(null);
        const ok = await reconnectGoogleDrive();
        if (ok) {
          showToast('Đã kết nối lại Google Drive');
          await syncFromCloud();
        }
      });
    } finally {
      setWaitingAction((cur) => (cur === 'reconnect' ? null : cur));
    }
  };

  const handleDisconnectDrive = async () => {
    if (isDisconnectingDrive || waitingAction === 'disconnect') return;
    setWaitingAction('disconnect');
    try {
      await runWithServerReady(async () => {
        setWaitingAction(null);
        const ok = await disconnectGoogleDrive();
        if (ok) {
          showToast('Đã ngắt kết nối Google Drive');
        }
      });
    } finally {
      setWaitingAction((cur) => (cur === 'disconnect' ? null : cur));
    }
  };

  const handleSaveName = async () => {
    const trimmed = nameInput.trim();
    if (!trimmed || savingName) return;
    setSavingName(true);
    try {
      await runWithServerReady(async () => {
        const updated = await updateProfile({ displayName: trimmed });
        if (updated) {
          setEditingName(false);
          showToast('Đã cập nhật tên hiển thị');
        }
      });
    } finally {
      setSavingName(false);
    }
  };

  const handleSyncNow = async () => {
    if (isSyncingCloud || waitingAction === 'sync') return;
    setWaitingAction('sync');
    try {
      await runWithServerReady(async () => {
        setWaitingAction(null);
        await Promise.all([
          refreshProfile(),
          syncFromCloud(),
          refreshDriveQuota(),
        ]);
        showToast('Đã đồng bộ dữ liệu tài khoản');
      });
    } finally {
      setWaitingAction((cur) => (cur === 'sync' ? null : cur));
    }
  };

  const handleRefreshQuota = async () => {
    if (waitingAction === 'quota') return;
    setWaitingAction('quota');
    try {
      await runWithServerReady(async () => {
        setWaitingAction(null);
        await refreshDriveQuota();
      });
    } finally {
      setWaitingAction((cur) => (cur === 'quota' ? null : cur));
    }
  };

  const handleUploadAllUnsynced = async () => {
    if (
      unsyncedEdits.length === 0 ||
      uploadingUnsynced ||
      waitingAction === 'upload'
    ) {
      return;
    }
    setWaitingAction('upload');
    try {
      await runWithServerReady(async () => {
        setWaitingAction(null);
        setUploadingUnsynced(true);
        try {
          for (const item of unsyncedEdits) {
            const ok = await uploadLocalEditToCloud(item.id);
            if (!ok) break;
          }
        } finally {
          setUploadingUnsynced(false);
        }
      });
    } finally {
      setWaitingAction((cur) => (cur === 'upload' ? null : cur));
    }
  };

  const handleSignOut = async () => {
    await signOut();
    await resetToGuestView();
    setOpen(false);
    showToast('Đã đăng xuất khỏi tài khoản Google');
  };

  const safeAvatar =
    user?.avatarUrl && isSafeHttpUrl(user.avatarUrl) ? user.avatarUrl : null;
  const initials = (user?.displayName || user?.email || 'U')
    .trim()
    .slice(0, 2)
    .toUpperCase();

  return (
    <BottomSheet
      open={open}
      onClose={() => {
        setEditingName(false);
        clearAuthError();
        setOpen(false);
      }}
      title={isAuthenticated ? 'Tài khoản & Google Drive' : 'Đăng nhập NC41 Lab'}
    >
      {!isAuthenticated || !user ? (
        <div className="flex flex-col gap-4">
          <div className="rounded-2xl border border-[#262626] bg-[#121212] p-4">
            <div className="mb-3 flex items-center gap-3">
              <Nc41Logo size="md" />
              <div>
                <p className="text-sm font-semibold text-white">NC41 Lab</p>
                <p className="text-[11px] text-[#8A8A8A]">
                  Đồng bộ công thức màu & lưu ảnh trên Drive
                </p>
              </div>
            </div>
            <p className="text-xs leading-relaxed text-[#9A9A9A]">
              Đăng nhập bằng Google để đồng bộ Custom Recipes và tự động sao lưu
              ảnh RAW/thumbnail vào thư mục{' '}
              <span className="font-mono-tech text-white">NC41 Lab</span> trên
              Google Drive cá nhân của bạn. Các recipe ở chế độ khách sẽ tự động
              được đồng bộ lên tài khoản.
            </p>
          </div>

          {authError && (
            <div className="rounded-xl border border-[#D93F3F]/40 bg-[#D93F3F]/10 px-3.5 py-2.5 text-xs text-[#FF8A8A]">
              {authError}
            </div>
          )}

          <button
            type="button"
            disabled={isSigningIn || waitingAction === 'signin'}
            onClick={() => void handleGoogleSignIn()}
            className="flex w-full items-center justify-center gap-2.5 rounded-2xl bg-white py-3.5 text-sm font-semibold text-black active:opacity-85 disabled:opacity-60"
          >
            {waitingAction === 'signin' ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Đang kết nối máy chủ...
              </>
            ) : isSigningIn ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Đang xác thực Google...
              </>
            ) : (
              <>
                <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47a5.53 5.53 0 0 1-2.4 3.63v3.02h3.88c2.27-2.09 3.54-5.17 3.54-8.89Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.07 7.94-2.91l-3.88-3.02c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.28v3.12A12 12 0 0 0 12 24Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.29 14.27A7.22 7.22 0 0 1 4.91 12c0-.79.14-1.56.38-2.27V6.61H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.39l4.01-3.12Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.78c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.61l4.01 3.12c.94-2.84 3.59-4.95 6.71-4.95Z"
                  />
                </svg>
                Tiếp tục với Google
              </>
            )}
          </button>

          <p className="text-center text-[11px] leading-relaxed text-[#7A7A7A]">
            Khi tiếp tục, bạn đồng ý với{' '}
            <Link
              to="/terms"
              onClick={() => setOpen(false)}
              className="text-[#C8C8C8] underline underline-offset-4 hover:text-white"
            >
              Terms of Service
            </Link>{' '}
            và{' '}
            <Link
              to="/privacy"
              onClick={() => setOpen(false)}
              className="text-[#C8C8C8] underline underline-offset-4 hover:text-white"
            >
              Privacy Policy
            </Link>
            .
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-3.5">
          {/* Profile Card */}
          <div className="flex items-center gap-3 rounded-2xl border border-[#262626] bg-[#121212] p-3.5">
            {safeAvatar ? (
              <img
                src={safeAvatar}
                alt={user.displayName}
                referrerPolicy="no-referrer"
                className="h-11 w-11 shrink-0 rounded-full border border-[#2A2A2A] object-cover"
              />
            ) : (
              <div className="font-mono-tech flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#2A2A2A] bg-[#1F1F1F] text-xs font-semibold text-white">
                {initials}
              </div>
            )}

            <div className="min-w-0 flex-1">
              {editingName ? (
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={nameInput}
                    onChange={(e) => setNameInput(e.target.value.slice(0, 48))}
                    maxLength={48}
                    autoFocus
                    className="w-full rounded-lg border border-[#3A3A3A] bg-black px-2.5 py-1 text-xs text-white outline-none focus:border-white"
                  />
                  <button
                    type="button"
                    disabled={savingName}
                    onClick={() => void handleSaveName()}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white text-black"
                    aria-label="Lưu tên"
                  >
                    {savingName ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Check className="h-3.5 w-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingName(false)}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#262626] bg-[#1A1A1A] text-white"
                    aria-label="Hủy"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-1.5">
                  <p className="truncate text-sm font-semibold text-white">
                    {user.displayName}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setNameInput(user.displayName);
                      setEditingName(true);
                    }}
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[#7A7A7A] active:bg-[#1A1A1A] active:text-white"
                    aria-label="Đổi tên hiển thị"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
              <p className="font-mono-tech truncate text-[11px] text-[#7A7A7A]">
                {user.email}
              </p>
            </div>
          </div>

          {authError && (
            <div className="rounded-xl border border-[#D93F3F]/40 bg-[#D93F3F]/10 px-3.5 py-2.5 text-xs text-[#FF8A8A]">
              {authError}
            </div>
          )}

          {/* Google Drive Connection & Quota */}
          <div className="rounded-2xl border border-[#262626] bg-[#121212] p-3.5">
            <div className="mb-2.5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <HardDrive className="h-4 w-4 text-white" />
                <span className="text-xs font-semibold text-white">
                  Google Drive
                </span>
              </div>
              {hasDriveToken ? (
                <button
                  type="button"
                  disabled={waitingAction === 'quota'}
                  onClick={() => void handleRefreshQuota()}
                  className="font-mono-tech flex items-center gap-1 text-[10px] text-[#9A9A9A] active:text-white disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-3 w-3 ${waitingAction === 'quota' ? 'animate-spin' : ''}`}
                  />
                  Cập nhật
                </button>
              ) : (
                <span className="font-mono-tech text-[10px] text-amber-400">
                  Cần kết nối lại
                </span>
              )}
            </div>

            {!hasDriveToken ? (
              <div className="flex flex-col gap-2.5">
                <p className="text-[11px] leading-relaxed text-[#9A9A9A]">
                  Kết nối Google Drive để tự động đồng bộ ảnh gốc, thumbnail và
                  import ảnh trực tiếp từ Drive mà không cần xác thực lại sau mỗi
                  lần tải lại trang.
                </p>
                <button
                  type="button"
                  disabled={
                    isReconnectingDrive || waitingAction === 'reconnect'
                  }
                  onClick={() => void handleReconnectDrive()}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-white py-2.5 text-xs font-semibold text-black active:opacity-85 disabled:opacity-60"
                >
                  {isReconnectingDrive || waitingAction === 'reconnect' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Cloud className="h-3.5 w-3.5" />
                  )}
                  {waitingAction === 'reconnect'
                    ? 'Đang kết nối máy chủ...'
                    : 'Kết nối Google Drive'}
                </button>
              </div>
            ) : (
              <div className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[#7A7A7A]">NC41 Lab đã dùng</span>
                  <span className="font-mono-tech font-medium text-white">
                    {formatBytes(
                      driveQuota?.nc41UsedBytes ?? user.storageUsedBytes
                    )}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={
                    isDisconnectingDrive || waitingAction === 'disconnect'
                  }
                  onClick={() => void handleDisconnectDrive()}
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#262626] bg-[#1A1A1A] py-2 text-[11px] font-medium text-[#B8B8B8] active:opacity-80 disabled:opacity-50"
                >
                  {isDisconnectingDrive || waitingAction === 'disconnect' ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <CloudOff className="h-3 w-3" />
                  )}
                  {isDisconnectingDrive || waitingAction === 'disconnect'
                    ? 'Đang ngắt kết nối...'
                    : 'Ngắt kết nối Google Drive'}
                </button>
              </div>
            )}
          </div>

          {/* Sync Unsynced Local Photos if any */}
          {unsyncedEdits.length > 0 && (
            <button
              type="button"
              disabled={uploadingUnsynced || waitingAction === 'upload'}
              onClick={() => void handleUploadAllUnsynced()}
              className="flex items-center justify-between rounded-xl border border-[#262626] bg-[#1A1A1A] px-3.5 py-3 text-left active:opacity-80 disabled:opacity-50"
            >
              <div className="flex items-center gap-2.5">
                {uploadingUnsynced || waitingAction === 'upload' ? (
                  <Loader2 className="h-4 w-4 animate-spin text-white" />
                ) : (
                  <CloudUpload className="h-4 w-4 text-white" />
                )}
                <div>
                  <p className="text-xs font-semibold text-white">
                    Đồng bộ {unsyncedEdits.length} ảnh cục bộ lên Drive
                  </p>
                  <p className="text-[11px] text-[#7A7A7A]">
                    Tải file gốc & thumbnail vào thư mục NC41 Lab
                  </p>
                </div>
              </div>
            </button>
          )}

          {/* Action Row */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={isSyncingCloud || waitingAction === 'sync'}
              onClick={() => void handleSyncNow()}
              className="flex items-center justify-center gap-1.5 rounded-xl border border-[#262626] bg-[#1A1A1A] py-2.5 text-xs font-semibold text-white active:opacity-80 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${
                  isSyncingCloud || waitingAction === 'sync'
                    ? 'animate-spin'
                    : ''
                }`}
              />
              Đồng bộ ngay
            </button>

            <button
              type="button"
              onClick={() => {
                setOpen(false);
                requestClearAllCloudPhotos();
              }}
              className="flex items-center justify-center gap-1.5 rounded-xl border border-[#D93F3F]/35 bg-[#D93F3F]/10 py-2.5 text-xs font-semibold text-[#FF7A7A] active:opacity-80"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Xóa thư viện Drive
            </button>
          </div>

          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#262626] bg-black py-3 text-xs font-semibold text-[#B8B8B8] active:bg-[#121212] active:text-white"
          >
            <LogOut className="h-3.5 w-3.5" />
            Đăng xuất
          </button>

          <div className="flex items-center justify-center gap-3 pt-1 text-[11px] text-[#7A7A7A]">
            <Link
              to="/privacy"
              onClick={() => setOpen(false)}
              className="underline underline-offset-4 hover:text-white"
            >
              Privacy Policy
            </Link>
            <span aria-hidden="true">·</span>
            <Link
              to="/terms"
              onClick={() => setOpen(false)}
              className="underline underline-offset-4 hover:text-white"
            >
              Terms of Service
            </Link>
          </div>
        </div>
      )}
    </BottomSheet>
  );
}
