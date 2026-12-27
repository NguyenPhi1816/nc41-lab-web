import {
  ArrowLeft,
  Check,
  Crop,
  Download,
  Eraser,
  FolderOpen,
  HardDrive,
  ImagePlus,
  Layers,
  Loader2,
  MoreHorizontal,
  Palette,
  Redo2,
  RotateCcw,
  Save,
  Scan,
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
import { ObjectRemovalOverlay } from '@/components/editor/ObjectRemovalOverlay';
import {
  ObjectRemovalPanel,
  type RemovalShapeTool,
} from '@/components/editor/ObjectRemovalPanel';
import {
  SubjectMaskOverlay,
  type DisplayImageRect,
} from '@/components/editor/SubjectMaskOverlay';
import {
  SubjectMaskPanel,
  type SubjectPanelStatus,
} from '@/components/editor/SubjectMaskPanel';
import {
  runObjectInpaint,
  warmupGenerativeInpaint,
} from '@/engine/inpaintClient';
import { nc41WebEngine } from '@/engine/nc41WebEngine';
import type {
  RetouchHistoryEntry,
  RetouchLayerBuffer,
} from '@/engine/retouchLayer.types';
import type {
  SubjectMaskResult,
  SubjectPointLabel,
  SubjectPromptPoint,
} from '@/engine/subjectMask.types';
import { subjectMaskClient } from '@/engine/subjectMaskClient';
import { computeFrameGeometry } from '@/engine/webglFilmRenderer';
import { mapCommunityRecipeToCustomRecipe } from '@/services/nc41ApiClient';
import { webDarkroomStorage } from '@/storage/webDarkroomStorage';
import { useDarkroomStore } from '@/store/useDarkroomStore';
import type { ApiCommunityRecipe } from '@/types/api';
import type { CustomRecipe } from '@/types/darkroom';
import {
  DEFAULT_FILM_PARAMS,
  FILM_STOCK_META,
  createDefaultLightroomAdjustments,
  type FilmParams,
  type FilmStockId,
  type HistogramData,
  type LightroomAdjustments,
} from '@/types/film';
import { RAW_FILE_ACCEPT } from '@/utils/rawFiles';
import {
  applyRestoreSegmentInPlace,
  compositeRetouchHistory,
} from '@/utils/retouchLayerCodec';
import {
  frameUvToSourceUv,
  renderStrokesToMaskPngBlob,
  sourceUvToFrameUv,
  type RemovalStroke,
} from '@/utils/retouchMaskGeometry';
import {
  computeMaskBbox,
  subjectMaskStorageKey,
} from '@/utils/subjectMaskCodec';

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
  { id: 'SUBJECT', label: 'Chủ thể', panelTitle: 'Chủ thể', icon: Scan },
  { id: 'REMOVE', label: 'Xóa', panelTitle: 'Xóa vật thể', icon: Eraser },
  { id: 'CROP', label: 'Cắt', panelTitle: 'Cắt & Xoay', icon: Crop },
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
  const saveEditorProgress = useDarkroomStore((s) => s.saveEditorProgress);
  const discardEditorChanges = useDarkroomStore((s) => s.discardEditorChanges);
  const leaveEditor = useDarkroomStore((s) => s.leaveEditor);
  const exportEditorFullRes = useDarkroomStore((s) => s.exportEditorFullRes);
  const showToast = useDarkroomStore((s) => s.showToast);

  const [isSavingProgress, setIsSavingProgress] = useState(false);
  const [unsavedExitOpen, setUnsavedExitOpen] = useState(false);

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

  const [histogramData, setHistogramData] = useState<HistogramData | null>(
    null
  );
  const [isHoldingCompare, setIsHoldingCompare] = useState(false);
  const [containerSize, setContainerSize] = useState({ width: 0, height: 0 });

  // Subject Detection state
  const [subjectStatus, setSubjectStatus] =
    useState<SubjectPanelStatus>('idle');
  const [subjectStatusMsg, setSubjectStatusMsg] = useState(
    'Chạm vào người hoặc vật để tách khỏi nền'
  );
  const [subjectProgress, setSubjectProgress] = useState<number | null>(null);
  const [subjectMask, setSubjectMask] = useState<SubjectMaskResult | null>(null);
  const [subjectPoints, setSubjectPoints] = useState<SubjectPromptPoint[]>([]);
  const [subjectPointMode, setSubjectPointMode] =
    useState<SubjectPointLabel>(1);
  const [subjectIsDecoding, setSubjectIsDecoding] = useState(false);
  const [subjectShowMask, setSubjectShowMask] = useState(true);
  const [subjectInvertMask, setSubjectInvertMask] = useState(false);
  const [subjectUseAutoBase, setSubjectUseAutoBase] = useState(true);
  const [subjectImageRect, setSubjectImageRect] =
    useState<DisplayImageRect | null>(null);
  const autoScanPhotoKeyRef = useRef<string | null>(null);
  const subjectEncodeSeqRef = useRef(0);

  // Layer 2 Object Removal (Retouch) state — stored in uncropped srcUv space
  const [removalMode, setRemovalMode] = useState<'fast' | 'generative'>(
    'generative'
  );
  const [removalShapeTool, setRemovalShapeTool] =
    useState<RemovalShapeTool>('polygon');
  const [removalBrushSize, setRemovalBrushSize] = useState(40);
  const [removalStrokes, setRemovalStrokes] = useState<RemovalStroke[]>([]);
  const [draftPolygonPoints, setDraftPolygonPoints] = useState<
    Array<{ x: number; y: number }>
  >([]);
  const [polygonHoverPoint, setPolygonHoverPoint] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const [removalBaseLayer, setRemovalBaseLayer] =
    useState<RetouchLayerBuffer | null>(null);
  const [removalHistory, setRemovalHistory] = useState<RetouchHistoryEntry[]>(
    []
  );
  const [removalRedoHistory, setRemovalRedoHistory] = useState<
    RetouchHistoryEntry[]
  >([]);
  const [removalIsProcessing, setRemovalIsProcessing] = useState(false);
  const [removalStatusMsg, setRemovalStatusMsg] = useState(
    'Tô lên vật thể rác cần xóa'
  );
  const isDrawingRemovalRef = useRef(false);
  const restoreDraftRef = useRef<{
    stroke: RemovalStroke;
    snapData: Uint8Array;
    workData: Uint8Array;
    width: number;
    height: number;
    changed: boolean;
  } | null>(null);
  const fluxWarmupAtRef = useRef<number>(0);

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

  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const longPressTimerRef = useRef<number | null>(null);
  const wheelCommitTimerRef = useRef<number | null>(null);
  const gestureRef = useRef({
    startZoom: 1,
    startPanX: 0,
    startPanY: 0,
    startDist: 0,
    startMidX: 0,
    startMidY: 0,
    liveZoom: 1,
    livePanX: 0,
    livePanY: 0,
    lastX: 0,
    lastY: 0,
    lastTapAt: 0,
    lastTapX: 0,
    lastTapY: 0,
    moved: false,
    holdingCompare: false,
    viewportChanged: false,
    pinching: false,
  });

  const clientToCanvasOffset = useCallback(
    (clientX: number, clientY: number) => {
      const container = containerRef.current;
      const canvas = canvasRef.current;
      const fallbackScale = Math.min(window.devicePixelRatio || 1, 2);
      if (!container) {
        return { x: 0, y: 0, scaleX: fallbackScale, scaleY: fallbackScale };
      }
      const rect = container.getBoundingClientRect();
      const scaleX =
        rect.width > 0 && canvas && canvas.width > 0
          ? canvas.width / rect.width
          : fallbackScale;
      const scaleY =
        rect.height > 0 && canvas && canvas.height > 0
          ? canvas.height / rect.height
          : fallbackScale;
      return {
        x: (clientX - rect.left - rect.width / 2) * scaleX,
        y: (clientY - rect.top - rect.height / 2) * scaleY,
        scaleX,
        scaleY,
      };
    },
    []
  );

  const clearWheelCommitTimer = useCallback(() => {
    if (wheelCommitTimerRef.current !== null) {
      window.clearTimeout(wheelCommitTimerRef.current);
      wheelCommitTimerRef.current = null;
    }
  }, []);

  const resetViewport = useCallback(() => {
    clearWheelCommitTimer();
    gestureRef.current.liveZoom = 1;
    gestureRef.current.livePanX = 0;
    gestureRef.current.livePanY = 0;
    gestureRef.current.viewportChanged = false;
    setEditorViewport(1, 0, 0);
  }, [clearWheelCommitTimer, setEditorViewport]);

  useEffect(() => {
    const isCropMode = activeTool === 'CROP' && session.hasImage;
    nc41WebEngine.setEditorCropPreviewMode(isCropMode);
    if (isCropMode && session.zoomScale > 1.02) {
      setEditorViewport(1, 0, 0);
    }
  }, [activeTool, session.hasImage, session.zoomScale, setEditorViewport]);

  // Listen to Modal vision client progress
  useEffect(() => {
    return subjectMaskClient.onProgress((ev) => {
      setSubjectStatus(ev.stage);
      setSubjectProgress(ev.progress);
      setSubjectStatusMsg(ev.message);
    });
  }, []);

  // Warm up Modal GPU container when opening Subject or Remove tab
  // Subject tab only ever warms up the T4 service; FLUX.1 Fill (L40S) only
  // wakes up when the user is on the Remove tab in generative mode.
  useEffect(() => {
    if (!session.hasImage) return;
    if (activeTool === 'SUBJECT') {
      subjectMaskClient.warmup();
      return;
    }
    if (activeTool === 'REMOVE') {
      if (removalMode === 'generative') {
        const now = Date.now();
        if (now - fluxWarmupAtRef.current > 60_000) {
          fluxWarmupAtRef.current = now;
          void warmupGenerativeInpaint().catch(() => {
            fluxWarmupAtRef.current = 0;
          });
        }
      } else {
        subjectMaskClient.warmup();
      }
    }
  }, [activeTool, removalMode, session.hasImage]);

  // Synchronize Layer 2 retouch state when active photo changes
  useEffect(() => {
    setRemovalStrokes([]);
    setDraftPolygonPoints([]);
    setPolygonHoverPoint(null);
    setRemovalHistory([]);
    setRemovalRedoHistory([]);
    restoreDraftRef.current = null;
    setRemovalShapeTool((prev) => (prev === 'restore' ? 'polygon' : prev));
    setRemovalIsProcessing(false);
    setRemovalStatusMsg('Chạm các điểm bao quanh hoặc tô vùng cần xóa');
    if (!session.hasImage) {
      setRemovalBaseLayer(null);
      nc41WebEngine.setEditorRetouchLayer(null, null);
      return;
    }
    setRemovalBaseLayer(nc41WebEngine.getEditorRetouchLayer());
  }, [session.recentId, session.hasImage]);

  // Synchronize subject mask state when active photo changes (instant IndexedDB cache restore)
  useEffect(() => {
    subjectEncodeSeqRef.current += 1;
    autoScanPhotoKeyRef.current = null;
    subjectMaskClient.clearEmbedding();
    setSubjectInvertMask(false);
    setSubjectProgress(null);

    if (!session.hasImage) {
      setSubjectStatus('idle');
      setSubjectStatusMsg('Đang nhận diện chủ thể…');
      setSubjectMask(null);
      setSubjectPoints([]);
      setSubjectUseAutoBase(true);
      setSubjectShowMask(true);
      setSubjectImageRect(null);
      nc41WebEngine.setEditorSubjectMask(null, 0, 0, null);
      return;
    }

    const latestParams = useDarkroomStore.getState().activeEditorSession.params;
    const restored = nc41WebEngine.getEditorSubjectMask();
    setSubjectUseAutoBase(latestParams.subjectAutoMask !== false);

    if (restored) {
      setSubjectMask({
        width: restored.width,
        height: restored.height,
        mask: restored.data,
        score: 1,
        bbox: computeMaskBbox(restored.data, restored.width, restored.height),
        decodeMs: 0,
        pngBlob: nc41WebEngine.getEditorSubjectMaskPng() ?? undefined,
        usedAutoMask: latestParams.subjectAutoMask !== false,
      });
      setSubjectPoints(latestParams.subjectPoints ?? []);
      setSubjectStatus('ready');
      setSubjectProgress(100);
      setSubjectShowMask(false);
      setSubjectStatusMsg('Chạm thêm trên ảnh để tinh chỉnh vùng chọn');
      setSubjectImageRect(nc41WebEngine.getEditorDisplayImageRect());
      autoScanPhotoKeyRef.current = `${session.recentId ?? 'unsaved'}`;
    } else {
      setSubjectStatus('idle');
      setSubjectStatusMsg('Đang nhận diện chủ thể…');
      setSubjectMask(null);
      setSubjectPoints([]);
      setSubjectShowMask(true);
      setSubjectImageRect(null);
    }
  }, [session.recentId, session.hasImage]);

  // Sync displayed image rect when entering Subject/Remove tool or resizing/geometry changes
  const activeLrForRect = getLightroom(session.params);
  useEffect(() => {
    if (
      (activeTool !== 'SUBJECT' && activeTool !== 'REMOVE') ||
      !session.hasImage
    ) {
      return;
    }
    const raf = window.requestAnimationFrame(() => {
      setSubjectImageRect(nc41WebEngine.getEditorDisplayImageRect());
    });
    return () => window.cancelAnimationFrame(raf);
  }, [
    activeTool,
    session.hasImage,
    session.zoomScale,
    session.panX,
    session.panY,
    containerSize.width,
    containerSize.height,
    activeLrForRect.rotation,
    activeLrForRect.cropAspect,
    activeLrForRect.cropX,
    activeLrForRect.cropY,
    activeLrForRect.cropW,
    activeLrForRect.cropH,
  ]);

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
    if (!session.hasImage) return;
    const timer = window.setTimeout(() => {
      const next = nc41WebEngine.computeEditorHistogram(48);
      if (next) setHistogramData(next);
    }, 60);
    return () => window.clearTimeout(timer);
  }, [session.hasImage, session.filmStock, session.params]);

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

  const handleSaveProgress = useCallback(async (): Promise<boolean> => {
    if (!session.hasImage || isSavingProgress) return false;
    setIsSavingProgress(true);
    try {
      return await saveEditorProgress();
    } finally {
      setIsSavingProgress(false);
    }
  }, [session.hasImage, isSavingProgress, saveEditorProgress]);

  useEffect(() => {
    if (!session.hasImage || !session.hasUnsavedThumbChanges) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [session.hasImage, session.hasUnsavedThumbChanges]);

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
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        if (session.hasImage && session.hasUnsavedThumbChanges) {
          e.preventDefault();
          void handleSaveProgress();
        }
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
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
    handleSaveProgress,
    session.hasImage,
    session.hasUnsavedThumbChanges,
    session.isComparingToggle,
    setEditorComparingToggle,
  ]);

  const handleBack = async () => {
    if (session.hasImage && session.hasUnsavedThumbChanges) {
      setUnsavedExitOpen(true);
      return;
    }
    await leaveEditor();
    navigate('/');
  };

  const handleSaveAndExit = async () => {
    const ok = await handleSaveProgress();
    if (ok) {
      setUnsavedExitOpen(false);
      navigate('/');
    }
  };

  const handleDiscardAndExit = async () => {
    setUnsavedExitOpen(false);
    await discardEditorChanges();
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
    applyEditorParams(
      {
        ...DEFAULT_FILM_PARAMS,
        recipeEnabled: false,
        wbWhiteR: session.params.wbWhiteR,
        wbWhiteG: session.params.wbWhiteG,
        wbWhiteB: session.params.wbWhiteB,
        wbAmbR: session.params.wbAmbR,
        wbAmbG: session.params.wbAmbG,
        wbAmbB: session.params.wbAmbB,
        lutExpectsSrgb: session.params.lutExpectsSrgb,
        inputIsSrgb: session.params.inputIsSrgb,
        showOriginal: session.params.showOriginal,
        lightroom: session.params.lightroom,
      },
      true
    );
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

  const handleSelectCustomFilmStock = async (stockId: FilmStockId) => {
    const entry = officialLuts.find((l) => l.stockId === stockId);
    if (!entry) return;
    pushHistoryBeforeMutation();
    setActiveCommunityRecipe(null);
    await selectEditorFilm(entry);
    if (useDarkroomStore.getState().activeEditorSession.params.recipeEnabled === false) {
      applyEditorParams(
        {
          ...useDarkroomStore.getState().activeEditorSession.params,
          recipeEnabled: true,
        },
        true
      );
    }
  };

  const handlePreviewRecipeParams = (next: FilmParams) => {
    previewEditorParams(next);
  };

  const handleCommitRecipeParams = (next: FilmParams) => {
    pushHistoryBeforeMutation();
    setEditorActiveRecipeId(null);
    setActiveCommunityRecipe(null);
    applyEditorParams(next, true);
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
    subjectEncodeSeqRef.current += 1;
    pushHistoryBeforeMutation();
    setActiveCommunityRecipe(null);
    setRemovalStrokes([]);
    setRemovalBaseLayer(null);
    setRemovalHistory([]);
    setRemovalRedoHistory([]);
    restoreDraftRef.current = null;
    setRemovalShapeTool((prev) => (prev === 'restore' ? 'polygon' : prev));
    resetEditorParams();
  };

  const handleResetActiveTool = () => {
    if (!activeTool || activeTool === 'PRESETS') {
      return;
    }
    if (activeTool === 'REMOVE') {
      handleClearAllRemovalPatches();
      return;
    }
    if (activeTool === 'SUBJECT') {
      pushHistoryBeforeMutation();
      applyEditorParams(
        {
          ...session.params,
          subjectExposureEv: 0,
          backgroundExposureEv: 0,
        },
        true
      );
      return;
    }
    commitLr(getLightroomResetPatchForTool(activeTool));
  };

  const handleEncodeSubject = useCallback(
    async (options?: {
      restorePoints?: SubjectPromptPoint[];
      useAutoMaskBase?: boolean;
      hideOverlayAfter?: boolean;
      persistMaskCache?: boolean;
    }) => {
      if (!session.hasImage) return;
      const reqId = ++subjectEncodeSeqRef.current;
      const targetRecentId =
        useDarkroomStore.getState().activeEditorSession.recentId;
      const isStale = () =>
        reqId !== subjectEncodeSeqRef.current ||
        useDarkroomStore.getState().activeEditorSession.recentId !==
          targetRecentId;

      try {
        // Ensure full frame is captured at 1x zoom
        if (useDarkroomStore.getState().activeEditorSession.zoomScale > 1.02) {
          setEditorViewport(1, 0, 0);
        }
        const rect = nc41WebEngine.getEditorDisplayImageRect();
        // Capture uncropped, unrotated srcUv space (with Layer 2 retouch applied)
        // so the mask stays locked to image pixels across crop/rotate/straighten/flip.
        const captured = await nc41WebEngine.captureEditorCleanSourceBlob(
          1024,
          true
        );
        if (isStale()) return;
        if (!captured) {
          setSubjectStatus('error');
          setSubjectStatusMsg('Không thể trích xuất khung hình để phân tích.');
          return;
        }
        if (rect) {
          setSubjectImageRect(rect);
        }

        const restorePts =
          options?.restorePoints && options.restorePoints.length > 0
            ? options.restorePoints
            : undefined;
        const useAutoBase = options?.useAutoMaskBase ?? true;

        setSubjectPoints(restorePts ?? []);
        setSubjectUseAutoBase(useAutoBase);
        setSubjectMask(null);
        setSubjectInvertMask(false);
        setSubjectShowMask(!options?.hideOverlayAfter);
        setSubjectStatus('encoding');
        setSubjectProgress(null);
        setSubjectStatusMsg('Đang tách chủ thể bằng AI…');

        const result = await subjectMaskClient.encodeImage(captured.blob, {
          restorePoints: restorePts,
          useAutoMaskBase: useAutoBase,
          preferWholeObject: Boolean(restorePts && !useAutoBase),
        });
        if (isStale()) return;

        setSubjectMask(result);
        setSubjectPoints(restorePts ?? []);
        nc41WebEngine.setEditorSubjectMask(
          result.mask,
          result.width,
          result.height,
          result.pngBlob ?? null
        );

        if (options?.persistMaskCache && targetRecentId && result.pngBlob) {
          await webDarkroomStorage.saveBinaryFile(
            subjectMaskStorageKey(targetRecentId),
            result.pngBlob
          );
          if (isStale()) return;
        }

        const paramsNow =
          useDarkroomStore.getState().activeEditorSession.params;
        if (paramsNow.subjectAutoMask !== useAutoBase && !options?.hideOverlayAfter) {
          applyEditorParams(
            {
              ...paramsNow,
              subjectAutoMask: useAutoBase,
              subjectPoints: restorePts,
            },
            false
          );
        }

        setSubjectStatus('ready');
        setSubjectProgress(100);
        setSubjectStatusMsg('Chạm thêm trên ảnh để tinh chỉnh vùng chọn');
      } catch (err) {
        if (isStale()) return;
        setSubjectStatus('error');
        setSubjectProgress(null);
        setSubjectStatusMsg(
          err instanceof Error
            ? err.message
            : 'Chưa thể chuẩn bị ảnh, thử lại nhé'
        );
      }
    },
    [session.hasImage, setEditorViewport, applyEditorParams]
  );

  // Auto-scan when opening the Subject tab, OR restore missing cache mask when reopening a photo with saved edits
  useEffect(() => {
    if (!session.hasImage || subjectStatus !== 'idle') return;
    if (nc41WebEngine.getEditorSubjectMask()) return;

    const savedPoints = session.params.subjectPoints;
    const savedAutoBase = session.params.subjectAutoMask !== false;
    const hasSavedLocalExp =
      Math.abs(session.params.subjectExposureEv ?? 0) > 0.01 ||
      Math.abs(session.params.backgroundExposureEv ?? 0) > 0.01;
    const shouldRestore =
      hasSavedLocalExp &&
      (savedAutoBase || Boolean(savedPoints && savedPoints.length > 0));
    if (activeTool !== 'SUBJECT' && !shouldRestore) return;

    const photoKey = `${session.recentId ?? 'unsaved'}`;
    if (autoScanPhotoKeyRef.current === photoKey) return;
    autoScanPhotoKeyRef.current = photoKey;

    if (shouldRestore) {
      subjectMaskClient.warmup();
      const timer = window.setTimeout(() => {
        void handleEncodeSubject({
          restorePoints:
            savedPoints && savedPoints.length > 0 ? savedPoints : undefined,
          useAutoMaskBase: savedAutoBase,
          hideOverlayAfter: activeTool !== 'SUBJECT',
          persistMaskCache: true,
        });
      }, 120);
      return () => window.clearTimeout(timer);
    }

    void handleEncodeSubject({
      restorePoints:
        savedPoints && savedPoints.length > 0 ? savedPoints : undefined,
      useAutoMaskBase: savedAutoBase,
    });
  }, [
    activeTool,
    session.hasImage,
    session.recentId,
    session.params.subjectPoints,
    session.params.subjectAutoMask,
    session.params.subjectExposureEv,
    session.params.backgroundExposureEv,
    subjectStatus,
    handleEncodeSubject,
  ]);

  const handleAddSubjectPoint = async (x: number, y: number) => {
    if (subjectStatus !== 'ready' || subjectIsDecoding) return;
    const reqId = ++subjectEncodeSeqRef.current;
    const targetRecentId =
      useDarkroomStore.getState().activeEditorSession.recentId;
    const isStale = () =>
      reqId !== subjectEncodeSeqRef.current ||
      useDarkroomStore.getState().activeEditorSession.recentId !==
        targetRecentId;

    const nextPoints: SubjectPromptPoint[] = [
      ...subjectPoints,
      { x, y, label: subjectPointMode },
    ];
    setSubjectPoints(nextPoints);
    setSubjectIsDecoding(true);
    setSubjectShowMask(true);
    setSubjectStatusMsg('Đang cập nhật vùng chọn…');
    try {
      let fallbackBlob: Blob | null = null;
      if (!subjectMaskClient.hasActiveEmbedding()) {
        const captured = await nc41WebEngine.captureEditorCleanSourceBlob(
          1024,
          true
        );
        if (isStale()) return;
        fallbackBlob = captured?.blob ?? null;
      }

      const result = await subjectMaskClient.decodePoints(nextPoints, {
        useAutoMaskBase: subjectUseAutoBase,
        preferWholeObject: !subjectUseAutoBase && nextPoints.length === 1,
        fallbackImageBlob: fallbackBlob,
      });
      if (isStale()) return;

      setSubjectMask(result);
      nc41WebEngine.setEditorSubjectMask(
        result.mask,
        result.width,
        result.height,
        result.pngBlob ?? null
      );
      const latest = useDarkroomStore.getState().activeEditorSession.params;
      applyEditorParams(
        {
          ...latest,
          subjectPoints: nextPoints,
          subjectAutoMask: subjectUseAutoBase,
        },
        true
      );
      setSubjectStatus('ready');
      setSubjectProgress(100);
      setSubjectStatusMsg(
        result.bbox
          ? 'Chạm thêm để chỉnh vùng chọn'
          : 'Thử chạm vào chỗ khác trên chủ thể'
      );
    } catch (err) {
      if (isStale()) return;
      setSubjectStatus('ready');
      setSubjectStatusMsg(
        err instanceof Error ? err.message : 'Chưa tách được vùng này'
      );
    } finally {
      if (!isStale()) {
        setSubjectIsDecoding(false);
      }
    }
  };

  const handleClearSubjectPoints = () => {
    subjectEncodeSeqRef.current += 1;
    setSubjectIsDecoding(false);
    setSubjectPoints([]);
    setSubjectMask(null);
    setSubjectUseAutoBase(false);
    setSubjectPointMode(1);
    setSubjectInvertMask(false);
    setSubjectShowMask(true);
    nc41WebEngine.setEditorSubjectMask(null, 0, 0, null);
    pushHistoryBeforeMutation();
    applyEditorParams(
      {
        ...session.params,
        subjectPoints: undefined,
        subjectAutoMask: false,
      },
      true
    );
    if (subjectStatus === 'ready') {
      setSubjectStatusMsg('Chạm vào chủ thể trên ảnh');
    }
  };

  const handleSubjectExposurePreview = (ev: number) => {
    setSubjectShowMask(false);
    previewEditorParams({ ...session.params, subjectExposureEv: ev });
  };

  const handleSubjectExposureCommit = (ev: number) => {
    setSubjectShowMask(false);
    pushHistoryBeforeMutation();
    applyEditorParams({ ...session.params, subjectExposureEv: ev }, true);
  };

  const handleBackgroundExposurePreview = (ev: number) => {
    setSubjectShowMask(false);
    previewEditorParams({ ...session.params, backgroundExposureEv: ev });
  };

  const handleBackgroundExposureCommit = (ev: number) => {
    setSubjectShowMask(false);
    pushHistoryBeforeMutation();
    applyEditorParams({ ...session.params, backgroundExposureEv: ev }, true);
  };

  const markEditorUnsaved = useCallback(() => {
    useDarkroomStore.setState((s) => ({
      activeEditorSession: {
        ...s.activeEditorSession,
        hasUnsavedThumbChanges: true,
      },
    }));
  }, []);

  const applyRetouchStack = useCallback(
    (base: RetouchLayerBuffer | null, entries: RetouchHistoryEntry[]) => {
      const composited = compositeRetouchHistory(entries, base);
      nc41WebEngine.setEditorRetouchLayer(composited, null);
      // Force SAM 2.1 to re-encode against cleaned Layer 2 if user switches back to Subject
      subjectEncodeSeqRef.current += 1;
      subjectMaskClient.clearEmbedding();
      autoScanPhotoKeyRef.current = null;
      markEditorUnsaved();
    },
    [markEditorUnsaved]
  );

  const clientPointToSourceUv = useCallback(
    (clientX: number, clientY: number) => {
      const container = containerRef.current;
      const rect = nc41WebEngine.getEditorDisplayImageRect();
      const current = useDarkroomStore.getState().activeEditorSession;
      if (
        !container ||
        !rect ||
        rect.w <= 0 ||
        rect.h <= 0 ||
        current.imageWidth <= 0 ||
        current.imageHeight <= 0
      ) {
        return null;
      }
      const bounds = container.getBoundingClientRect();
      const imgLeft = bounds.left + rect.x * bounds.width;
      const imgTop = bounds.top + rect.y * bounds.height;
      const imgW = rect.w * bounds.width;
      const imgH = rect.h * bounds.height;
      const fx = (clientX - imgLeft) / imgW;
      const fy = (clientY - imgTop) / imgH;
      if (fx < 0 || fx > 1 || fy < 0 || fy > 1) return null;

      const geom = computeFrameGeometry(
        current.imageWidth,
        current.imageHeight,
        current.params,
        false
      );
      const curLr = getLightroom(current.params);
      const srcPt = frameUvToSourceUv(
        fx,
        fy,
        geom,
        Boolean(curLr.flipH),
        Boolean(curLr.flipV)
      );
      const srcLongest = Math.max(current.imageWidth, current.imageHeight);
      const frameScale = geom.effWidth > 0 ? imgW / geom.effWidth : 1;
      const radiusNorm =
        removalBrushSize / 2 / Math.max(1, srcLongest * Math.max(frameScale, 0.01));
      return {
        point: {
          x: Math.max(0, Math.min(1, srcPt.x)),
          y: Math.max(0, Math.min(1, srcPt.y)),
        },
        radiusNorm,
        rect,
      };
    },
    [removalBrushSize]
  );

  const handleClosePolygonDraft = useCallback(() => {
    setDraftPolygonPoints((prev) => {
      if (prev.length < 3) return prev;
      setRemovalStrokes((s) => [
        ...s,
        { kind: 'polygon', points: prev, radiusNorm: 0 },
      ]);
      setRemovalStatusMsg('Đã khép vùng đa giác · Bấm Xóa vật thể');
      return [];
    });
    setPolygonHoverPoint(null);
  }, []);

  const handleApplyRemoval = async () => {
    const strokesToApply: RemovalStroke[] =
      draftPolygonPoints.length >= 3
        ? [
            ...removalStrokes,
            { kind: 'polygon', points: draftPolygonPoints, radiusNorm: 0 },
          ]
        : removalStrokes;

    if (!session.hasImage || strokesToApply.length === 0 || removalIsProcessing) {
      return;
    }
    if (draftPolygonPoints.length >= 3) {
      setRemovalStrokes(strokesToApply);
      setDraftPolygonPoints([]);
      setPolygonHoverPoint(null);
    }
    setRemovalIsProcessing(true);
    setRemovalStatusMsg(
      removalMode === 'generative'
        ? 'Đang tái tạo bằng FLUX.1 Fill… (lần đầu có thể chờ 30–60s)'
        : 'Đang xóa và tái tạo vùng ảnh…'
    );
    try {
      const captured = await nc41WebEngine.captureEditorCleanSourceBlob(
        1536,
        true
      );
      if (!captured) {
        throw new Error('Không thể trích xuất ảnh gốc sạch để xử lý.');
      }
      const maskBlob = await renderStrokesToMaskPngBlob(
        strokesToApply,
        captured.width,
        captured.height
      );
      if (!maskBlob) {
        throw new Error('Vùng chọn chưa hợp lệ, hãy thử vẽ lại.');
      }

      const { patch, inpaintMs } = await runObjectInpaint(
        captured.blob,
        maskBlob,
        {
          mode: removalMode,
          dilatePx: removalMode === 'generative' ? 10 : 6,
          featherPx: 8,
        }
      );

      const nextHistory: RetouchHistoryEntry[] = [
        ...removalHistory,
        { kind: 'patch', patch },
      ];
      setRemovalHistory(nextHistory);
      setRemovalRedoHistory([]);
      setRemovalStrokes([]);
      setDraftPolygonPoints([]);
      setPolygonHoverPoint(null);
      applyRetouchStack(removalBaseLayer, nextHistory);
      setRemovalStatusMsg(
        `Đã xóa xong (${Math.round(inpaintMs)}ms) · Chọn tiếp hoặc dùng Khôi phục`
      );
    } catch (err) {
      setRemovalStatusMsg(
        err instanceof Error
          ? err.message
          : 'Không thể xóa vật thể, vui lòng thử lại.'
      );
    } finally {
      setRemovalIsProcessing(false);
    }
  };

  const handleUndoRemovalPatch = () => {
    if (removalHistory.length === 0 || removalIsProcessing) return;
    const last = removalHistory[removalHistory.length - 1];
    const nextHistory = removalHistory.slice(0, -1);
    setRemovalHistory(nextHistory);
    setRemovalRedoHistory((prev) => [last, ...prev]);
    applyRetouchStack(removalBaseLayer, nextHistory);
    setRemovalStatusMsg(
      last.kind === 'restore'
        ? 'Đã hoàn tác nét khôi phục gần nhất'
        : 'Đã hoàn tác lần xóa gần nhất'
    );
  };

  const handleRedoRemovalPatch = () => {
    if (removalRedoHistory.length === 0 || removalIsProcessing) return;
    const next = removalRedoHistory[0];
    const nextHistory = [...removalHistory, next];
    setRemovalHistory(nextHistory);
    setRemovalRedoHistory((prev) => prev.slice(1));
    applyRetouchStack(removalBaseLayer, nextHistory);
    setRemovalStatusMsg(
      next.kind === 'restore'
        ? 'Đã làm lại nét khôi phục'
        : 'Đã làm lại lần xóa'
    );
  };

  const handleClearAllRemovalPatches = () => {
    if (removalIsProcessing) return;
    setRemovalStrokes([]);
    setDraftPolygonPoints([]);
    setPolygonHoverPoint(null);
    setRemovalBaseLayer(null);
    setRemovalHistory([]);
    setRemovalRedoHistory([]);
    restoreDraftRef.current = null;
    setRemovalShapeTool((prev) => (prev === 'restore' ? 'polygon' : prev));
    nc41WebEngine.setEditorRetouchLayer(null, null);
    subjectMaskClient.clearEmbedding();
    autoScanPhotoKeyRef.current = null;
    markEditorUnsaved();
    setRemovalStatusMsg('Đã khôi phục toàn bộ ảnh gốc');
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

    const g = gestureRef.current;
    const isCropMode = activeTool === 'CROP';
    const isRemoveMode = activeTool === 'REMOVE';
    const isSubjectSelectReady =
      activeTool === 'SUBJECT' && subjectStatus === 'ready';

    if (wheelCommitTimerRef.current !== null) {
      clearWheelCommitTimer();
      setEditorViewport(g.liveZoom, g.livePanX, g.livePanY);
    }

    const currentViewport = useDarkroomStore.getState().activeEditorSession;

    if (pointersRef.current.size === 1 && isRemoveMode) {
      clearLongPressTimer();
      if (!removalIsProcessing && removalShapeTool === 'brush') {
        const hit = clientPointToSourceUv(e.clientX, e.clientY);
        if (hit) {
          isDrawingRemovalRef.current = true;
          setSubjectImageRect(hit.rect);
          setRemovalStrokes((prev) => [
            ...prev,
            { kind: 'brush', points: [hit.point], radiusNorm: hit.radiusNorm },
          ]);
        }
        return;
      }
      if (!removalIsProcessing && removalShapeTool === 'restore') {
        const hit = clientPointToSourceUv(e.clientX, e.clientY);
        const activeLayer = nc41WebEngine.getEditorRetouchLayer();
        if (hit && activeLayer) {
          const snapData = new Uint8Array(activeLayer.data);
          const workData = new Uint8Array(activeLayer.data);
          const changed = applyRestoreSegmentInPlace(
            workData,
            snapData,
            activeLayer.width,
            activeLayer.height,
            hit.point,
            hit.point,
            hit.radiusNorm
          );
          restoreDraftRef.current = {
            stroke: {
              kind: 'brush',
              points: [hit.point],
              radiusNorm: hit.radiusNorm,
            },
            snapData,
            workData,
            width: activeLayer.width,
            height: activeLayer.height,
            changed,
          };
          setSubjectImageRect(hit.rect);
          setPolygonHoverPoint(hit.point);
          if (changed) {
            nc41WebEngine.setEditorRetouchLayer(
              {
                width: activeLayer.width,
                height: activeLayer.height,
                data: workData,
              },
              null
            );
          }
        }
        return;
      }
    }

    if (pointersRef.current.size === 1) {
      const now = Date.now();
      const tapDist = Math.hypot(e.clientX - g.lastTapX, e.clientY - g.lastTapY);
      if (
        !isCropMode &&
        !isSubjectSelectReady &&
        now - g.lastTapAt < 280 &&
        tapDist < 36
      ) {
        clearLongPressTimer();
        if (currentViewport.zoomScale > 1.05) {
          resetViewport();
        } else {
          const targetZoom = 2.5;
          const focal = clientToCanvasOffset(e.clientX, e.clientY);
          const ratio = targetZoom / Math.max(currentViewport.zoomScale, 1);
          const targetPanX = focal.x - (focal.x - currentViewport.panX) * ratio;
          const targetPanY = focal.y - (focal.y - currentViewport.panY) * ratio;
          setEditorViewport(targetZoom, targetPanX, targetPanY);
          const latest = useDarkroomStore.getState().activeEditorSession;
          g.liveZoom = latest.zoomScale;
          g.livePanX = latest.panX;
          g.livePanY = latest.panY;
        }
        g.lastTapAt = 0;
        g.viewportChanged = false;
        g.pinching = false;
        return;
      }

      g.lastTapAt = now;
      g.lastTapX = e.clientX;
      g.lastTapY = e.clientY;
      g.lastX = e.clientX;
      g.lastY = e.clientY;
      g.startZoom = currentViewport.zoomScale;
      g.startPanX = currentViewport.panX;
      g.startPanY = currentViewport.panY;
      g.liveZoom = currentViewport.zoomScale;
      g.livePanX = currentViewport.panX;
      g.livePanY = currentViewport.panY;
      g.moved = false;
      g.holdingCompare = false;
      g.viewportChanged = false;
      g.pinching = false;

      clearLongPressTimer();
      if (
        !isSubjectSelectReady &&
        !(isRemoveMode && removalShapeTool === 'polygon')
      ) {
        longPressTimerRef.current = window.setTimeout(() => {
          if (!g.moved && pointersRef.current.size === 1) {
            g.holdingCompare = true;
            setIsHoldingCompare(true);
            previewEditorParams({
              ...useDarkroomStore.getState().activeEditorSession.params,
              showOriginal: true,
            });
          }
        }, 260);
      }
    } else if (pointersRef.current.size === 2 && !isCropMode) {
      isDrawingRemovalRef.current = false;
      if (restoreDraftRef.current) {
        const draft = restoreDraftRef.current;
        restoreDraftRef.current = null;
        if (draft.changed) {
          const nextHistory: RetouchHistoryEntry[] = [
            ...removalHistory,
            { kind: 'restore', stroke: draft.stroke },
          ];
          setRemovalHistory(nextHistory);
          setRemovalRedoHistory([]);
          subjectMaskClient.clearEmbedding();
          autoScanPhotoKeyRef.current = null;
          markEditorUnsaved();
        }
      }
      endHoldCompare();
      g.lastTapAt = 0;
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const mid = clientToCanvasOffset(
        (pts[0].x + pts[1].x) / 2,
        (pts[0].y + pts[1].y) / 2
      );
      g.startDist = Math.max(dist, 1);
      g.startMidX = mid.x;
      g.startMidY = mid.y;
      g.startZoom = g.liveZoom;
      g.startPanX = g.livePanX;
      g.startPanY = g.livePanY;
      g.moved = true;
      g.pinching = true;
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!session.hasImage) return;
    if (!pointersRef.current.has(e.pointerId)) {
      if (
        activeTool === 'REMOVE' &&
        !removalIsProcessing &&
        ((removalShapeTool === 'polygon' && draftPolygonPoints.length > 0) ||
          removalShapeTool === 'restore')
      ) {
        const hit = clientPointToSourceUv(e.clientX, e.clientY);
        setPolygonHoverPoint(hit ? hit.point : null);
      }
      return;
    }
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    const g = gestureRef.current;
    if (activeTool === 'CROP') return;

    if (
      activeTool === 'REMOVE' &&
      removalShapeTool === 'restore' &&
      pointersRef.current.size === 1 &&
      restoreDraftRef.current &&
      !removalIsProcessing
    ) {
      const hit = clientPointToSourceUv(e.clientX, e.clientY);
      if (hit) {
        const draft = restoreDraftRef.current;
        const prevPt = draft.stroke.points[draft.stroke.points.length - 1];
        const segChanged = applyRestoreSegmentInPlace(
          draft.workData,
          draft.snapData,
          draft.width,
          draft.height,
          prevPt,
          hit.point,
          draft.stroke.radiusNorm
        );
        draft.stroke.points.push(hit.point);
        setPolygonHoverPoint(hit.point);
        if (segChanged) {
          draft.changed = true;
          nc41WebEngine.setEditorRetouchLayer(
            {
              width: draft.width,
              height: draft.height,
              data: draft.workData,
            },
            null
          );
        }
      }
      return;
    }

    if (
      activeTool === 'REMOVE' &&
      removalShapeTool === 'brush' &&
      pointersRef.current.size === 1 &&
      isDrawingRemovalRef.current &&
      !removalIsProcessing
    ) {
      const hit = clientPointToSourceUv(e.clientX, e.clientY);
      if (hit) {
        setRemovalStrokes((prev) => {
          if (prev.length === 0) return prev;
          const last = prev[prev.length - 1];
          const updated: RemovalStroke = {
            ...last,
            points: [...last.points, hit.point],
          };
          return [...prev.slice(0, -1), updated];
        });
      }
      return;
    }

    if (pointersRef.current.size === 2 && g.pinching) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const mid = clientToCanvasOffset(
        (pts[0].x + pts[1].x) / 2,
        (pts[0].y + pts[1].y) / 2
      );
      const rawZoom = g.startZoom * (dist / g.startDist);
      const nextZoom = Math.max(1, Math.min(rawZoom, 8));
      const scaleRatio = nextZoom / Math.max(g.startZoom, 0.001);
      const nextPanX = mid.x - (g.startMidX - g.startPanX) * scaleRatio;
      const nextPanY = mid.y - (g.startMidY - g.startPanY) * scaleRatio;
      const clamped = previewEditorViewport(nextZoom, nextPanX, nextPanY);
      g.liveZoom = clamped.zoom;
      g.livePanX = clamped.panX;
      g.livePanY = clamped.panY;
      g.viewportChanged = true;
      if (activeTool === 'SUBJECT' || activeTool === 'REMOVE') {
        setSubjectImageRect(nc41WebEngine.getEditorDisplayImageRect());
      }
    } else if (pointersRef.current.size === 1 && !g.pinching) {
      const moveDist = Math.hypot(e.clientX - g.lastX, e.clientY - g.lastY);
      if (moveDist > 8) {
        g.moved = true;
        g.lastTapAt = 0;
        clearLongPressTimer();
      }
      if (g.liveZoom > 1.02 && !g.holdingCompare) {
        const { scaleX, scaleY } = clientToCanvasOffset(e.clientX, e.clientY);
        const dx = (e.clientX - g.lastX) * scaleX;
        const dy = (e.clientY - g.lastY) * scaleY;
        const clamped = previewEditorViewport(
          g.liveZoom,
          g.startPanX + dx,
          g.startPanY + dy
        );
        g.liveZoom = clamped.zoom;
        g.livePanX = clamped.panX;
        g.livePanY = clamped.panY;
        g.viewportChanged = true;
        if (activeTool === 'SUBJECT' || activeTool === 'REMOVE') {
          setSubjectImageRect(nc41WebEngine.getEditorDisplayImageRect());
        }
      }
    }
  };

  const onPointerUpOrCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.delete(e.pointerId);

    if (pointersRef.current.size === 0 && isDrawingRemovalRef.current) {
      isDrawingRemovalRef.current = false;
      return;
    }

    if (pointersRef.current.size === 0 && restoreDraftRef.current) {
      const draft = restoreDraftRef.current;
      restoreDraftRef.current = null;
      if (draft.changed) {
        const nextHistory: RetouchHistoryEntry[] = [
          ...removalHistory,
          { kind: 'restore', stroke: draft.stroke },
        ];
        setRemovalHistory(nextHistory);
        setRemovalRedoHistory([]);
        subjectMaskClient.clearEmbedding();
        autoScanPhotoKeyRef.current = null;
        markEditorUnsaved();
        setRemovalStatusMsg(
          'Đã khôi phục vùng ảnh gốc · Hoàn tác nếu lỡ tay'
        );
      }
      return;
    }

    const g = gestureRef.current;

    if (pointersRef.current.size === 1 && g.pinching) {
      const remaining = Array.from(pointersRef.current.values())[0];
      g.pinching = false;
      g.lastX = remaining.x;
      g.lastY = remaining.y;
      g.startZoom = g.liveZoom;
      g.startPanX = g.livePanX;
      g.startPanY = g.livePanY;
      g.moved = true;
      return;
    }

    if (pointersRef.current.size === 0) {
      const wasTap =
        e.type === 'pointerup' &&
        !g.moved &&
        !g.pinching &&
        !g.holdingCompare &&
        !g.viewportChanged;

      endHoldCompare();
      g.pinching = false;
      if (session.hasImage && g.viewportChanged) {
        g.viewportChanged = false;
        setEditorViewport(g.liveZoom, g.livePanX, g.livePanY);
      }

      if (
        wasTap &&
        activeTool === 'REMOVE' &&
        removalShapeTool === 'polygon' &&
        !removalIsProcessing
      ) {
        const hit = clientPointToSourceUv(e.clientX, e.clientY);
        if (hit) {
          setSubjectImageRect(hit.rect);
          const container = containerRef.current;
          const geom = computeFrameGeometry(
            session.imageWidth,
            session.imageHeight,
            params,
            false
          );
          const flipH = Boolean(lr.flipH);
          const flipV = Boolean(lr.flipV);

          // Close polygon if user taps near the first vertex (with >= 3 vertices)
          if (draftPolygonPoints.length >= 3 && container) {
            const firstFrame = sourceUvToFrameUv(
              draftPolygonPoints[0].x,
              draftPolygonPoints[0].y,
              geom,
              flipH,
              flipV
            );
            const bounds = container.getBoundingClientRect();
            const firstClientX =
              bounds.left +
              (hit.rect.x + firstFrame.x * hit.rect.w) * bounds.width;
            const firstClientY =
              bounds.top +
              (hit.rect.y + firstFrame.y * hit.rect.h) * bounds.height;
            if (
              Math.hypot(e.clientX - firstClientX, e.clientY - firstClientY) <=
              22
            ) {
              handleClosePolygonDraft();
              return;
            }
          }

          setDraftPolygonPoints((prev) => [...prev, hit.point]);
        }
        return;
      }

      if (
        wasTap &&
        activeTool === 'SUBJECT' &&
        subjectStatus === 'ready' &&
        !subjectIsDecoding
      ) {
        const container = containerRef.current;
        const rect = nc41WebEngine.getEditorDisplayImageRect();
        if (container && rect && rect.w > 0 && rect.h > 0) {
          const bounds = container.getBoundingClientRect();
          const imgLeft = bounds.left + rect.x * bounds.width;
          const imgTop = bounds.top + rect.y * bounds.height;
          const imgW = rect.w * bounds.width;
          const imgH = rect.h * bounds.height;
          const nx = (e.clientX - imgLeft) / imgW;
          const ny = (e.clientY - imgTop) / imgH;
          if (nx >= 0 && nx <= 1 && ny >= 0 && ny <= 1) {
            const current = useDarkroomStore.getState().activeEditorSession;
            const curLr = getLightroom(current.params);
            const geom = computeFrameGeometry(
              current.imageWidth,
              current.imageHeight,
              current.params,
              false
            );
            const srcPt = frameUvToSourceUv(
              nx,
              ny,
              geom,
              Boolean(curLr.flipH),
              Boolean(curLr.flipV)
            );
            setSubjectImageRect(rect);
            void handleAddSubjectPoint(
              Math.max(0, Math.min(1, srcPt.x)),
              Math.max(0, Math.min(1, srcPt.y))
            );
          }
        }
      }
    }
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const onWheel = (e: WheelEvent) => {
      if (!session.hasImage || activeTool === 'CROP') return;
      e.preventDefault();

      const g = gestureRef.current;
      const storeSession = useDarkroomStore.getState().activeEditorSession;
      const usingLive = wheelCommitTimerRef.current !== null;
      const curZoom = usingLive ? g.liveZoom : storeSession.zoomScale;
      const curPanX = usingLive ? g.livePanX : storeSession.panX;
      const curPanY = usingLive ? g.livePanY : storeSession.panY;

      const modeMult =
        e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? container.clientHeight : 1;
      const dx = e.deltaX * modeMult;
      const dy = e.deltaY * modeMult;
      const focal = clientToCanvasOffset(e.clientX, e.clientY);

      let nextZoom = curZoom;
      let nextPanX = curPanX;
      let nextPanY = curPanY;

      const isPanGesture =
        !e.ctrlKey &&
        !e.metaKey &&
        curZoom > 1.02 &&
        (Math.abs(dx) > 0 || e.shiftKey);

      if (isPanGesture) {
        const panDx = e.shiftKey && dx === 0 ? dy : dx;
        const panDy = e.shiftKey && dx === 0 ? 0 : dy;
        nextPanX = curPanX - panDx * focal.scaleX;
        nextPanY = curPanY - panDy * focal.scaleY;
      } else {
        const sensitivity = e.ctrlKey || e.metaKey ? 0.01 : 0.0025;
        const factor = Math.exp(-dy * sensitivity);
        nextZoom = Math.max(1, Math.min(curZoom * factor, 8));
        const ratio = nextZoom / Math.max(curZoom, 1);
        nextPanX = focal.x - (focal.x - curPanX) * ratio;
        nextPanY = focal.y - (focal.y - curPanY) * ratio;
      }

      const clamped = previewEditorViewport(nextZoom, nextPanX, nextPanY);
      g.liveZoom = clamped.zoom;
      g.livePanX = clamped.panX;
      g.livePanY = clamped.panY;
      if (activeTool === 'SUBJECT' || activeTool === 'REMOVE') {
        setSubjectImageRect(nc41WebEngine.getEditorDisplayImageRect());
      }

      clearWheelCommitTimer();
      wheelCommitTimerRef.current = window.setTimeout(() => {
        wheelCommitTimerRef.current = null;
        setEditorViewport(g.liveZoom, g.livePanX, g.livePanY);
      }, 80);
    };

    container.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      container.removeEventListener('wheel', onWheel);
      clearWheelCommitTimer();
    };
  }, [
    session.hasImage,
    activeTool,
    clientToCanvasOffset,
    previewEditorViewport,
    setEditorViewport,
    clearWheelCommitTimer,
  ]);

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
  const hasRemovalEdits = Boolean(removalBaseLayer) || removalHistory.length > 0;
  const activeToolModifiedCount = activeTool
    ? activeTool === 'REMOVE'
      ? hasRemovalEdits
        ? 1
        : 0
      : getToolModifiedCount(activeTool, params)
    : 0;

  return (
    <div className="flex h-dvh flex-col bg-black">
      <input
        ref={fileInputRef}
        type="file"
        accept={RAW_FILE_ACCEPT}
        className="hidden"
        onChange={handleFileChange}
      />

      {/* 1. Minimal Frosted Mobile Top Bar */}
      <header className="flex min-h-[52px] shrink-0 items-center justify-between gap-2 border-b border-white/[0.06] bg-black/85 px-2.5 pt-[env(safe-area-inset-top)] backdrop-blur-xl">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <button
            type="button"
            onClick={() => void handleBack()}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white transition-all active:scale-90 active:bg-white/10"
            aria-label="Quay lại"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>

          <div className="flex min-w-0 flex-col">
            <p className="truncate text-sm font-semibold leading-tight text-white">
              {session.hasImage ? activeLookLabel : 'Phòng tối'}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            disabled={history.past.length === 0}
            onClick={() => void handleUndo()}
            className="flex h-9 w-9 items-center justify-center rounded-full text-white transition-all active:scale-90 active:bg-white/10 disabled:text-[#3A3A3A]"
            aria-label="Hoàn tác"
          >
            <Undo2 className="h-4 w-4" />
          </button>

          <button
            type="button"
            disabled={history.future.length === 0}
            onClick={() => void handleRedo()}
            className="flex h-9 w-9 items-center justify-center rounded-full text-white transition-all active:scale-90 active:bg-white/10 disabled:text-[#3A3A3A]"
            aria-label="Làm lại"
          >
            <Redo2 className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => setMoreMenuOpen(true)}
            className="relative flex h-9 w-9 items-center justify-center rounded-full text-white transition-all active:scale-90 active:bg-white/10"
            aria-label="Tùy chọn khác"
          >
            <MoreHorizontal className="h-4 w-4" />
            {session.hasImage && session.hasUnsavedThumbChanges && (
              <span
                className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[#E5A93C]"
                aria-hidden="true"
              />
            )}
          </button>
        </div>
      </header>

      {/* 2. Uncluttered Photo Canvas */}
      <div
        ref={containerRef}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUpOrCancel}
        onPointerCancel={onPointerUpOrCancel}
        className={`relative min-h-0 flex-1 touch-none select-none overflow-hidden bg-black ${
          session.hasImage &&
          activeTool === 'REMOVE' &&
          !removalIsProcessing
            ? 'cursor-crosshair'
            : session.hasImage && activeTool !== 'CROP' && session.zoomScale > 1.02
              ? 'cursor-grab active:cursor-grabbing'
              : session.hasImage &&
                  activeTool === 'SUBJECT' &&
                  subjectStatus === 'ready'
                ? subjectIsDecoding
                  ? 'cursor-wait'
                  : 'cursor-crosshair'
                : ''
        }`}
      >
        <canvas ref={canvasRef} className="block h-full w-full" />

        {!session.hasImage && (
          <div className="absolute inset-0 flex items-center justify-center bg-[radial-gradient(circle_at_center,rgba(255,255,255,0.05)_0%,rgba(0,0,0,0)_65%)] p-6">
            <div className="flex w-full max-w-[300px] flex-col gap-3">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex w-full flex-col items-center justify-center gap-2.5 rounded-3xl border border-dashed border-white/15 bg-white/[0.04] p-7 text-center backdrop-blur-md transition-all active:scale-[0.98] active:bg-white/[0.08]"
              >
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/10 text-white">
                  <ImagePlus className="h-6 w-6" />
                </div>
                <p className="text-sm font-semibold text-white">
                  Mở ảnh RAW từ máy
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
                className="flex w-full items-center justify-center gap-2 rounded-2xl border border-white/10 bg-white/[0.04] py-3.5 text-xs font-medium text-[#E5E5E5] backdrop-blur-md transition-all active:scale-[0.98] active:bg-white/[0.08]"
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

        {/* Interactive Subject Detection Overlay (Subject mode only) */}
        {session.hasImage && activeTool === 'SUBJECT' && (
          <SubjectMaskOverlay
            containerWidth={containerSize.width}
            containerHeight={containerSize.height}
            imageWidth={session.imageWidth}
            imageHeight={session.imageHeight}
            imageRect={subjectImageRect}
            params={params}
            maskResult={subjectMask}
            points={subjectPoints}
            showMask={subjectShowMask}
            invertMask={subjectInvertMask}
          />
        )}

        {/* Interactive Object Removal Overlay (Brush + Polygon Lasso + Restore Brush) */}
        {session.hasImage && activeTool === 'REMOVE' && (
          <ObjectRemovalOverlay
            containerWidth={containerSize.width}
            containerHeight={containerSize.height}
            imageWidth={session.imageWidth}
            imageHeight={session.imageHeight}
            imageRect={subjectImageRect}
            params={params}
            strokes={removalStrokes}
            draftPolygonPoints={draftPolygonPoints}
            hoverPoint={
              removalShapeTool === 'polygon' || removalShapeTool === 'restore'
                ? polygonHoverPoint
                : null
            }
            restoreBrushRadiusPx={
              removalShapeTool === 'restore'
                ? Math.max(4, removalBrushSize / 2)
                : null
            }
          />
        )}

        {/* Always-On Histogram & Optional Zoom Badge */}
        {session.hasImage && (
          <div className="absolute left-3 top-2.5 flex flex-col items-start gap-2">
            <HistogramOverlay data={histogramData} />
            {session.zoomScale > 1.02 && (
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={resetViewport}
                className="font-mono-tech rounded-full bg-black/75 px-2.5 py-1 text-xs text-white backdrop-blur-sm"
              >
                {session.zoomScale.toFixed(1)}x
              </button>
            )}
          </div>
        )}

        {/* Before/After Indicator (Top-Center Floating Pill) */}
        {session.hasImage && isShowingOriginal && (
          <div className="pointer-events-none absolute left-1/2 top-3 -translate-x-1/2 rounded-full border border-white/15 bg-black/75 px-3 py-1 shadow-lg backdrop-blur-md">
            <span className="font-mono-tech text-xs font-medium text-white">
              ẢNH GỐC
            </span>
          </div>
        )}

        {/* Full-Screen Look Pill when bottom sheet is collapsed */}
        {session.hasImage && !activeTool && (
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => setActiveTool('PRESETS')}
            className="absolute bottom-3 left-3 flex items-center gap-1.5 rounded-full border border-white/15 bg-black/65 px-3 py-1.5 text-xs font-medium text-white shadow-lg backdrop-blur-md transition-all active:scale-95"
          >
            <Layers className="h-3.5 w-3.5 text-[#E5A93C]" />
            <span className="max-w-[160px] truncate">{activeLookLabel}</span>
          </button>
        )}

        {/* Press-and-Hold Compare Original Button */}
        {session.hasImage && (
          <button
            type="button"
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={(e) => {
              e.stopPropagation();
              (e.currentTarget as HTMLButtonElement).setPointerCapture(
                e.pointerId
              );
              setIsHoldingCompare(true);
              previewEditorParams({
                ...useDarkroomStore.getState().activeEditorSession.params,
                showOriginal: true,
              });
            }}
            onPointerUp={(e) => {
              e.stopPropagation();
              setIsHoldingCompare(false);
              const latest =
                useDarkroomStore.getState().activeEditorSession;
              previewEditorParams({
                ...latest.params,
                showOriginal: latest.isComparingToggle,
              });
            }}
            onPointerCancel={(e) => {
              e.stopPropagation();
              setIsHoldingCompare(false);
              const latest =
                useDarkroomStore.getState().activeEditorSession;
              previewEditorParams({
                ...latest.params,
                showOriginal: latest.isComparingToggle,
              });
            }}
            onLostPointerCapture={() => {
              setIsHoldingCompare(false);
              const latest =
                useDarkroomStore.getState().activeEditorSession;
              previewEditorParams({
                ...latest.params,
                showOriginal: latest.isComparingToggle,
              });
            }}
            className={`absolute bottom-3 right-3 flex h-9 w-9 touch-none select-none items-center justify-center rounded-full border shadow-lg backdrop-blur-md transition-all active:scale-90 ${
              isShowingOriginal
                ? 'border-white bg-white text-black'
                : 'border-white/15 bg-black/65 text-white'
            }`}
            aria-label="Nhấn giữ để xem ảnh gốc"
            title="Nhấn giữ để xem ảnh gốc"
          >
            <SplitSquareHorizontal className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* 3. Calm iOS-Style Contextual Sheet */}
      {activeTool && activeToolMeta && (
        <section className="shrink-0 rounded-t-2xl border-t border-white/[0.08] bg-[#111111]/95 backdrop-blur-xl">
          {/* Tappable Collapse Handle */}
          <button
            type="button"
            onClick={() => setActiveTool(null)}
            className="flex w-full items-center justify-center pb-0.5 pt-2"
            aria-label="Thu gọn bảng công cụ"
          >
            <span className="h-1 w-9 rounded-full bg-white/20" />
          </button>

          {activeTool !== 'PRESETS' && (
            <div className="flex h-8 items-center justify-between px-4">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-semibold text-white">
                  {activeToolMeta.panelTitle}
                </span>
                {activeToolModifiedCount > 0 && (
                  <span className="h-1.5 w-1.5 rounded-full bg-[#E5A93C]" />
                )}
              </div>
              {activeToolModifiedCount > 0 && (
                <button
                  type="button"
                  onClick={handleResetActiveTool}
                  className="flex items-center gap-1 rounded-full px-2 py-0.5 text-xs text-[#9A9A9A] transition-colors hover:text-white active:scale-95"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Đặt lại</span>
                </button>
              )}
            </div>
          )}

          <div
            className={`overflow-y-auto px-4 ${
              activeTool === 'PRESETS'
                ? 'pb-2.5 pt-1.5'
                : 'max-h-[232px] pb-3 pt-0.5'
            }`}
          >
            {activeTool === 'PRESETS' ? (
              <ColorPresetsPanel
                subTab={presetSubTab}
                onSubTabChange={setPresetSubTab}
                filmStock={session.filmStock}
                params={params}
                recipes={recipes}
                activeRecipeId={session.activeRecipeId}
                activeCommunityRecipeId={activeCommunityRecipe?.id ?? null}
                onClearColorPreset={handleClearColorPreset}
                onApplySavedRecipe={(r) => void handleApplySavedRecipe(r)}
                onApplyCommunityRecipe={(r) =>
                  void handleApplyCommunityRecipe(r)
                }
                onSelectFilmStock={(s) => void handleSelectCustomFilmStock(s)}
                onPreviewParams={handlePreviewRecipeParams}
                onCommitParams={handleCommitRecipeParams}
                onPreviewPresetAmount={previewPresetAmount}
                onCommitPresetAmount={commitPresetAmount}
              />
            ) : activeTool === 'SUBJECT' ? (
              <SubjectMaskPanel
                hasImage={session.hasImage}
                status={subjectStatus}
                statusMessage={subjectStatusMsg}
                progress={subjectProgress}
                maskResult={subjectMask}
                pointsCount={subjectPoints.length}
                pointMode={subjectPointMode}
                isDecoding={subjectIsDecoding}
                showMask={subjectShowMask}
                invertMask={subjectInvertMask}
                subjectExposure={params.subjectExposureEv ?? 0}
                backgroundExposure={params.backgroundExposureEv ?? 0}
                onRetryScan={() => {
                  autoScanPhotoKeyRef.current = null;
                  void handleEncodeSubject();
                }}
                onPointModeChange={setSubjectPointMode}
                onToggleShowMask={() => setSubjectShowMask((v) => !v)}
                onToggleInvert={() => setSubjectInvertMask((v) => !v)}
                onClearPoints={handleClearSubjectPoints}
                onSubjectExposurePreview={handleSubjectExposurePreview}
                onSubjectExposureCommit={handleSubjectExposureCommit}
                onBackgroundExposurePreview={handleBackgroundExposurePreview}
                onBackgroundExposureCommit={handleBackgroundExposureCommit}
              />
            ) : activeTool === 'REMOVE' ? (
              <ObjectRemovalPanel
                hasImage={session.hasImage}
                mode={removalMode}
                shapeTool={removalShapeTool}
                brushSize={removalBrushSize}
                pendingStrokesCount={removalStrokes.length}
                draftPolygonPointsCount={draftPolygonPoints.length}
                appliedCount={
                  removalHistory.length + (removalBaseLayer ? 1 : 0)
                }
                canUndoPatch={removalHistory.length > 0}
                canRedoPatch={removalRedoHistory.length > 0}
                isProcessing={removalIsProcessing}
                statusMessage={removalStatusMsg}
                onModeChange={setRemovalMode}
                onShapeToolChange={(tool) => {
                  setRemovalShapeTool(tool);
                  setPolygonHoverPoint(null);
                  setRemovalStatusMsg(
                    tool === 'restore'
                      ? 'Quét lên vùng muốn khôi phục lại ảnh gốc'
                      : tool === 'polygon'
                        ? 'Chạm các điểm bao quanh vật thể'
                        : 'Tô lên vật thể rác cần xóa'
                  );
                }}
                onBrushSizeChange={setRemovalBrushSize}
                onClosePolygon={handleClosePolygonDraft}
                onUndoDraftPoint={() =>
                  setDraftPolygonPoints((prev) => prev.slice(0, -1))
                }
                onApplyRemoval={() => void handleApplyRemoval()}
                onClearStrokes={() => {
                  setRemovalStrokes([]);
                  setDraftPolygonPoints([]);
                  setPolygonHoverPoint(null);
                  setRemovalStatusMsg(
                    removalShapeTool === 'polygon'
                      ? 'Chạm các điểm bao quanh vật thể'
                      : removalShapeTool === 'restore'
                        ? 'Quét lên vùng muốn khôi phục lại ảnh gốc'
                        : 'Tô lên vật thể rác cần xóa'
                  );
                }}
                onUndoPatch={handleUndoRemovalPatch}
                onRedoPatch={handleRedoRemovalPatch}
                onClearAllPatches={handleClearAllRemovalPatches}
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

      {/* 4. Minimal Frosted Mobile Bottom Dock */}
      <nav
        aria-label="Công cụ chỉnh ảnh"
        className="grid shrink-0 grid-cols-8 border-t border-white/[0.06] bg-[#0A0A0A]/95 px-1 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1.5 backdrop-blur-xl"
      >
        {TOOL_DOCK_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTool === item.id;
          const modCount =
            item.id === 'REMOVE'
              ? hasRemovalEdits
                ? 1
                : 0
              : getToolModifiedCount(item.id, params);

          return (
            <button
              key={item.id}
              type="button"
              onClick={() =>
                setActiveTool((prev) => (prev === item.id ? null : item.id))
              }
              className={`flex flex-col items-center justify-center gap-1 py-0.5 transition-all active:scale-95 ${
                isActive ? 'text-white' : 'text-[#7A7A7A] hover:text-[#B8B8B8]'
              }`}
            >
              <div
                className={`relative flex items-center justify-center rounded-full px-2 py-1 transition-colors ${
                  isActive ? 'bg-white/12' : 'bg-transparent'
                }`}
              >
                <Icon
                  className="h-[18px] w-[18px]"
                  strokeWidth={isActive ? 2.1 : 1.7}
                />
                {modCount > 0 && (
                  <span
                    className="absolute right-2 top-0.5 h-1.5 w-1.5 rounded-full bg-[#E5A93C]"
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
          <button
            type="button"
            disabled={
              !session.hasImage ||
              !session.hasUnsavedThumbChanges ||
              isSavingProgress
            }
            onClick={() => {
              setMoreMenuOpen(false);
              void handleSaveProgress();
            }}
            className="flex items-center justify-between rounded-xl px-3 py-3 text-sm text-white active:bg-[#1E1E1E] disabled:opacity-45"
          >
            <div className="flex items-center gap-3">
              {isSavingProgress ? (
                <Loader2 className="h-4 w-4 animate-spin text-[#E5A93C]" />
              ) : session.hasImage && !session.hasUnsavedThumbChanges ? (
                <Check className="h-4 w-4 text-[#A3A3A3]" />
              ) : (
                <Save className="h-4 w-4 text-[#E5A93C]" />
              )}
              <span
                className={
                  session.hasImage && session.hasUnsavedThumbChanges
                    ? 'font-medium text-[#E5A93C]'
                    : 'text-white'
                }
              >
                {session.hasImage && !session.hasUnsavedThumbChanges
                  ? 'Đã lưu tiến độ'
                  : 'Lưu tiến độ'}
              </span>
            </div>
            {session.hasImage && session.hasUnsavedThumbChanges && (
              <span className="h-2 w-2 rounded-full bg-[#E5A93C]" />
            )}
          </button>

          <button
            type="button"
            disabled={!session.hasImage}
            onClick={() => {
              setMoreMenuOpen(false);
              void exportEditorFullRes(
                params.recipeEnabled === false
                  ? 'Lightroom'
                  : (activeCommunityRecipe?.name ?? activeRecipe?.name ?? null)
              );
            }}
            className="flex items-center gap-3 rounded-xl px-3 py-3 text-sm text-white active:bg-[#1E1E1E] disabled:opacity-40"
          >
            <Download className="h-4 w-4 text-[#E5E5E5]" />
            <span>Xuất ảnh</span>
          </button>

          <div className="my-1 h-px bg-white/[0.06]" />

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

      {/* 6. Import Source Sheet */}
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
            className="flex items-center gap-3 rounded-xl bg-white px-4 py-3.5 text-black active:opacity-90"
          >
            <FolderOpen className="h-5 w-5" />
            <span className="text-sm font-semibold">Từ thiết bị</span>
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
            className="flex items-center gap-3 rounded-xl border border-[#242424] bg-[#161616] px-4 py-3.5 text-white active:opacity-85"
          >
            <HardDrive className="h-5 w-5" />
            <span className="text-sm font-semibold">Google Drive</span>
          </button>
        </div>
      </BottomSheet>
      {/* 8. Unsaved Changes Exit Confirmation Sheet */}
      <BottomSheet
        open={unsavedExitOpen}
        onClose={() => {
          if (!isSavingProgress) setUnsavedExitOpen(false);
        }}
        title="Chưa lưu chỉnh sửa"
      >
        <div className="flex flex-col gap-3">
          <p className="text-sm leading-relaxed text-[#A3A3A3]">
            {session.savedBaseline?.hasSavedVersion
              ? 'Bạn có thay đổi chưa lưu. Nếu thoát ngay, ảnh sẽ quay về bản đã lưu gần nhất.'
              : 'Bạn chưa lưu tiến độ chỉnh sửa cho ảnh này. Nếu thoát ngay, ảnh sẽ quay về bản gốc ban đầu.'}
          </p>

          <div className="flex flex-col gap-2 pt-1">
            <button
              type="button"
              disabled={isSavingProgress}
              onClick={() => void handleSaveAndExit()}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-2xl bg-white text-sm font-semibold text-black transition-all active:scale-[0.98] disabled:opacity-60"
            >
              {isSavingProgress ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              <span>Lưu và thoát</span>
            </button>

            <button
              type="button"
              disabled={isSavingProgress}
              onClick={() => void handleDiscardAndExit()}
              className="flex h-11 w-full items-center justify-center rounded-2xl bg-[#FF6B6B]/15 text-sm font-semibold text-[#FF6B6B] transition-all active:scale-[0.98] disabled:opacity-50"
            >
              Thoát không lưu
            </button>

            <button
              type="button"
              disabled={isSavingProgress}
              onClick={() => setUnsavedExitOpen(false)}
              className="flex h-10 w-full items-center justify-center rounded-2xl text-sm font-medium text-[#9A9A9A] transition-colors hover:text-white active:scale-[0.98]"
            >
              Tiếp tục chỉnh sửa
            </button>
          </div>
        </div>
      </BottomSheet>
    </div>
  );
}
