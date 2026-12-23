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
import { Link } from 'react-router-dom';

import { BottomSheet } from '@/components/BottomSheet';
import { GoogleGlyph } from '@/components/GoogleGlyph';
import { Nc41Logo } from '@/components/Nc41Logo';
import {
  formatStorageBytes,
  useAccountActions,
} from '@/hooks/useAccountActions';
import { useAuthStore } from '@/store/useAuthStore';

export function AccountSheet() {
  const open = useAuthStore((s) => s.accountSheetOpen);
  const setOpen = useAuthStore((s) => s.setAccountSheetOpen);
  const account = useAccountActions(open);

  const handleClose = () => {
    account.setEditingName(false);
    account.clearAuthError();
    setOpen(false);
  };

  return (
    <BottomSheet
      open={open}
      onClose={handleClose}
      title={
        account.isAuthenticated
          ? 'Tài khoản & Google Drive'
          : 'Đăng nhập NC41 Lab'
      }
    >
      {!account.isAuthenticated || !account.user ? (
        <div className="flex flex-col gap-4">
          <div className="rounded-2xl border border-[#262626] bg-[#121212] p-4">
            <div className="mb-3 flex items-center gap-3">
              <Nc41Logo size="md" />
              <div>
                <p className="text-sm font-semibold text-white">NC41 Lab</p>
                <p className="text-xs text-[#8A8A8A]">
                  Đồng bộ công thức màu & lưu ảnh trên Drive
                </p>
              </div>
            </div>
            <p className="text-xs leading-relaxed text-[#9A9A9A]">
              Đăng nhập bằng Google để đồng bộ công thức tùy chỉnh và tự động
              sao lưu ảnh RAW/thumbnail vào thư mục{' '}
              <span className="font-mono-tech text-white">NC41 Lab</span> trên
              Google Drive cá nhân của bạn. Các công thức ở chế độ khách sẽ tự
              động được đồng bộ lên tài khoản.
            </p>
          </div>

          {account.authError && (
            <div className="rounded-xl border border-[#D93F3F]/40 bg-[#D93F3F]/10 px-3.5 py-2.5 text-xs text-[#FF8A8A]">
              {account.authError}
            </div>
          )}

          <button
            type="button"
            disabled={
              account.isSigningIn || account.waitingAction === 'signin'
            }
            onClick={() => void account.handleGoogleSignIn()}
            className="flex w-full items-center justify-center gap-2.5 rounded-2xl bg-white py-3.5 text-sm font-semibold text-black active:opacity-85 disabled:opacity-60"
          >
            {account.waitingAction === 'signin' ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Đang kết nối máy chủ...
              </>
            ) : account.isSigningIn ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Đang xác thực Google...
              </>
            ) : (
              <>
                <GoogleGlyph className="h-4 w-4" />
                Tiếp tục với Google
              </>
            )}
          </button>

          <p className="text-center text-xs leading-relaxed text-[#7A7A7A]">
            Khi tiếp tục, bạn đồng ý với{' '}
            <Link
              to="/terms"
              onClick={() => setOpen(false)}
              className="text-[#C8C8C8] underline underline-offset-4 hover:text-white"
            >
              Điều khoản dịch vụ
            </Link>{' '}
            và{' '}
            <Link
              to="/privacy"
              onClick={() => setOpen(false)}
              className="text-[#C8C8C8] underline underline-offset-4 hover:text-white"
            >
              Chính sách quyền riêng tư
            </Link>
            .
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-3.5">
          {/* Profile Card */}
          <div className="flex items-center gap-3 rounded-2xl border border-[#262626] bg-[#121212] p-3.5">
            {account.safeAvatar ? (
              <img
                src={account.safeAvatar}
                alt={account.user.displayName}
                referrerPolicy="no-referrer"
                className="h-11 w-11 shrink-0 rounded-full border border-[#2A2A2A] object-cover"
              />
            ) : (
              <div className="font-mono-tech flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#2A2A2A] bg-[#1F1F1F] text-xs font-semibold text-white">
                {account.initials}
              </div>
            )}

            <div className="min-w-0 flex-1">
              {account.editingName ? (
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={account.nameInput}
                    onChange={(e) =>
                      account.setNameInput(e.target.value.slice(0, 48))
                    }
                    maxLength={48}
                    autoFocus
                    className="w-full rounded-lg border border-[#3A3A3A] bg-black px-2.5 py-1 text-xs text-white outline-none focus:border-white"
                  />
                  <button
                    type="button"
                    disabled={account.savingName}
                    onClick={() => void account.handleSaveName()}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white text-black"
                    aria-label="Lưu tên"
                  >
                    {account.savingName ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Check className="h-3.5 w-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => account.setEditingName(false)}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#262626] bg-[#1A1A1A] text-white"
                    aria-label="Hủy"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-1.5">
                  <p className="truncate text-sm font-semibold text-white">
                    {account.user.displayName}
                  </p>
                  <button
                    type="button"
                    onClick={account.startEditingName}
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[#7A7A7A] active:bg-[#1A1A1A] active:text-white"
                    aria-label="Đổi tên hiển thị"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
              <p className="font-mono-tech truncate text-xs text-[#7A7A7A]">
                {account.user.email}
              </p>
            </div>
          </div>

          {account.authError && (
            <div className="rounded-xl border border-[#D93F3F]/40 bg-[#D93F3F]/10 px-3.5 py-2.5 text-xs text-[#FF8A8A]">
              {account.authError}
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
              {account.hasDriveToken ? (
                <button
                  type="button"
                  disabled={account.waitingAction === 'quota'}
                  onClick={() => void account.handleRefreshQuota()}
                  className="font-mono-tech flex items-center gap-1 text-xs text-[#9A9A9A] active:text-white disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-3 w-3 ${account.waitingAction === 'quota' ? 'animate-spin' : ''}`}
                  />
                  Cập nhật
                </button>
              ) : (
                <span className="font-mono-tech text-xs text-amber-400">
                  Cần kết nối lại
                </span>
              )}
            </div>

            {!account.hasDriveToken ? (
              <div className="flex flex-col gap-2.5">
                <p className="text-xs leading-relaxed text-[#9A9A9A]">
                  Kết nối Google Drive để tự động đồng bộ ảnh gốc, thumbnail và
                  nhập ảnh trực tiếp từ Drive mà không cần xác thực lại sau mỗi
                  lần tải lại trang.
                </p>
                <button
                  type="button"
                  disabled={
                    account.isReconnectingDrive ||
                    account.waitingAction === 'reconnect'
                  }
                  onClick={() => void account.handleReconnectDrive()}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-white py-2.5 text-xs font-semibold text-black active:opacity-85 disabled:opacity-60"
                >
                  {account.isReconnectingDrive ||
                  account.waitingAction === 'reconnect' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Cloud className="h-3.5 w-3.5" />
                  )}
                  {account.waitingAction === 'reconnect'
                    ? 'Đang kết nối máy chủ...'
                    : 'Kết nối Google Drive'}
                </button>
              </div>
            ) : (
              <div className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#7A7A7A]">NC41 Lab đã dùng</span>
                  <span className="font-mono-tech font-medium text-white">
                    {formatStorageBytes(
                      account.driveQuota?.nc41UsedBytes ??
                        account.user.storageUsedBytes
                    )}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={
                    account.isDisconnectingDrive ||
                    account.waitingAction === 'disconnect'
                  }
                  onClick={() => void account.handleDisconnectDrive()}
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#262626] bg-[#1A1A1A] py-2 text-xs font-medium text-[#B8B8B8] active:opacity-80 disabled:opacity-50"
                >
                  {account.isDisconnectingDrive ||
                  account.waitingAction === 'disconnect' ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <CloudOff className="h-3 w-3" />
                  )}
                  {account.isDisconnectingDrive ||
                  account.waitingAction === 'disconnect'
                    ? 'Đang ngắt kết nối...'
                    : 'Ngắt kết nối Google Drive'}
                </button>
              </div>
            )}
          </div>

          {/* Sync Unsynced Local Photos if any */}
          {account.unsyncedEdits.length > 0 && (
            <button
              type="button"
              disabled={
                account.uploadingUnsynced || account.waitingAction === 'upload'
              }
              onClick={() => void account.handleUploadAllUnsynced()}
              className="flex items-center justify-between rounded-xl border border-[#262626] bg-[#1A1A1A] px-3.5 py-3 text-left active:opacity-80 disabled:opacity-50"
            >
              <div className="flex items-center gap-2.5">
                {account.uploadingUnsynced ||
                account.waitingAction === 'upload' ? (
                  <Loader2 className="h-4 w-4 animate-spin text-white" />
                ) : (
                  <CloudUpload className="h-4 w-4 text-white" />
                )}
                <div>
                  <p className="text-xs font-semibold text-white">
                    Đồng bộ {account.unsyncedEdits.length} ảnh cục bộ lên Drive
                  </p>
                  <p className="text-xs text-[#7A7A7A]">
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
              disabled={
                account.isSyncingCloud || account.waitingAction === 'sync'
              }
              onClick={() => void account.handleSyncNow()}
              className="flex items-center justify-center gap-1.5 rounded-xl border border-[#262626] bg-[#1A1A1A] py-2.5 text-xs font-semibold text-white active:opacity-80 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${
                  account.isSyncingCloud || account.waitingAction === 'sync'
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
                account.requestClearAllCloudPhotos();
              }}
              className="flex items-center justify-center gap-1.5 rounded-xl border border-[#D93F3F]/35 bg-[#D93F3F]/10 py-2.5 text-xs font-semibold text-[#FF7A7A] active:opacity-80"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Xóa thư viện Drive
            </button>
          </div>

          <button
            type="button"
            onClick={() => void account.handleSignOut(() => setOpen(false))}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#262626] bg-black py-3 text-xs font-semibold text-[#B8B8B8] active:bg-[#121212] active:text-white"
          >
            <LogOut className="h-3.5 w-3.5" />
            Đăng xuất
          </button>

          <div className="flex items-center justify-center gap-3 pt-1 text-xs text-[#7A7A7A]">
            <Link
              to="/privacy"
              onClick={() => setOpen(false)}
              className="underline underline-offset-4 hover:text-white"
            >
              Chính sách quyền riêng tư
            </Link>
            <span aria-hidden="true">·</span>
            <Link
              to="/terms"
              onClick={() => setOpen(false)}
              className="underline underline-offset-4 hover:text-white"
            >
              Điều khoản dịch vụ
            </Link>
          </div>
        </div>
      )}
    </BottomSheet>
  );
}
