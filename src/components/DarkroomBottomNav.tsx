import {
  Bookmark,
  Compass,
  FolderOpen,
  HardDrive,
  LayoutGrid,
  Plus,
  SlidersHorizontal,
  User,
} from "lucide-react";
import { useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { BottomSheet } from "@/components/BottomSheet";
import { useAuthStore } from "@/store/useAuthStore";
import { useDarkroomStore } from "@/store/useDarkroomStore";
import { RAW_FILE_ACCEPT } from "@/utils/rawFiles";

export function DarkroomBottomNav() {
  const navigate = useNavigate();
  const location = useLocation();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const activeHomeTab = useDarkroomStore((s) => s.activeHomeTab);
  const setActiveHomeTab = useDarkroomStore((s) => s.setActiveHomeTab);
  const openFileInEditor = useDarkroomStore((s) => s.openFileInEditor);
  const startGoogleDriveImport = useDarkroomStore(
    (s) => s.startGoogleDriveImport,
  );
  const setEditingRecipeId = useDarkroomStore((s) => s.setEditingRecipeId);

  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const hasDriveToken = useAuthStore((s) => s.hasDriveToken);

  const [actionSheetOpen, setActionSheetOpen] = useState(false);

  const isHome = location.pathname === "/";
  const isCommunityPage = location.pathname === "/community";
  const isUserPage = location.pathname === "/user";
  const isDarkroomActive = isHome && activeHomeTab === "DARKROOM";
  const isRecipesActive = isHome && activeHomeTab === "RECIPES";

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const ok = await openFileInEditor(file, null);
    if (ok) {
      navigate("/editor");
    }
  };

  return (
    <>
      <input
        ref={fileInputRef}
        type="file"
        accept={RAW_FILE_ACCEPT}
        className="hidden"
        onChange={handleFileSelected}
      />

      <nav
        aria-label="Điều hướng chính"
        className="flex shrink-0 items-center justify-around border-t border-[#262626] bg-black px-2 pb-6 pt-3"
      >
        <button
          type="button"
          onClick={() => {
            setActiveHomeTab("DARKROOM");
            if (!isHome) navigate("/");
          }}
          className="flex flex-1 flex-col items-center justify-center gap-1 py-0.5"
        >
          <LayoutGrid
            className={`h-5 w-5 ${
              isDarkroomActive ? "text-white" : "text-[#7A7A7A]"
            }`}
          />
          <span
            className={`text-[11px] font-medium ${
              isDarkroomActive ? "text-white" : "text-[#7A7A7A]"
            }`}
          >
            Phòng tối
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveHomeTab("RECIPES");
            if (!isHome) navigate("/");
          }}
          className="flex flex-1 flex-col items-center justify-center gap-1 py-0.5"
        >
          <Bookmark
            className={`h-5 w-5 ${
              isRecipesActive ? "text-white" : "text-[#7A7A7A]"
            }`}
          />
          <span
            className={`text-[11px] font-medium ${
              isRecipesActive ? "text-white" : "text-[#7A7A7A]"
            }`}
          >
            Công thức
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActionSheetOpen(true)}
          aria-label="Tác vụ"
          className="mx-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-black active:opacity-85"
        >
          <Plus className="h-5 w-5" />
        </button>

        <button
          type="button"
          onClick={() => {
            if (!isCommunityPage) navigate("/community");
          }}
          className="flex flex-1 flex-col items-center justify-center gap-1 py-0.5"
        >
          <Compass
            className={`h-5 w-5 ${
              isCommunityPage ? "text-white" : "text-[#7A7A7A]"
            }`}
          />
          <span
            className={`text-[11px] font-medium ${
              isCommunityPage ? "text-white" : "text-[#7A7A7A]"
            }`}
          >
            Cộng đồng
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            if (!isUserPage) navigate("/user");
          }}
          className="flex flex-1 flex-col items-center justify-center gap-1 py-0.5"
        >
          <div className="relative">
            <User
              className={`h-5 w-5 ${
                isUserPage ? "text-white" : "text-[#7A7A7A]"
              }`}
            />
            {isAuthenticated && !hasDriveToken && (
              <span
                className="absolute -right-1 -top-0.5 h-2 w-2 rounded-full bg-amber-400"
                title="Cần kết nối lại Google Drive"
              />
            )}
          </div>
          <span
            className={`text-[11px] font-medium ${
              isUserPage ? "text-white" : "text-[#7A7A7A]"
            }`}
          >
            Tài khoản
          </span>
        </button>
      </nav>

      {/* + Action Bottom Sheet */}
      <BottomSheet
        open={actionSheetOpen}
        onClose={() => setActionSheetOpen(false)}
      >
        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            onClick={() => {
              setActionSheetOpen(false);
              fileInputRef.current?.click();
            }}
            className="flex items-center justify-between rounded-2xl bg-white px-4 py-4 text-black active:opacity-90"
          >
            <div className="flex items-center gap-3">
              <FolderOpen className="h-5 w-5" />
              <span className="text-[15px] font-semibold">
                Nhập từ thiết bị
              </span>
            </div>
            <span className="font-mono-tech text-[11px] font-medium text-black/80">
              RAF · DNG
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActionSheetOpen(false);
              void startGoogleDriveImport();
            }}
            className="flex items-center justify-between rounded-2xl border border-[#262626] bg-[#1A1A1A] px-4 py-4 text-white active:opacity-85"
          >
            <div className="flex items-center gap-3">
              <HardDrive className="h-5 w-5" />
              <span className="text-[15px] font-semibold">
                Nhập từ Google Drive
              </span>
            </div>
            <span className="font-mono-tech text-[11px] text-white/70">
              DRIVE
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActionSheetOpen(false);
              setEditingRecipeId(null);
              navigate("/recipe-editor");
            }}
            className="flex items-center justify-between rounded-2xl border border-[#262626] bg-[#121212] px-4 py-4 text-white active:opacity-85"
          >
            <div className="flex items-center gap-3">
              <SlidersHorizontal className="h-5 w-5" />
              <span className="text-[15px] font-semibold">Công thức mới</span>
            </div>
            <span className="font-mono-tech text-[11px] text-white/70">
              TÙY CHỈNH
            </span>
          </button>
        </div>
      </BottomSheet>
    </>
  );
}
