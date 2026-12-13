import { create } from 'zustand';

import {
  requestGoogleAccessToken,
  requestGoogleAuthorizationCode,
} from '@/services/googleAuth';
import {
  ApiError,
  clearAllInMemoryTokens,
  getFreshInMemoryGoogleToken,
  getInMemoryAccessToken,
  getInMemoryGoogleToken,
  hasActiveGoogleDriveToken,
  isDriveAccessAvailable,
  nc41ApiClient,
  registerApiClientHooks,
  setInMemoryAuthTokens,
  setInMemoryGoogleToken,
  setServerDriveConnected,
} from '@/services/nc41ApiClient';
import {
  ensureServerReady,
  useBackendStore,
} from '@/store/useBackendStore';
import type {
  AuthUser,
  DriveQuotaResponse,
  GoogleAuthConfigResponse,
  HealthResponse,
} from '@/types/api';

interface AuthStoreState {
  user: AuthUser | null;
  isAuthenticated: boolean;
  isRestoringSession: boolean;
  isSigningIn: boolean;
  isReconnectingDrive: boolean;
  isDisconnectingDrive: boolean;
  hasDriveToken: boolean;
  driveReauthRequired: boolean;
  driveReauthReason: string | null;
  driveQuota: DriveQuotaResponse | null;
  googleConfig: GoogleAuthConfigResponse | null;
  health: HealthResponse | null;
  authError: string | null;
  accountSheetOpen: boolean;

  setAccountSheetOpen: (open: boolean) => void;
  clearAuthError: () => void;
  dismissDriveReauth: () => void;
  triggerDriveReauth: (reason: string) => void;

  bootstrapSession: () => Promise<boolean>;
  fetchGoogleConfig: (forceRefresh?: boolean) => Promise<GoogleAuthConfigResponse>;
  signInWithGoogle: () => Promise<boolean>;
  reconnectGoogleDrive: () => Promise<boolean>;
  disconnectGoogleDrive: () => Promise<boolean>;
  ensureGoogleDriveAccessToken: () => Promise<{
    accessToken: string | null;
    justSignedIn: boolean;
  }>;
  refreshProfile: () => Promise<AuthUser | null>;
  updateProfile: (patch: {
    displayName?: string;
    avatarUrl?: string | null;
  }) => Promise<AuthUser | null>;
  refreshDriveQuota: () => Promise<DriveQuotaResponse | null>;
  checkHealth: () => Promise<HealthResponse | null>;
  signOut: () => Promise<void>;
}

let bootstrapPromise: Promise<boolean> | null = null;

function isUserDriveConnected(user: AuthUser | null | undefined): boolean {
  return Boolean(user?.driveConnected);
}

export const useAuthStore = create<AuthStoreState>((set, get) => {
  registerApiClientHooks({
    onSessionRefreshed: (session) => {
      const serverConnected = isUserDriveConnected(session.user);
      setServerDriveConnected(serverConnected);
      set({
        user: session.user,
        isAuthenticated: true,
        hasDriveToken: serverConnected || hasActiveGoogleDriveToken(),
      });
    },
    onSessionExpired: () => {
      clearAllInMemoryTokens();
      set({
        user: null,
        isAuthenticated: false,
        hasDriveToken: false,
        driveQuota: null,
        driveReauthRequired: false,
        driveReauthReason: null,
      });
    },
    onDriveAuthRequired: (reason) => {
      setServerDriveConnected(false);
      setInMemoryGoogleToken(null);
      set((state) => ({
        user: state.user ? { ...state.user, driveConnected: false } : null,
        hasDriveToken: false,
        driveReauthRequired: true,
        driveReauthReason: reason,
      }));
    },
  });

  const syncFoldersAndQuotaInBackground = () => {
    void (async () => {
      try {
        const folders = await nc41ApiClient.ensureDriveFolders();
        set((state) => ({
          user: state.user
            ? {
                ...state.user,
                driveRootFolderId: folders.rootFolderId,
                driveOriginalsFolderId: folders.originalsFolderId,
                driveThumbnailsFolderId: folders.thumbnailsFolderId,
              }
            : null,
        }));
      } catch {
        // Non-blocking: backend already ensures folders on login
      }
      await get().refreshDriveQuota();
    })();
  };

  return {
    user: null,
    isAuthenticated: false,
    isRestoringSession: false,
    isSigningIn: false,
    isReconnectingDrive: false,
    isDisconnectingDrive: false,
    hasDriveToken: false,
    driveReauthRequired: false,
    driveReauthReason: null,
    driveQuota: null,
    googleConfig: null,
    health: null,
    authError: null,
    accountSheetOpen: false,

    setAccountSheetOpen: (open) => set({ accountSheetOpen: open }),
    clearAuthError: () => set({ authError: null }),
    dismissDriveReauth: () =>
      set({ driveReauthRequired: false, driveReauthReason: null }),
    triggerDriveReauth: (reason) => {
      setServerDriveConnected(false);
      setInMemoryGoogleToken(null);
      set((state) => ({
        user: state.user ? { ...state.user, driveConnected: false } : null,
        hasDriveToken: false,
        driveReauthRequired: true,
        driveReauthReason: reason,
      }));
    },

    fetchGoogleConfig: async (forceRefresh = false) => {
      const cached = get().googleConfig;
      if (
        !forceRefresh &&
        cached?.clientId &&
        cached?.pickerAppId &&
        typeof cached?.supportsOfflineDrive === 'boolean'
      ) {
        return cached;
      }
      const config = await nc41ApiClient.getGoogleAuthConfig();
      set({ googleConfig: config });
      return config;
    },

    bootstrapSession: async () => {
      if (get().isAuthenticated && getInMemoryAccessToken()) {
        return true;
      }
      if (bootstrapPromise) return bootstrapPromise;

      bootstrapPromise = (async () => {
        set({ isRestoringSession: true });
        try {
          if (useBackendStore.getState().status !== 'ready') {
            const ready = await ensureServerReady();
            if (!ready) {
              set({ isRestoringSession: false });
              return false;
            }
          }

          if (get().isAuthenticated && getInMemoryAccessToken()) {
            set({ isRestoringSession: false });
            return true;
          }

          const refreshed = await nc41ApiClient.refresh();
          if (refreshed?.user && refreshed.accessToken) {
            const serverConnected = isUserDriveConnected(refreshed.user);
            setServerDriveConnected(serverConnected);
            const driveReady = serverConnected || hasActiveGoogleDriveToken();
            set({
              user: refreshed.user,
              isAuthenticated: true,
              hasDriveToken: driveReady,
              driveReauthRequired: false,
              driveReauthReason: null,
              isRestoringSession: false,
            });
            if (driveReady) {
              void get().refreshDriveQuota();
            }
            return true;
          }
          setServerDriveConnected(false);
          set({
            user: null,
            isAuthenticated: false,
            hasDriveToken: false,
            driveQuota: null,
            driveReauthRequired: false,
            driveReauthReason: null,
            isRestoringSession: false,
          });
          return false;
        } catch {
          setServerDriveConnected(false);
          set({
            user: null,
            isAuthenticated: false,
            hasDriveToken: false,
            driveQuota: null,
            driveReauthRequired: false,
            driveReauthReason: null,
            isRestoringSession: false,
          });
          return false;
        } finally {
          bootstrapPromise = null;
        }
      })();
      return bootstrapPromise;
    },

    signInWithGoogle: async () => {
      if (get().isSigningIn) return false;
      set({ isSigningIn: true, authError: null });
      try {
        const ready = await ensureServerReady();
        if (!ready) {
          set({ isSigningIn: false });
          return false;
        }
        const config = await get().fetchGoogleConfig();

        if (config.supportsOfflineDrive) {
          const authorizationCode = await requestGoogleAuthorizationCode(
            config,
            { prompt: 'consent' }
          );
          const session = await nc41ApiClient.loginWithGoogleCode(
            authorizationCode,
            true
          );

          setInMemoryAuthTokens({
            accessToken: session.accessToken,
            refreshToken: session.refreshToken ?? null,
          });
          setInMemoryGoogleToken(null);
          const driveConnected =
            session.user.driveConnected !== undefined
              ? Boolean(session.user.driveConnected)
              : true;
          setServerDriveConnected(driveConnected);

          set({
            user: { ...session.user, driveConnected },
            isAuthenticated: true,
            hasDriveToken: driveConnected,
            driveReauthRequired: false,
            driveReauthReason: null,
            isSigningIn: false,
            authError: null,
          });

          if (driveConnected) {
            syncFoldersAndQuotaInBackground();
          }
          return true;
        }

        // Legacy fallback when backend supportsOfflineDrive === false
        const { accessToken: googleAccessToken, expiresInSec } =
          await requestGoogleAccessToken(config, { prompt: 'consent' });

        const session = await nc41ApiClient.loginWithGoogle(
          googleAccessToken,
          true
        );

        setInMemoryAuthTokens({
          accessToken: session.accessToken,
          refreshToken: session.refreshToken ?? null,
        });
        setInMemoryGoogleToken(googleAccessToken, expiresInSec);
        setServerDriveConnected(Boolean(session.user.driveConnected));

        set({
          user: session.user,
          isAuthenticated: true,
          hasDriveToken: true,
          driveReauthRequired: false,
          driveReauthReason: null,
          isSigningIn: false,
          authError: null,
        });

        syncFoldersAndQuotaInBackground();
        return true;
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Đăng nhập Google không thành công.';
        set({
          isSigningIn: false,
          authError: message,
        });
        return false;
      }
    },

    reconnectGoogleDrive: async () => {
      if (get().isReconnectingDrive) return false;
      set({ isReconnectingDrive: true, authError: null });
      try {
        const ready = await ensureServerReady();
        if (!ready) {
          set({ isReconnectingDrive: false });
          return false;
        }
        const config = await get().fetchGoogleConfig();
        const currentUser = get().user;
        const emailHint = currentUser?.email;

        if (config.supportsOfflineDrive) {
          const authorizationCode = await requestGoogleAuthorizationCode(
            config,
            {
              prompt:
                currentUser?.driveConnected === false ? 'consent' : 'consent',
              loginHint: emailHint,
            }
          );

          const session = await nc41ApiClient.loginWithGoogleCode(
            authorizationCode,
            true
          );

          setInMemoryAuthTokens({
            accessToken: session.accessToken,
            refreshToken: session.refreshToken ?? null,
          });
          setInMemoryGoogleToken(null);
          const driveConnected =
            session.user.driveConnected !== undefined
              ? Boolean(session.user.driveConnected)
              : true;
          setServerDriveConnected(driveConnected);

          set({
            user: { ...session.user, driveConnected },
            isAuthenticated: true,
            hasDriveToken: driveConnected,
            driveReauthRequired: false,
            driveReauthReason: null,
            isReconnectingDrive: false,
            authError: null,
          });

          if (driveConnected) {
            try {
              const folders = await nc41ApiClient.ensureDriveFolders();
              set((state) => ({
                user: state.user
                  ? {
                      ...state.user,
                      driveRootFolderId: folders.rootFolderId,
                      driveOriginalsFolderId: folders.originalsFolderId,
                      driveThumbnailsFolderId: folders.thumbnailsFolderId,
                    }
                  : null,
              }));
            } catch {
              // ignore if folders already ensured
            }
            await get().refreshDriveQuota();
          }
          return driveConnected;
        }

        // Legacy fallback when supportsOfflineDrive === false
        const { accessToken: googleAccessToken, expiresInSec } =
          await requestGoogleAccessToken(config, {
            prompt: '',
            loginHint: emailHint,
          });

        setInMemoryGoogleToken(googleAccessToken, expiresInSec);
        set({
          hasDriveToken: true,
          driveReauthRequired: false,
          driveReauthReason: null,
          isReconnectingDrive: false,
        });

        try {
          const folders = await nc41ApiClient.ensureDriveFolders();
          set((state) => ({
            user: state.user
              ? {
                  ...state.user,
                  driveRootFolderId: folders.rootFolderId,
                  driveOriginalsFolderId: folders.originalsFolderId,
                  driveThumbnailsFolderId: folders.thumbnailsFolderId,
                }
              : null,
          }));
        } catch {
          // ignore if folders already ensured
        }
        await get().refreshDriveQuota();
        return true;
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Không thể kết nối lại Google Drive.';
        set({
          isReconnectingDrive: false,
          authError: message,
        });
        return false;
      }
    },

    disconnectGoogleDrive: async () => {
      if (!get().isAuthenticated || get().isDisconnectingDrive) return false;
      set({ isDisconnectingDrive: true, authError: null });
      try {
        const ready = await ensureServerReady();
        if (!ready) {
          set({ isDisconnectingDrive: false });
          return false;
        }
        const res = await nc41ApiClient.disconnectGoogleDrive();
        setInMemoryGoogleToken(null);
        setServerDriveConnected(false);
        set((state) => ({
          user: res.user
            ? { ...res.user, driveConnected: false }
            : state.user
              ? { ...state.user, driveConnected: false }
              : null,
          hasDriveToken: false,
          driveQuota: null,
          driveReauthRequired: false,
          driveReauthReason: null,
          isDisconnectingDrive: false,
        }));
        return true;
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Không thể ngắt kết nối Google Drive.';
        set({
          isDisconnectingDrive: false,
          authError: message,
        });
        return false;
      }
    },

    ensureGoogleDriveAccessToken: async () => {
      let justSignedIn = false;

      if (!get().isAuthenticated) {
        const signedIn = await get().signInWithGoogle();
        if (!signedIn) {
          return { accessToken: null, justSignedIn: false };
        }
        justSignedIn = true;
      }

      // Reuse in-memory RAM token if still fresh (>= 2 minutes remaining)
      const freshRamToken = getFreshInMemoryGoogleToken(120_000);
      if (freshRamToken) {
        return { accessToken: freshRamToken, justSignedIn };
      }

      const config = await get().fetchGoogleConfig();

      if (config.supportsOfflineDrive) {
        if (!get().user?.driveConnected) {
          const reconnected = await get().reconnectGoogleDrive();
          if (!reconnected) {
            return { accessToken: null, justSignedIn };
          }
        }

        const fetchServerToken = async (): Promise<string | null> => {
          const tokenRes = await nc41ApiClient.getDriveAccessToken();
          if (!tokenRes?.accessToken) return null;
          setInMemoryGoogleToken(
            tokenRes.accessToken,
            tokenRes.expiresAt || tokenRes.expiresInSeconds
          );
          setServerDriveConnected(true);
          set((state) => ({
            user: state.user ? { ...state.user, driveConnected: true } : null,
            hasDriveToken: true,
            driveReauthRequired: false,
            driveReauthReason: null,
          }));
          return tokenRes.accessToken;
        };

        try {
          const token = await fetchServerToken();
          return { accessToken: token, justSignedIn };
        } catch (err) {
          if (err instanceof ApiError && (err.status === 401 || err.isDriveAuthError)) {
            // Backend reported Drive token revoked/expired -> reconnect via popup once, then retry
            get().dismissDriveReauth();
            const reconnected = await get().reconnectGoogleDrive();
            if (!reconnected) {
              return { accessToken: null, justSignedIn };
            }
            try {
              const refreshedToken = await fetchServerToken();
              return { accessToken: refreshedToken, justSignedIn };
            } catch {
              return { accessToken: null, justSignedIn };
            }
          }
          const message =
            err instanceof Error
              ? err.message
              : 'Không thể lấy Google Drive access token.';
          set({ authError: message });
          return { accessToken: null, justSignedIn };
        }
      }

      // Legacy fallback when supportsOfflineDrive === false
      const reconnected = await get().reconnectGoogleDrive();
      if (!reconnected) {
        return { accessToken: null, justSignedIn };
      }
      return {
        accessToken: getInMemoryGoogleToken(),
        justSignedIn,
      };
    },

    refreshProfile: async () => {
      if (!get().isAuthenticated) return null;
      try {
        const me = await nc41ApiClient.getMe();
        const serverConnected = isUserDriveConnected(me);
        setServerDriveConnected(serverConnected);
        set({
          user: me,
          hasDriveToken: serverConnected || hasActiveGoogleDriveToken(),
        });
        return me;
      } catch {
        return null;
      }
    },

    updateProfile: async (patch) => {
      if (!get().isAuthenticated) return null;
      try {
        const updated = await nc41ApiClient.updateMe(patch);
        const serverConnected = isUserDriveConnected(updated);
        setServerDriveConnected(serverConnected);
        set({
          user: updated,
          hasDriveToken: serverConnected || hasActiveGoogleDriveToken(),
          authError: null,
        });
        return updated;
      } catch (err) {
        const message =
          err instanceof ApiError || err instanceof Error
            ? err.message
            : 'Cập nhật hồ sơ thất bại.';
        set({ authError: message });
        return null;
      }
    },

    refreshDriveQuota: async () => {
      if (!get().isAuthenticated || !isDriveAccessAvailable()) {
        return null;
      }
      try {
        const quota = await nc41ApiClient.getDriveQuota();
        set({ driveQuota: quota });
        return quota;
      } catch {
        return null;
      }
    },

    checkHealth: async () => {
      const ready = await ensureServerReady();
      const health = ready ? useBackendStore.getState().health : null;
      set({ health });
      return health;
    },

    signOut: async () => {
      try {
        await nc41ApiClient.logout();
      } catch {
        // Proceed with local cleanup even if backend logout fails
      } finally {
        clearAllInMemoryTokens();
        set({
          user: null,
          isAuthenticated: false,
          hasDriveToken: false,
          driveReauthRequired: false,
          driveReauthReason: null,
          driveQuota: null,
          authError: null,
        });
      }
    },
  };
});
