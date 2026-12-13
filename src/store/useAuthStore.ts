import { create } from 'zustand';

import { requestGoogleAccessToken } from '@/services/googleAuth';
import {
  ApiError,
  clearAllInMemoryTokens,
  getInMemoryGoogleToken,
  hasActiveGoogleDriveToken,
  nc41ApiClient,
  registerApiClientHooks,
  setInMemoryAuthTokens,
  setInMemoryGoogleToken,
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

export const useAuthStore = create<AuthStoreState>((set, get) => {
  registerApiClientHooks({
    onSessionRefreshed: (session) => {
      set({
        user: session.user,
        isAuthenticated: true,
        hasDriveToken: hasActiveGoogleDriveToken(),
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
      set({
        hasDriveToken: false,
        driveReauthRequired: true,
        driveReauthReason: reason,
      });
    },
  });

  return {
    user: null,
    isAuthenticated: false,
    isRestoringSession: false,
    isSigningIn: false,
    isReconnectingDrive: false,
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
    triggerDriveReauth: (reason) =>
      set({
        hasDriveToken: false,
        driveReauthRequired: true,
        driveReauthReason: reason,
      }),

    fetchGoogleConfig: async (forceRefresh = false) => {
      const cached = get().googleConfig;
      if (!forceRefresh && cached?.clientId && cached?.pickerAppId) {
        return cached;
      }
      const config = await nc41ApiClient.getGoogleAuthConfig();
      set({ googleConfig: config });
      return config;
    },

    bootstrapSession: async () => {
      if (bootstrapPromise) return bootstrapPromise;
      bootstrapPromise = (async () => {
        set({ isRestoringSession: true });
        try {
          const refreshed = await nc41ApiClient.refresh();
          if (refreshed?.user && refreshed.accessToken) {
            set({
              user: refreshed.user,
              isAuthenticated: true,
              hasDriveToken: hasActiveGoogleDriveToken(),
              isRestoringSession: false,
            });
            return true;
          }
          set({
            user: null,
            isAuthenticated: false,
            hasDriveToken: false,
            isRestoringSession: false,
          });
          return false;
        } catch {
          set({
            user: null,
            isAuthenticated: false,
            hasDriveToken: false,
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

        set({
          user: session.user,
          isAuthenticated: true,
          hasDriveToken: true,
          driveReauthRequired: false,
          driveReauthReason: null,
          isSigningIn: false,
          authError: null,
        });

        // Ensure Drive folders and fetch Drive quota in background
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
            // Non-blocking: login already ensured folders server-side
          }
          await get().refreshDriveQuota();
        })();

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
        const emailHint = get().user?.email;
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

        // Ensure Drive folders & refresh quota now that Drive token is active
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

    ensureGoogleDriveAccessToken: async () => {
      const existingToken = getInMemoryGoogleToken();
      if (get().isAuthenticated && existingToken) {
        return { accessToken: existingToken, justSignedIn: false };
      }

      if (!get().isAuthenticated) {
        const signedIn = await get().signInWithGoogle();
        if (!signedIn) {
          return { accessToken: null, justSignedIn: false };
        }
        return {
          accessToken: getInMemoryGoogleToken(),
          justSignedIn: true,
        };
      }

      const reconnected = await get().reconnectGoogleDrive();
      if (!reconnected) {
        return { accessToken: null, justSignedIn: false };
      }
      return {
        accessToken: getInMemoryGoogleToken(),
        justSignedIn: false,
      };
    },

    refreshProfile: async () => {
      if (!get().isAuthenticated) return null;
      try {
        const me = await nc41ApiClient.getMe();
        set({ user: me });
        return me;
      } catch {
        return null;
      }
    },

    updateProfile: async (patch) => {
      if (!get().isAuthenticated) return null;
      try {
        const updated = await nc41ApiClient.updateMe(patch);
        set({ user: updated, authError: null });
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
      if (!get().isAuthenticated || !hasActiveGoogleDriveToken()) {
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
