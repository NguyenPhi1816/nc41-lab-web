import {
  AlertTriangle,
  Bookmark,
  Check,
  ChevronRight,
  CloudOff,
  CloudUpload,
  Cpu,
  Database,
  Edit3,
  HardDrive,
  Loader2,
  LogOut,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import { BottomSheet } from '@/components/BottomSheet';
import { DarkroomBottomNav } from '@/components/DarkroomBottomNav';
import { GoogleGlyph } from '@/components/GoogleGlyph';
import { Nc41Logo } from '@/components/Nc41Logo';
import {
  formatStorageBytes,
  useAccountActions,
} from '@/hooks/useAccountActions';
import { useDarkroomStore } from '@/store/useDarkroomStore';

export function UserPage() {
  const navigate = useNavigate();
  const recipes = useDarkroomStore((s) => s.recipes);
  const recentEdits = useDarkroomStore((s) => s.recentEdits);
  const cacheSizeMb = useDarkroomStore((s) => s.cacheSizeMb);
  const setActiveHomeTab = useDarkroomStore((s) => s.setActiveHomeTab);
  const clearRecentCache = useDarkroomStore((s) => s.clearRecentCache);

  const account = useAccountActions(true);
  const [confirmClearCacheOpen, setConfirmClearCacheOpen] = useState(false);
  const [clearingCache, setClearingCache] = useState(false);

  const handleConfirmClearCache = async () => {
    if (clearingCache) return;
    setClearingCache(true);
    try {
      await clearRecentCache();
      setConfirmClearCacheOpen(false);
    } finally {
      setClearingCache(false);
    }
  };

  const driveUsedText = formatStorageBytes(
    account.driveQuota?.nc41UsedBytes ?? account.user?.storageUsedBytes
  );

  return (
    <div className="flex h-dvh flex-col bg-black">
      {/* Top Page Header */}
      <header className="flex h-13 shrink-0 items-center justify-between border-b border-[#262626] px-4">
        <div className="flex items-center gap-2.5">
          <Nc41Logo size="sm" />
          <h1 className="text-[17px] font-semibold tracking-tight text-white">
            Tài khoản
          </h1>
        </div>
      </header>

      {/* Scrollable Body */}
      <main className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-4 py-4">
        <div className="flex flex-col gap-5">
          {/* Account / Profile Section */}
          {!account.isAuthenticated || !account.user ? (
            <section className="flex flex-col gap-3 rounded-2xl border border-[#262626] bg-[#121212] p-4">
              <div className="flex items-center gap-3">
                <Nc41Logo size="md" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-white">
                    Đăng nhập NC41 Lab
                  </p>
                  <p className="text-xs text-[#8A8A8A]">
                    Đồng bộ công thức màu & lưu ảnh trên Drive
                  </p>
                </div>
              </div>

              <p className="text-xs leading-relaxed text-[#9A9A9A]">
                Đăng nhập bằng Google để đồng bộ công thức tùy chỉnh và tự động
                sao lưu ảnh RAW/thumbnail vào thư mục{' '}
                <span className="font-mono-tech text-white">NC41 Lab</span> trên
                Google Drive cá nhân.
              </p>

              {account.authError && (
                <div className="rounded-xl border border-[#D93F3F]/40 bg-[#D93F3F]/10 px-3 py-2 text-xs text-[#FF8A8A]">
                  {account.authError}
                </div>
              )}

              <button
                type="button"
                disabled={
                  account.isSigningIn || account.waitingAction === 'signin'
                }
                onClick={() => void account.handleGoogleSignIn()}
                className="flex w-full items-center justify-center gap-2.5 rounded-xl bg-white py-3 text-sm font-semibold text-black active:opacity-85 disabled:opacity-60"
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
            </section>
          ) : (
            <>
              {/* Profile Card */}
              <section className="flex flex-col gap-3">
                <div className="flex items-center gap-3 rounded-2xl border border-[#262626] bg-[#121212] p-3.5">
                  {account.safeAvatar ? (
                    <img
                      src={account.safeAvatar}
                      alt={account.user.displayName}
                      referrerPolicy="no-referrer"
                      className="h-12 w-12 shrink-0 rounded-full border border-[#2A2A2A] object-cover"
                    />
                  ) : (
                    <div className="font-mono-tech flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-[#2A2A2A] bg-[#1F1F1F] text-sm font-semibold text-white">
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
                          className="w-full rounded-lg border border-[#3A3A3A] bg-black px-2.5 py-1 text-sm text-white outline-none focus:border-white"
                        />
                        <button
                          type="button"
                          disabled={account.savingName}
                          onClick={() => void account.handleSaveName()}
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white text-black"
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
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#262626] bg-[#1A1A1A] text-white"
                          aria-label="Hủy"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <p className="truncate text-base font-semibold text-white">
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
              </section>

              {/* Google Drive & Sync Grouped List */}
              <section className="flex flex-col gap-2">
                <h2 className="font-mono-tech px-1 text-xs font-medium uppercase tracking-wider text-[#7A7A7A]">
                  Google Drive
                </h2>

                <div className="divide-y divide-[#222222] overflow-hidden rounded-2xl border border-[#262626] bg-[#121212]">
                  {/* Drive Status & Storage Row */}
                  <div className="flex items-center justify-between gap-3 px-4 py-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <HardDrive className="h-4 w-4 shrink-0 text-[#9A9A9A]" />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-white">
                          Google Drive
                        </p>
                        <p
                          className={`text-xs ${
                            account.hasDriveToken
                              ? 'text-[#7A7A7A]'
                              : 'text-amber-400'
                          }`}
                        >
                          {account.hasDriveToken
                            ? `Đã dùng ${driveUsedText}`
                            : 'Chưa kết nối · Cần xác thực lại'}
                        </p>
                      </div>
                    </div>

                    {account.hasDriveToken ? (
                      <button
                        type="button"
                        disabled={account.waitingAction === 'quota'}
                        onClick={() => void account.handleRefreshQuota()}
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#9A9A9A] active:bg-[#1A1A1A] active:text-white disabled:opacity-50"
                        aria-label="Cập nhật dung lượng Drive"
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${
                            account.waitingAction === 'quota'
                              ? 'animate-spin'
                              : ''
                          }`}
                        />
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={
                          account.isReconnectingDrive ||
                          account.waitingAction === 'reconnect'
                        }
                        onClick={() => void account.handleReconnectDrive()}
                        className="shrink-0 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-black active:opacity-85 disabled:opacity-60"
                      >
                        {account.isReconnectingDrive ||
                        account.waitingAction === 'reconnect'
                          ? 'Đang nối...'
                          : 'Kết nối'}
                      </button>
                    )}
                  </div>

                  {/* Unsynced Local Photos Row */}
                  {account.unsyncedEdits.length > 0 && (
                    <button
                      type="button"
                      disabled={
                        account.uploadingUnsynced ||
                        account.waitingAction === 'upload'
                      }
                      onClick={() => void account.handleUploadAllUnsynced()}
                      className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left active:bg-[#1A1A1A] disabled:opacity-50"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <CloudUpload className="h-4 w-4 shrink-0 text-white" />
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-white">
                            Đồng bộ {account.unsyncedEdits.length} ảnh lên Drive
                          </p>
                          <p className="truncate text-xs text-[#7A7A7A]">
                            Tải file gốc & thumbnail vào NC41 Lab
                          </p>
                        </div>
                      </div>
                      {account.uploadingUnsynced ||
                      account.waitingAction === 'upload' ? (
                        <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#9A9A9A]" />
                      ) : (
                        <ChevronRight className="h-4 w-4 shrink-0 text-[#5A5A5A]" />
                      )}
                    </button>
                  )}

                  {/* Sync Now Row */}
                  <button
                    type="button"
                    disabled={
                      account.isSyncingCloud || account.waitingAction === 'sync'
                    }
                    onClick={() => void account.handleSyncNow()}
                    className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left active:bg-[#1A1A1A] disabled:opacity-50"
                  >
                    <div className="flex items-center gap-3">
                      <RefreshCw
                        className={`h-4 w-4 shrink-0 text-[#9A9A9A] ${
                          account.isSyncingCloud ||
                          account.waitingAction === 'sync'
                            ? 'animate-spin text-white'
                            : ''
                        }`}
                      />
                      <span className="text-sm font-medium text-white">
                        Đồng bộ ngay
                      </span>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-[#5A5A5A]" />
                  </button>

                  {/* Disconnect Drive Row */}
                  {account.hasDriveToken && (
                    <button
                      type="button"
                      disabled={
                        account.isDisconnectingDrive ||
                        account.waitingAction === 'disconnect'
                      }
                      onClick={() => void account.handleDisconnectDrive()}
                      className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left active:bg-[#1A1A1A] disabled:opacity-50"
                    >
                      <div className="flex items-center gap-3">
                        <CloudOff className="h-4 w-4 shrink-0 text-[#9A9A9A]" />
                        <span className="text-sm font-medium text-[#D4D4D4]">
                          {account.isDisconnectingDrive ||
                          account.waitingAction === 'disconnect'
                            ? 'Đang ngắt kết nối...'
                            : 'Ngắt kết nối Google Drive'}
                        </span>
                      </div>
                      {account.isDisconnectingDrive ||
                      account.waitingAction === 'disconnect' ? (
                        <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#9A9A9A]" />
                      ) : (
                        <ChevronRight className="h-4 w-4 shrink-0 text-[#5A5A5A]" />
                      )}
                    </button>
                  )}

                  {/* Clear Cloud Library Danger Row */}
                  <button
                    type="button"
                    onClick={() => account.requestClearAllCloudPhotos()}
                    className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left active:bg-[#1A1A1A]"
                  >
                    <div className="flex items-center gap-3">
                      <Trash2 className="h-4 w-4 shrink-0 text-[#FF7A7A]" />
                      <span className="text-sm font-medium text-[#FF7A7A]">
                        Xóa thư viện Drive
                      </span>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-[#FF7A7A]/60" />
                  </button>
                </div>
              </section>
            </>
          )}

          {/* App Settings & Cache Grouped List */}
          <section className="flex flex-col gap-2">
            <h2 className="font-mono-tech px-1 text-xs font-medium uppercase tracking-wider text-[#7A7A7A]">
              Cài đặt
            </h2>

            <div className="divide-y divide-[#222222] overflow-hidden rounded-2xl border border-[#262626] bg-[#121212]">
              <div className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="flex items-center gap-3">
                  <Cpu className="h-4 w-4 shrink-0 text-[#9A9A9A]" />
                  <span className="text-sm text-[#E5E5E5]">Bộ xử lý ảnh</span>
                </div>
                <span className="font-mono-tech text-xs font-medium text-[#9A9A9A]">
                  LibRaw · WebGL2
                </span>
              </div>

              <button
                type="button"
                onClick={() => {
                  setActiveHomeTab('RECIPES');
                  navigate('/');
                }}
                className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left active:bg-[#1A1A1A]"
              >
                <div className="flex items-center gap-3">
                  <Bookmark className="h-4 w-4 shrink-0 text-[#9A9A9A]" />
                  <span className="text-sm text-[#E5E5E5]">Công thức</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="font-mono-tech text-xs font-medium text-[#9A9A9A]">
                    {recipes.length}
                  </span>
                  <ChevronRight className="h-4 w-4 text-[#5A5A5A]" />
                </div>
              </button>

              <div className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="flex items-center gap-3">
                  <Database className="h-4 w-4 shrink-0 text-[#9A9A9A]" />
                  <span className="text-sm text-[#E5E5E5]">Bộ nhớ đệm ảnh</span>
                </div>
                <span className="font-mono-tech text-xs font-medium text-[#9A9A9A]">
                  {recentEdits.length} · {cacheSizeMb.toFixed(1)} MB
                </span>
              </div>

              <button
                type="button"
                disabled={recentEdits.length === 0}
                onClick={() => setConfirmClearCacheOpen(true)}
                className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left active:bg-[#1A1A1A] disabled:opacity-40"
              >
                <div className="flex items-center gap-3">
                  <Trash2 className="h-4 w-4 shrink-0 text-[#9A9A9A]" />
                  <span className="text-sm font-medium text-white">
                    Xóa bộ nhớ đệm
                  </span>
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-[#5A5A5A]" />
              </button>
            </div>
          </section>

          {/* Sign Out Row */}
          {account.isAuthenticated && (
            <button
              type="button"
              onClick={() => void account.handleSignOut()}
              className="flex w-full items-center justify-center gap-2 rounded-2xl border border-[#262626] bg-[#121212] py-3 text-sm font-medium text-[#FF7A7A] active:bg-[#1A1A1A]"
            >
              <LogOut className="h-4 w-4" />
              Đăng xuất
            </button>
          )}

          {/* Legal Footer */}
          <footer className="flex items-center justify-center gap-3 pb-1 text-xs text-[#7A7A7A]">
            <Link
              to="/privacy"
              className="underline underline-offset-4 hover:text-white"
            >
              Chính sách quyền riêng tư
            </Link>
            <span aria-hidden="true">·</span>
            <Link
              to="/terms"
              className="underline underline-offset-4 hover:text-white"
            >
              Điều khoản dịch vụ
            </Link>
          </footer>
        </div>
      </main>

      <DarkroomBottomNav />

      {/* Confirm Clear Cache Sheet */}
      <BottomSheet
        open={confirmClearCacheOpen}
        onClose={() => !clearingCache && setConfirmClearCacheOpen(false)}
        title="Xóa bộ nhớ đệm trình duyệt"
      >
        <div className="flex flex-col gap-4">
          <div className="flex items-start gap-3 rounded-2xl border border-[#262626] bg-[#121212] p-3.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <p className="text-xs leading-relaxed text-[#E5E5E5]">
              {account.isAuthenticated
                ? `Dọn ${cacheSizeMb.toFixed(1)} MB bộ nhớ đệm trình duyệt? Ảnh đã đồng bộ trên Google Drive vẫn được giữ nguyên.`
                : `Xóa toàn bộ ${recentEdits.length} ảnh cục bộ (${cacheSizeMb.toFixed(1)} MB) khỏi bộ nhớ đệm trình duyệt? Hành động này không thể hoàn tác.`}
            </p>
          </div>

          <div className="flex gap-2.5">
            <button
              type="button"
              disabled={clearingCache}
              onClick={() => setConfirmClearCacheOpen(false)}
              className="flex-1 rounded-xl border border-[#262626] bg-[#1A1A1A] py-3 text-xs font-semibold text-white disabled:opacity-50"
            >
              Hủy
            </button>
            <button
              type="button"
              disabled={clearingCache}
              onClick={() => void handleConfirmClearCache()}
              className="flex-1 rounded-xl bg-white py-3 text-xs font-semibold text-black disabled:opacity-60"
            >
              {clearingCache ? 'Đang xóa...' : 'Xác nhận xóa'}
            </button>
          </div>
        </div>
      </BottomSheet>
    </div>
  );
}
