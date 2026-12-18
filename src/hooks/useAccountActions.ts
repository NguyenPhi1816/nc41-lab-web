import { useEffect, useState } from 'react';

import { isSafeHttpUrl } from '@/services/googleAuth';
import { useAuthStore } from '@/store/useAuthStore';
import { useBackendStore } from '@/store/useBackendStore';
import { useDarkroomStore } from '@/store/useDarkroomStore';

export type AccountWaitingAction =
  | 'signin'
  | 'reconnect'
  | 'disconnect'
  | 'sync'
  | 'upload'
  | 'quota'
  | null;

export function formatStorageBytes(
  bytesLike: number | string | null | undefined
): string {
  const bytes = Number(bytesLike ?? 0);
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(2)} GB`;
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  const kb = bytes / 1024;
  return `${Math.max(1, Math.round(kb))} KB`;
}

/**
 * Shared state and async handlers for Google sign-in, profile editing,
 * Google Drive connection/quota, cloud sync, and sign-out.
 */
export function useAccountActions(active = true) {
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
  const [waitingAction, setWaitingAction] =
    useState<AccountWaitingAction>(null);

  const unsyncedEdits = recentEdits.filter(
    (e) => !e.syncedToCloud && !e.originalDriveFileId
  );

  useEffect(() => {
    if (active && isAuthenticated && hasDriveToken && !driveQuota) {
      void refreshDriveQuota();
    }
  }, [active, isAuthenticated, hasDriveToken, driveQuota, refreshDriveQuota]);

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

  const startEditingName = () => {
    if (!user) return;
    setNameInput(user.displayName);
    setEditingName(true);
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

  const handleSignOut = async (onDone?: () => void) => {
    await signOut();
    await resetToGuestView();
    onDone?.();
    showToast('Đã đăng xuất khỏi tài khoản Google');
  };

  const safeAvatar =
    user?.avatarUrl && isSafeHttpUrl(user.avatarUrl) ? user.avatarUrl : null;
  const initials = (user?.displayName || user?.email || 'U')
    .trim()
    .slice(0, 2)
    .toUpperCase();

  return {
    user,
    safeAvatar,
    initials,
    isAuthenticated,
    isSigningIn,
    isReconnectingDrive,
    isDisconnectingDrive,
    isSyncingCloud,
    hasDriveToken,
    driveQuota,
    authError,
    clearAuthError,
    unsyncedEdits,
    editingName,
    setEditingName,
    nameInput,
    setNameInput,
    savingName,
    uploadingUnsynced,
    waitingAction,
    startEditingName,
    handleGoogleSignIn,
    handleReconnectDrive,
    handleDisconnectDrive,
    handleSaveName,
    handleSyncNow,
    handleRefreshQuota,
    handleUploadAllUnsynced,
    handleSignOut,
    requestClearAllCloudPhotos,
  };
}
