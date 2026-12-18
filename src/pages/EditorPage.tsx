import {
  ArrowLeft,
  BarChart3,
  ChevronDown,
  Crop,
  Download,
  ExternalLink,
  FolderOpen,
  HardDrive,
  ImagePlus,
  Layers,
  MoreHorizontal,
  Palette,
  Redo2,
  RotateCcw,
  Sparkles,
  SplitSquareHorizontal,
  Sun,
  Triangle,
  Undo2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { BottomSheet } from '@/components/BottomSheet';
import {
  ColorPresetsPanel,
  type PresetSubTab,
} from '@/components/editor/ColorPresetsPanel';
import { CropOverlay } from '@/components/editor/CropOverlay';
import { EditorAdjustmentPanels } from '@/components/editor/EditorAdjustmentPanels';
import {
  computeAutoLightAdjustments,
  getLightroom,
  getLightroomResetPatchForTool,
  getToolModifiedCount,
  type EditorToolTab,
} from '@/components/editor/editorToolUtils';
import { HistogramOverlay } from '@/components/editor/HistogramOverlay';
import { nc41WebEngine } from '@/engine/nc41WebEngine';
import { mapCommunityRecipeToCustomRecipe } from '@/services/nc41ApiClient';
import { useDarkroomStore } from '@/store/useDarkroomStore';
import type { ApiCommunityRecipe } from '@/types/api';
import type { CustomRecipe } from '@/types/darkroom';
import {
  FILM_STOCK_META,
  createDefaultLightroomAdjustments,
  type FilmParams,
  type FilmStockId,
  type HistogramData,
  type LightroomAdjustments,
} from '@/types/film';

interface EditorHistorySnapshot {
  filmStock: FilmStockId;
  params: FilmParams;
  activeRecipeId: string | null;
  activeCommunityRecipe: { id: string; name: string } | null;
}

const MAX_HISTORY_STEPS = 40;

const TOOL_DOCK_ITEMS: {
  id: EditorToolTab;
  label: string;
  panelTitle: string;
  icon: typeof Layers;
}[] = [
  { id: 'PRESETS', label: 'Màu', panelTitle: 'Màu', icon: Layers },
  { id: 'LIGHT', label: 'Sáng', panelTitle: 'Ánh sáng', icon: Sun },
  { id: 'COLOR', label: 'Sắc độ', panelTitle: 'Màu sắc', icon: Palette },
  { id: 'EFFECTS', label: 'Hiệu ứng', panelTitle: 'Hiệu ứng', icon: Sparkles },
  { id: 'DETAIL', label: 'Chi tiết', panelTitle: 'Chi tiết', icon: Triangle },
  { id: 'CROP', label: 'Cắt', panelTitle: 'Cắt & Xoay', icon: Crop },
];

const EXPORT_QUALITY_OPTIONS: { value: number; label: string; desc: string }[] =
  [
    { value: 0.95, label: 'Cao (95%)', desc: 'Chi tiết tối đa' },
    { value: 0.88, label: 'Chuẩn (88%)', desc: 'Cân bằng' },
    { value: 0.78, label: 'Nhẹ (78%)', desc: 'Chia sẻ nhanh' },
  ];

export function EditorPage() {
  const navigate = useNavigate();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const session = useDarkroomStore((s) => s.activeEditorSession);
  const officialLuts = useDarkroomStore((s) => s.officialLuts);
  const recipes = useDarkroomStore((s) => s.recipes);
  const pendingRecipeToApply = useDarkroomStore((s) => s.pendingRecipeToApply);
  const openFileInEditor = useDarkroomStore((s) => s.openFileInEditor);
  const startGoogleDriveImport = useDarkroomStore(
    (s) => s.startGoogleDriveImport
  );
  const selectEditorFilm = useDarkroomStore((s) => s.selectEditorFilm);
  const applyRecipeToActiveEditor = useDarkroomStore(
    (s) => s.applyRecipeToActiveEditor
  );
  const applyEditorParams = useDarkroomStore((s) => s.applyEditorParams);
  const setEditorActiveRecipeId = useDarkroomStore(
    (s) => s.setEditorActiveRecipeId
  );
  const previewEditorParams = useDarkroomStore((s) => s.previewEditorParams);
  const resetEditorParams = useDarkroomStore((s) => s.resetEditorParams);
  const setEditorComparingToggle = useDarkroomStore(
    (s) => s.setEditorComparingToggle
  );
  const previewEditorViewport = useDarkroomStore(
    (s) => s.previewEditorViewport
  );
  const setEditorViewport = useDarkroomStore((s) => s.setEditorViewport);
  const leaveEditor = useDarkroomStore((s) => s.leaveEditor);
  const exportEditorFullRes = useDarkroomStore((s) => s.exportEditorFullRes);
  const showToast = useDarkroomStore((s) => s.showToast);

  const [activeTool, setActiveTool] = useState<EditorToolTab | null>('PRESETS');
  const [presetSubTab, setPresetSubTab] = useState<PresetSubTab>(() =>
    useDarkroomStore.getState().recipes.length > 0 ? 'SAVED' : 'COMMUNITY'
  );
  const [communityRecipeState, setCommunityRecipeState] = useState<{
    sessionId: string | null;
    recipe: { id: string; name: string } | null;
  }>({ sessionId: session.recentId, recipe: null });

  const activeCommunityRecipe =
    communityRecipeState.sessionId === session.recentId
      ? communityRecipeState.recipe
      : null;

  const setActiveCommunityRecipe = useCallback(
    (recipe: { id: string; name: string } | null) => {
      setCommunityRecipeState({
        sessionId: useDarkroomStore.getState().activeEditorSession.recentId,
        recipe,
      });
    },
    []
  );

  const [showHistogram, setShowHistogram] = useState(false);
  const [histogramData, setHistogramData] = useState<HistogramData | null>(
    null
  );
  const [isHoldingCompare, setIsHoldingCompare] = useState(false);
  const [containerSize, setContainerSize] = useState({ width: 0, height: 0 });

  const [historyState, setHistoryState] = useState<{
    sessionId: string | null;
    past: EditorHistorySnapshot[];
    future: EditorHistorySnapshot[];
  }>({ sessionId: session.recentId, past: [], future: [] });

  const history = useMemo(
    () =>
      historyState.sessionId === session.recentId
        ? { past: historyState.past, future: historyState.future }
        : { past: [], future: [] },
    [historyState, session.recentId]
  );

  // Clean Sheets & Popover Menu
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [importSheetOpen, setImportSheetOpen] = useState(false);
  const [exportSheetOpen, setExportSheetOpen] = useState(false);
  const [exportQuality, setExportQuality] = useState(0.95);

  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const longPressTimerRef = useRef<number | null>(null);
  const gestureRef = useRef({
    startZoom: 1,
    startPanX: 0,
    startPanY: 0,
    startDist: 0,
    lastX: 0,
    lastY: 0,
    lastTapAt: 0,
    moved: false,
    holdingCompare: false,
  });

  useEffect(() => {
    const isCropMode = activeTool === 'CROP' && session.hasImage;
    nc41WebEngine.setEditorCropPreviewMode(isCropMode);
    if (isCropMode && session.zoomScale > 1.02) {
      setEditorViewport(1, 0, 0);
    }
  }, [activeTool, session.hasImage, session.zoomScale, setEditorViewport]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(container.clientWidth * dpr));
    canvas.height = Math.max(1, Math.round(container.clientHeight * dpr));
    setContainerSize({
      width: container.clientWidth,
      height: container.clientHeight,
    });
    nc41WebEngine.attachCanvas(canvas);

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(1, Math.round(entry.contentRect.width * dpr));
      const h = Math.max(1, Math.round(entry.contentRect.height * dpr));
      setContainerSize({
        width: entry.contentRect.width,
        height: entry.contentRect.height,
      });
      nc41WebEngine.resizeCanvas(w, h);
    });
    observer.observe(container);

    return () => {
      observer.disconnect();
      nc41WebEngine.detachCanvas();
    };
  }, []);

  useEffect(() => {
    const isCropMode = activeTool === 'CROP' && session.hasImage;
    nc41WebEngine.setEditorCropPreviewMode(isCropMode);
    if (isCropMode && session.zoomScale > 1.02) {
      setEditorViewport(1, 0, 0);
    }
  }, [activeTool, session.hasImage, session.zoomScale, setEditorViewport]);

  useEffect(() => {
    if (!showHistogram || !session.hasImage) return;
    const timer = window.setTimeout(() => {
      const next = nc41WebEngine.computeEditorHistogram(48);
      if (next) setHistogramData(next);
    }, 60);
    return () => window.clearTimeout(timer);
  }, [showHistogram, session.hasImage, session.filmStock, session.params]);

  const captureSnapshot = useCallback((): EditorHistorySnapshot => {
    const current = useDarkroomStore.getState().activeEditorSession;
    const curLr = getLightroom(current.params);
    return {
      filmStock: current.filmStock,
      params: {
        ...current.params,
        showOriginal: false,
        lightroom: createDefaultLightroomAdjustments({
          ...curLr,
          hsl: { ...curLr.hsl },
        }),
      },
      activeRecipeId: current.activeRecipeId,
      activeCommunityRecipe,
    };
  }, [activeCommunityRecipe]);

  const pushHistoryBeforeMutation = useCallback(() => {
    const snap = captureSnapshot();
    const curSessionId =
      useDarkroomStore.getState().activeEditorSession.recentId;
    setHistoryState((prev) => {
      const basePast = prev.sessionId === curSessionId ? prev.past : [];
      return {
        sessionId: curSessionId,
        past: [...basePast.slice(-(MAX_HISTORY_STEPS - 1)), snap],
        future: [],
      };
    });
  }, [captureSnapshot]);

  const restoreSnapshot = useCallback(
    async (target: EditorHistorySnapshot) => {
      const current = useDarkroomStore.getState().activeEditorSession;
      if (target.filmStock !== current.filmStock) {
        const entry = officialLuts.find((l) => l.stockId === target.filmStock);
        if (entry) {
          await selectEditorFilm(entry);
        }
      }
      applyEditorParams({ ...target.params, showOriginal: false }, true);
      setEditorActiveRecipeId(target.activeRecipeId);
      setActiveCommunityRecipe(target.activeCommunityRecipe);
    },
    [
      officialLuts,
      selectEditorFilm,
      applyEditorParams,
      setEditorActiveRecipeId,
      setActiveCommunityRecipe,
    ]
  );

  const handleUndo = useCallback(async () => {
    if (history.past.length === 0) return;
    const previous = history.past[history.past.length - 1];
    const currentSnap = captureSnapshot();
    const curSessionId =
      useDarkroomStore.getState().activeEditorSession.recentId;
    setHistoryState((prev) => {
      const basePast = prev.sessionId === curSessionId ? prev.past : [];
      const baseFuture = prev.sessionId === curSessionId ? prev.future : [];
      return {
        sessionId: curSessionId,
        past: basePast.slice(0, -1),
        future: [currentSnap, ...baseFuture.slice(0, MAX_HISTORY_STEPS - 1)],
      };
    });
    await restoreSnapshot(previous);
  }, [history.past, captureSnapshot, restoreSnapshot]);

  const handleRedo = useCallback(async () => {
    if (history.future.length === 0) return;
    const next = history.future[0];
    const currentSnap = captureSnapshot();
    const curSessionId =
      useDarkroomStore.getState().activeEditorSession.recentId;
    setHistoryState((prev) => {
      const basePast = prev.sessionId === curSessionId ? prev.past : [];
      const baseFuture = prev.sessionId === curSessionId ? prev.future : [];
      return {
        sessionId: curSessionId,
        past: [...basePast.slice(-(MAX_HISTORY_STEPS - 1)), currentSnap],
        future: baseFuture.slice(1),
      };
    });
    await restoreSnapshot(next);
  }, [history.future, captureSnapshot, restoreSnapshot]);

  useEffect(() => {
    const isCropMode = activeTool === 'CROP' && session.hasImage;
    nc41WebEngine.setEditorCropPreviewMode(isCropMode);
    if (isCropMode && session.zoomScale > 1.02) {
      setEditorViewport(1, 0, 0);
    }
  }, [activeTool, session.hasImage, session.zoomScale, setEditorViewport]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) void handleRedo();
        else void handleUndo();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        void handleRedo();
      } else if (e.key === '\\' && session.hasImage) {
        e.preventDefault();
        setEditorComparingToggle(!session.isComparingToggle);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleUndo,
    handleRedo,
    session.hasImage,
    session.isComparingToggle,
    setEditorComparingToggle,
  ]);

  const handleBack = async () => {
    await leaveEditor();
    navigate('/');
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await openFileInEditor(file);
  };

  const handleClearColorPreset = () => {
    pushHistoryBeforeMutation();
    setEditorActiveRecipeId(null);
    setActiveCommunityRecipe(null);
    applyEditorParams({ ...session.params, recipeEnabled: false }, true);
  };

  const handleApplySavedRecipe = async (recipe: CustomRecipe) => {
    pushHistoryBeforeMutation();
    setActiveCommunityRecipe(null);
    const res = await applyRecipeToActiveEditor(recipe);
    if (res === 'prepared') {
      showToast(`Đã chọn sẵn "${recipe.name}"`);
    }
  };

  const handleApplyCommunityRecipe = async (recipe: ApiCommunityRecipe) => {
    pushHistoryBeforeMutation();
    const mapped = mapCommunityRecipeToCustomRecipe(recipe);
    const res = await applyRecipeToActiveEditor(mapped);
    setActiveCommunityRecipe({ id: recipe.id, name: recipe.name });
    if (res === 'prepared') {
      showToast(`Đã chọn sẵn "${recipe.name}"`);
    }
  };

  const previewPresetAmount = (lutStrength: number) => {
    previewEditorParams({ ...session.params, lutStrength });
  };

  const commitPresetAmount = (lutStrength: number) => {
    pushHistoryBeforeMutation();
    applyEditorParams({ ...session.params, lutStrength }, true);
  };

  const previewLr = (patch: Partial<LightroomAdjustments>) => {
    const curLr = getLightroom(session.params);
    previewEditorParams({
      ...session.params,
      lightroom: { ...curLr, ...patch },
    });
  };

  const commitLr = (patch: Partial<LightroomAdjustments>) => {
    pushHistoryBeforeMutation();
    const curLr = getLightroom(session.params);
    applyEditorParams(
      { ...session.params, lightroom: { ...curLr, ...patch } },
      true
    );
  };

  const handleAutoLight = () => {
    if (!session.hasImage) return;
    const hist = nc41WebEngine.computeEditorHistogram(64);
    const curLr = getLightroom(session.params);
    commitLr(computeAutoLightAdjustments(hist, curLr));
  };

  const handleResetAll = () => {
    pushHistoryBeforeMutation();
    setActiveCommunityRecipe(null);
    resetEditorParams();
  };

  const handleResetActiveTool = () => {
    if (!activeTool || activeTool === 'PRESETS') return;
    commitLr(getLightroomResetPatchForTool(activeTool));
  };

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const endHoldCompare = () => {
    clearLongPressTimer();
    if (gestureRef.current.holdingCompare) {
      gestureRef.current.holdingCompare = false;
      setIsHoldingCompare(false);
      previewEditorParams({
        ...useDarkroomStore.getState().activeEditorSession.params,
        showOriginal: useDarkroomStore.getState().activeEditorSession
          .isComparingToggle,
      });
    }
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!session.hasImage) return;
    (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 1) {
      const now = Date.now();
      if (now - gestureRef.current.lastTapAt < 280) {
        clearLongPressTimer();
        const nextZoom = session.zoomScale > 1.05 ? 1 : 2.5;
        setEditorViewport(nextZoom, 0, 0);
        gestureRef.current.lastTapAt = 0;
        return;
      }
      gestureRef.current.lastTapAt = now;
      gestureRef.current.lastX = e.clientX;
      gestureRef.current.lastY = e.clientY;
      gestureRef.current.startPanX = session.panX;
      gestureRef.current.startPanY = session.panY;
      gestureRef.current.moved = false;
      gestureRef.current.holdingCompare = false;

      clearLongPressTimer();
      longPressTimerRef.current = window.setTimeout(() => {
        if (!gestureRef.current.moved && pointersRef.current.size === 1) {
          gestureRef.current.holdingCompare = true;
          setIsHoldingCompare(true);
          previewEditorParams({
            ...useDarkroomStore.getState().activeEditorSession.params,
            showOriginal: true,
          });
        }
      }, 260);
    } else if (pointersRef.current.size === 2) {
      endHoldCompare();
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      gestureRef.current.startDist = Math.max(dist, 1);
      gestureRef.current.startZoom = session.zoomScale;
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!session.hasImage || !pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const nextZoom =
        gestureRef.current.startZoom * (dist / gestureRef.current.startDist);
      previewEditorViewport(nextZoom, session.panX, session.panY);
    } else if (pointersRef.current.size === 1) {
      const moveDist = Math.hypot(
        e.clientX - gestureRef.current.lastX,
        e.clientY - gestureRef.current.lastY
      );
      if (moveDist > 8) {
        gestureRef.current.moved = true;
        clearLongPressTimer();
      }
      if (session.zoomScale > 1.02 && !gestureRef.current.holdingCompare) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const dx = (e.clientX - gestureRef.current.lastX) * dpr;
        const dy = (e.clientY - gestureRef.current.lastY) * dpr;
        previewEditorViewport(
          session.zoomScale,
          gestureRef.current.startPanX + dx,
          gestureRef.current.startPanY + dy
        );
      }
    }
  };

  const onPointerUpOrCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.delete(e.pointerId);
    endHoldCompare();
    if (session.hasImage) {
      const clamped = previewEditorViewport(
        session.zoomScale,
        session.panX,
        session.panY
      );
      setEditorViewport(clamped.zoom, clamped.panX, clamped.panY);
    }
  };

  const activeRecipe = session.activeRecipeId
    ? recipes.find((r) => r.id === session.activeRecipeId) ?? null
    : null;
  const effectivePendingRecipe = activeRecipe ?? pendingRecipeToApply;

  const params = session.params;
  const lr = getLightroom(params);

  const activeLookLabel = useMemo(() => {
    if (params.recipeEnabled === false) return 'Màu gốc';
    if (activeCommunityRecipe) return activeCommunityRecipe.name;
    if (activeRecipe) return activeRecipe.name;
    return FILM_STOCK_META[session.filmStock].displayName;
  }, [
    params.recipeEnabled,
    activeCommunityRecipe,
    activeRecipe,
    session.filmStock,
  ]);

  const isShowingOriginal =
    isHoldingCompare || session.isComparingToggle || params.showOriginal;

  const activeToolMeta = activeTool
    ? TOOL_DOCK_ITEMS.find((t) => t.id === activeTool) ?? null
    : null;
  const activeToolModifiedCount = activeTool
    ? getToolModifiedCount(activeTool, params)
    : 0;

  return (
    <div className="flex h-dvh flex-col bg-black">
      <input
        ref={fileInputRef}
        type="file"
        accept=".raf,.dng,.cr2,.cr3,.nef,.arw,.orf,.rw2,image/*"
        className="hidden"
        onChange={handleFileChange}
      />

      {/* 1. Minimal Lightroom Top Bar */}
      <header className="flex h-12 shrink-0 items-center justify-between gap-2 bg-black px-2.5">
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handleBack()}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white active:bg-[#1A1A1A]"
            aria-label="Quay lại"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>

          <p className="truncate text-sm font-medium text-white">
            {session.hasImage ? session.displayName : 'Darkroom'}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            disabled={history.past.length === 0}
            onClick={() => void handleUndo()}
            className="flex h-8 w-8 items-center justify-center rounded-full text-white active:bg-[#1A1A1A] disabled:text-[#3A3A3A]"
            aria-label="Hoàn tác"
          >
            <Undo2 className="h-4 w-4" />
          </button>

          <button
            type="button"
            disabled={history.future.length === 0}
            onClick={() => void handleRedo()}
            className="flex h-8 w-8 items-center justify-center rounded-full text-white active:bg-[#1A1A1A] disabled:text-[#3A3A3A]"
            aria-label="Làm lại"
          >
            <Redo2 className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => setMoreMenuOpen(true)}
            className="flex h-8 w-8 items-center justify-center rounded-full text-white active:bg-[#1A1A1A]"
            aria-label="Tùy chọn khác"
          >
            <MoreHorizontal className="h-4 w-4" />
          </button>

          <button
            type="button"
            disabled={!session.hasImage}
            onClick={() => setExportSheetOpen(true)}
            className="ml-0.5 flex h-8 items-center rounded-full bg-white px-3 text-xs font-semibold text-black active:opacity-85 disabled:bg-[#1A1A1A] disabled:text-[#555555]"
          >
            Xuất
          </button>
        </div>
      </header>

      {/* 2. Uncluttered Photo Canvas */}
      <div
        ref={containerRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUpOrCancel}
        onPointerCancel={onPointerUpOrCancel}
        className="relative min-h-0 flex-1 touch-none overflow-hidden bg-black"
      >
        <canvas ref={canvasRef} className="block h-full w-full" />

        {!session.hasImage && (
          <div className="absolute inset-0 flex items-center justify-center p-6">
            <div className="flex w-full max-w-[280px] flex-col gap-2.5">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex w-full flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-[#2A2A2A] bg-[#111111] p-6 text-center active:opacity-80"
              >
                <ImagePlus className="h-6 w-6 text-white" />
                <p className="text-sm font-medium text-white">Mở ảnh từ máy</p>
                <p className="font-mono-tech text-xs text-[#7A7A7A]">
                  RAF · DNG · JPG · PNG
                </p>
              </button>

              <button
                type="button"
                onClick={() =>
                  void startGoogleDriveImport({
                    recipeToApply: effectivePendingRecipe,
                    openFirstInEditor: true,
                  })
                }
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#242424] bg-[#111111] py-3 text-xs font-medium text-[#D4D4D4] active:bg-[#1A1A1A]"
              >
                <HardDrive className="h-4 w-4" />
                <span>Mở từ Google Drive</span>
              </button>
            </div>
          </div>
        )}

        {/* Interactive Crop Box (Crop mode only) */}
        {session.hasImage && activeTool === 'CROP' && (
          <CropOverlay
            containerWidth={containerSize.width}
            containerHeight={containerSize.height}
            imageWidth={session.imageWidth}
            imageHeight={session.imageHeight}
            lr={lr}
            onPreviewCrop={previewLr}
            onCommitCrop={commitLr}
          />
        )}

        {/* Optional Histogram / Zoom Badge */}
        {session.hasImage && (showHistogram || session.zoomScale > 1.02) && (
          <div className="absolute left-3 top-2 flex flex-col items-start gap-2">
            {showHistogram && <HistogramOverlay data={histogramData} />}
            {session.zoomScale > 1.02 && (
              <button
                type="button"
                onClick={() => setEditorViewport(1, 0, 0)}
                className="font-mono-tech rounded-full bg-black/75 px-2.5 py-1 text-xs text-white backdrop-blur-sm"
              >
                {session.zoomScale.toFixed(1)}x
              </button>
            )}
          </div>
        )}

        {/* Before/After Indicator */}
        {session.hasImage && isShowingOriginal && (
          <div className="pointer-events-none absolute right-3 top-2 rounded-full bg-black/75 px-2.5 py-1 backdrop-blur-sm">
            <span className="font-mono-tech text-xs font-medium text-white">
              ẢNH GỐC
            </span>
          </div>
        )}

        {/* Single Subtle Compare Toggle */}
        {session.hasImage && (
          <button
            type="button"
            onClick={() =>
              setEditorComparingToggle(!session.isComparingToggle)
            }
            className={`absolute bottom-3 right-3 flex h-8 w-8 items-center justify-center rounded-full border backdrop-blur-md transition-colors ${
              isShowingOriginal
                ? 'border-white bg-white text-black'
                : 'border-white/15 bg-black/65 text-white'
            }`}
            aria-label="So sánh trước/sau"
          >
            <SplitSquareHorizontal className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* 3. Calm Contextual Panel */}
      {activeTool && activeToolMeta && (
        <section className="shrink-0 border-t border-[#1C1C1C] bg-[#111111]">
          {activeTool !== 'PRESETS' && (
            <div className="flex h-9 items-center justify-between px-4">
              <span className="text-xs font-semibold text-white">
                {activeToolMeta.panelTitle}
              </span>
              <div className="flex items-center gap-2">
                {activeToolModifiedCount > 0 && (
                  <button
                    type="button"
                    onClick={handleResetActiveTool}
                    className="text-xs text-[#8A8A8A] hover:text-white"
                  >
                    Đặt lại
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setActiveTool(null)}
                  className="flex h-6 w-6 items-center justify-center rounded-full text-[#8A8A8A] hover:text-white"
                  aria-label="Đóng"
                >
                  <ChevronDown className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          <div
            className={`overflow-y-auto px-4 ${
              activeTool === 'PRESETS'
                ? 'py-2.5'
                : 'max-h-[225px] pb-3 pt-0.5'
            }`}
          >
            {activeTool === 'PRESETS' ? (
              <ColorPresetsPanel
                subTab={presetSubTab}
                onSubTabChange={setPresetSubTab}
                params={params}
                recipes={recipes}
                activeRecipeId={session.activeRecipeId}
                activeCommunityRecipeId={activeCommunityRecipe?.id ?? null}
                onClearColorPreset={handleClearColorPreset}
                onApplySavedRecipe={(r) => void handleApplySavedRecipe(r)}
                onApplyCommunityRecipe={(r) =>
                  void handleApplyCommunityRecipe(r)
                }
                onPreviewPresetAmount={previewPresetAmount}
                onCommitPresetAmount={commitPresetAmount}
              />
            ) : (
              <EditorAdjustmentPanels
                tool={activeTool}
                lr={lr}
                hasImage={session.hasImage}
                imageWidth={session.imageWidth}
                imageHeight={session.imageHeight}
                onPreviewLr={previewLr}
                onCommitLr={commitLr}
                onAutoLight={handleAutoLight}
              />
            )}
          </div>
        </section>
      )}

      {/* 4. Minimal Lightroom Bottom Dock */}
      <nav
        aria-label="Công cụ chỉnh ảnh"
        className="grid shrink-0 grid-cols-6 border-t border-[#1C1C1C] bg-black px-1 pb-2 pt-1.5"
      >
        {TOOL_DOCK_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTool === item.id;
          const modCount = getToolModifiedCount(item.id, params);

          return (
            <button
              key={item.id}
              type="button"
              onClick={() =>
                setActiveTool((prev) => (prev === item.id ? null : item.id))
              }
              className={`flex flex-col items-center justify-center gap-1 py-1 transition-colors ${
                isActive ? 'text-white' : 'text-[#7A7A7A] hover:text-[#B8B8B8]'
              }`}
            >
              <div className="relative">
                <Icon
                  className="h-[18px] w-[18px]"
                  strokeWidth={isActive ? 2.1 : 1.7}
                />
                {modCount > 0 && (
                  <span
                    className="absolute -right-1.5 -top-0.5 h-1.5 w-1.5 rounded-full bg-white"
                    aria-hidden="true"
                  />
                )}
              </div>
              <span
                className={`text-xs leading-none ${
                  isActive ? 'font-semibold text-white' : 'font-normal'
                }`}
              >
                {item.label}
              </span>
            </button>
          );
        })}
      </nav>

      {/* 5. More Options Sheet (keeps top bar super clean) */}
      <BottomSheet
        open={moreMenuOpen}
        onClose={() => setMoreMenuOpen(false)}
        title="Tùy chọn"
      >
        <div className="flex flex-col gap-1.5">
          {session.hasImage && (
            <p className="font-mono-tech mb-1 px-1 text-xs text-[#8A8A8A]">
              {session.exifText} · {session.megapixelsText} · {activeLookLabel}
            </p>
          )}

          <button
            type="button"
            disabled={!session.hasImage}
            onClick={() => {
              setShowHistogram((v) => !v);
              setMoreMenuOpen(false);
            }}
            className="flex items-center justify-between rounded-xl px-3 py-3 text-sm text-white active:bg-[#1E1E1E] disabled:opacity-40"
          >
            <div className="flex items-center gap-3">
              <BarChart3 className="h-4 w-4 text-[#A3A3A3]" />
              <span>Biểu đồ ánh sáng (Histogram)</span>
            </div>
            <span className="text-xs text-[#8A8A8A]">
              {showHistogram ? 'Đang bật' : 'Tắt'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setMoreMenuOpen(false);
              setImportSheetOpen(true);
            }}
            className="flex items-center gap-3 rounded-xl px-3 py-3 text-sm text-white active:bg-[#1E1E1E]"
          >
            <ImagePlus className="h-4 w-4 text-[#A3A3A3]" />
            <span>Mở ảnh khác</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setMoreMenuOpen(false);
              navigate('/community');
            }}
            className="flex items-center gap-3 rounded-xl px-3 py-3 text-sm text-white active:bg-[#1E1E1E]"
          >
            <ExternalLink className="h-4 w-4 text-[#A3A3A3]" />
            <span>Khám phá màu Cộng đồng</span>
          </button>

          <button
            type="button"
            disabled={!session.hasImage}
            onClick={() => {
              setMoreMenuOpen(false);
              handleResetAll();
            }}
            className="flex items-center gap-3 rounded-xl px-3 py-3 text-sm text-[#FF6B6B] active:bg-[#1E1E1E] disabled:opacity-40"
          >
            <RotateCcw className="h-4 w-4" />
            <span>Đặt lại toàn bộ chỉnh sửa</span>
          </button>
        </div>
      </BottomSheet>

      {/* 6. Clean Photo Export Sheet */}
      <BottomSheet
        open={exportSheetOpen}
        onClose={() => setExportSheetOpen(false)}
        title="Xuất ảnh"
      >
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-3 gap-2">
            {EXPORT_QUALITY_OPTIONS.map((opt) => {
              const selected = exportQuality === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setExportQuality(opt.value)}
                  className={`flex flex-col items-start gap-0.5 rounded-xl border p-2.5 text-left transition-colors ${
                    selected
                      ? 'border-white bg-white text-black'
                      : 'border-[#242424] bg-[#111111] text-white'
                  }`}
                >
                  <span className="text-xs font-semibold">{opt.label}</span>
                  <span
                    className={`text-xs ${
                      selected ? 'text-black/70' : 'text-[#8A8A8A]'
                    }`}
                  >
                    {opt.desc}
                  </span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => {
              setExportSheetOpen(false);
              void exportEditorFullRes(
                params.recipeEnabled === false
                  ? 'Lightroom'
                  : (activeCommunityRecipe?.name ?? activeRecipe?.name ?? null),
                exportQuality
              );
            }}
            className="flex items-center justify-center gap-2 rounded-xl bg-white py-3.5 text-sm font-semibold text-black active:opacity-90"
          >
            <Download className="h-4 w-4" />
            <span>Lưu ảnh JPEG</span>
          </button>
        </div>
      </BottomSheet>

      {/* 7. Import Source Sheet */}
      <BottomSheet
        open={importSheetOpen}
        onClose={() => setImportSheetOpen(false)}
        title="Mở ảnh"
      >
        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            onClick={() => {
              setImportSheetOpen(false);
              fileInputRef.current?.click();
            }}
            className="flex items-center justify-between rounded-xl bg-white px-4 py-3.5 text-black active:opacity-90"
          >
            <div className="flex items-center gap-3">
              <FolderOpen className="h-5 w-5" />
              <span className="text-sm font-semibold">Từ thiết bị</span>
            </div>
            <span className="font-mono-tech text-xs text-black/75">
              RAF · DNG · JPG
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setImportSheetOpen(false);
              void startGoogleDriveImport({
                recipeToApply: activeRecipe,
                openFirstInEditor: true,
              });
            }}
            className="flex items-center justify-between rounded-xl border border-[#242424] bg-[#161616] px-4 py-3.5 text-white active:opacity-85"
          >
            <div className="flex items-center gap-3">
              <HardDrive className="h-5 w-5" />
              <span className="text-sm font-semibold">Google Drive</span>
            </div>
            <span className="font-mono-tech text-xs text-[#8A8A8A]">
              PICKER
            </span>
          </button>
        </div>
      </BottomSheet>
    </div>
  );
}
