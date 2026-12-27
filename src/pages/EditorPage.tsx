import {
  Activity,
  ArrowLeft,
  Check,
  ChevronLeft,
  Crop,
  FolderOpen,
  HardDrive,
  ImagePlus,
  Layers,
  Loader2,
  MoreHorizontal,
  Redo2,
  RotateCcw,
  Save,
  Search,
  SlidersHorizontal,
  SplitSquareHorizontal,
  Undo2,
  Wand2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { BottomSheet } from '@/components/BottomSheet';
import {
  ColorPresetsPanel,
  type PresetSubTab,
} from '@/components/editor/ColorPresetsPanel';
import { CropOverlay } from '@/components/editor/CropOverlay';
import { CustomColorRecipePanel } from '@/components/editor/CustomColorRecipePanel';
import {
  EditorAdjustmentPanels,
  type CropSubTab,
} from '@/components/editor/EditorAdjustmentPanels';
import {
  RETOUCH_SUB_TOOLS,
  buildResetCustomRecipeParams,
  computeAutoLightAdjustments,
  getAdjustModifiedCount,
  getAllAdjustResetPatch,
  getGroupForTool,
  getGroupModifiedCount,
  getLightroom,
  getToolModifiedCount,
  hasCustomRecipeTweaks,
  type EditorToolGroupId,
  type EditorToolTab,
  type RetouchSubToolTab,
} from '@/components/editor/editorToolUtils';
import { HistogramOverlay } from '@/components/editor/HistogramOverlay';
import {
  ObjectRemovalOverlay,
  type ActivePolygonVertex,
} from '@/components/editor/ObjectRemovalOverlay';
import {
  ObjectRemovalPanel,
  type RemovalShapeTool,
} from '@/components/editor/ObjectRemovalPanel';
import {
  SubjectMaskOverlay,
  type DisplayImageRect,
} from '@/components/editor/SubjectMaskOverlay';
import { SubjectMaskPanel } from '@/components/editor/SubjectMaskPanel';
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
  SubjectMaskBuffer,
  SubjectMaskResult,
} from '@/engine/subjectMask.types';
import { computeFrameGeometry } from '@/engine/webglFilmRenderer';
import { mapCommunityRecipeToCustomRecipe } from '@/services/nc41ApiClient';
import { useDarkroomStore } from '@/store/useDarkroomStore';
import type { ApiCommunityRecipe } from '@/types/api';
import type {
  CustomRecipe,
  EditorHistorySnapshot,
} from '@/types/darkroom';
import {
  CropAspectRatio,
  DEFAULT_FILM_PARAMS,
  FILM_STOCK_META,
  computeCropRectForAspect,
  createDefaultLightroomAdjustments,
  type FilmParams,
  type FilmStockId,
  type HistogramData,
  type LightroomAdjustments,
} from '@/types/film';
import { RAW_FILE_ACCEPT } from '@/utils/rawFiles';
import { compositeRetouchHistory } from '@/utils/retouchLayerCodec';
import {
  frameUvToSourceUv,
  renderStrokesToMaskPngBlob,
  sourceUvToFrameUv,
  type RemovalStroke,
} from '@/utils/retouchMaskGeometry';
import {
  computeMaskBbox,
  encodeMaskToPngBlob,
} from '@/utils/subjectMaskCodec';
import {
  applyFeatherToMask,
  computeSubjectMaskDimensions,
  DEFAULT_SUBJECT_FEATHER_AMOUNT,
  hasMaskCoverage,
  rasterizeHardSubjectMask,
  type SubjectMaskShapeTool,
  type SubjectMaskStroke,
  type SubjectMaskStrokeMode,
} from '@/utils/subjectMaskRaster';

const MAX_HISTORY_STEPS = 20;

const TOOL_GROUP_ITEMS: {
  id: EditorToolGroupId;
  label: string;
  icon: typeof Layers;
}[] = [
  { id: 'FILTERS', label: 'Bộ lọc', icon: Layers },
  { id: 'ADJUST', label: 'Chỉnh', icon: SlidersHorizontal },
  { id: 'RETOUCH', label: 'Sửa', icon: Wand2 },
  { id: 'CROP', label: 'Cắt', icon: Crop },
];

export function EditorPage() {
  const navigate = useNavigate();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const session = useDarkroomStore((s) => s.activeEditorSession);
  const officialLuts = useDarkroomStore((s) => s.officialLuts);
  const recentEdits = useDarkroomStore((s) => s.recentEdits);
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

  const [activeTool, setActiveTool] = useState<EditorToolTab | null>(null);
  const [lastRetouchTool, setLastRetouchTool] =
    useState<RetouchSubToolTab>('SUBJECT');
  const [presetSubTab, setPresetSubTab] = useState<PresetSubTab>(() =>
    useDarkroomStore.getState().recipes.length > 0 ? 'SAVED' : 'COMMUNITY'
  );
  const [recipeSheetOpen, setRecipeSheetOpen] = useState(false);
  const [presetSearchOpen, setPresetSearchOpen] = useState(false);
  const [cropSubTab, setCropSubTab] = useState<CropSubTab>('ASPECT');
  const [showHistogramManual, setShowHistogramManual] = useState(false);

  const handleSelectTool = useCallback((tool: EditorToolTab) => {
    setActiveTool(tool);
    if (tool === 'SUBJECT' || tool === 'REMOVE') {
      setLastRetouchTool(tool);
    }
  }, []);

  const handleSelectGroup = useCallback(
    (group: EditorToolGroupId) => {
      const currentGroup = activeTool ? getGroupForTool(activeTool) : null;
      if (currentGroup === group) {
        setActiveTool(null);
        return;
      }
      if (group === 'FILTERS') {
        setActiveTool('PRESETS');
      } else if (group === 'ADJUST') {
        setActiveTool('LIGHT');
      } else if (group === 'RETOUCH') {
        setActiveTool(lastRetouchTool);
      } else {
        setActiveTool('CROP');
      }
    },
    [activeTool, lastRetouchTool]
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

  // Manual Subject Mask state — stored in uncropped srcUv space
  const [subjectShapeTool, setSubjectShapeTool] =
    useState<SubjectMaskShapeTool>('polygon');
  const [subjectStrokeMode, setSubjectStrokeMode] =
    useState<SubjectMaskStrokeMode>('add');
  const [subjectBrushSize, setSubjectBrushSize] = useState(44);
  const [subjectFeather, setSubjectFeather] = useState(
    DEFAULT_SUBJECT_FEATHER_AMOUNT
  );
  const [subjectMask, setSubjectMask] = useState<SubjectMaskResult | null>(null);
  const [subjectStrokes, setSubjectStrokes] = useState<SubjectMaskStroke[]>([]);
  const [subjectRedoStrokes, setSubjectRedoStrokes] = useState<
    SubjectMaskStroke[]
  >([]);
  const [draftSubjectPolygonPoints, setDraftSubjectPolygonPoints] = useState<
    Array<{ x: number; y: number }>
  >([]);
  const [subjectPolygonHoverPoint, setSubjectPolygonHoverPoint] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const [subjectShowMask, setSubjectShowMask] = useState(true);
  const [subjectInvertMask, setSubjectInvertMask] = useState(false);
  const [subjectImageRect, setSubjectImageRect] =
    useState<DisplayImageRect | null>(null);
  const isDrawingSubjectRef = useRef(false);
  const subjectBaseMaskRef = useRef<SubjectMaskBuffer | null>(null);
  const subjectHardMaskRef = useRef<SubjectMaskBuffer | null>(null);
  const subjectPngSeqRef = useRef(0);
  const subjectStrokesRef = useRef<SubjectMaskStroke[]>([]);
  const draggingSubjectVertexRef = useRef<{
    target: ActivePolygonVertex;
    startClientX: number;
    startClientY: number;
    moved: boolean;
  } | null>(null);
  const [draggingSubjectVertex, setDraggingSubjectVertex] =
    useState<ActivePolygonVertex | null>(null);

  // Layer 2 Object Removal (Retouch) state — stored in uncropped srcUv space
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
    'Chạm các điểm quanh vật thể'
  );
  const isDrawingRemovalRef = useRef(false);
  const draggingVertexRef = useRef<{
    target: ActivePolygonVertex;
    startClientX: number;
    startClientY: number;
    moved: boolean;
  } | null>(null);
  const [draggingPolygonVertex, setDraggingPolygonVertex] =
    useState<ActivePolygonVertex | null>(null);
  const fluxWarmupAtRef = useRef<number>(0);

  const [historyState, setHistoryState] = useState<{
    sessionId: string | null;
    past: EditorHistorySnapshot[];
    future: EditorHistorySnapshot[];
  }>({ sessionId: session.recentId, past: [], future: [] });

  const savedHistory = useMemo(() => {
    if (!session.recentId) return null;
    return (
      recentEdits.find((r) => r.id === session.recentId)?.editHistory ?? null
    );
  }, [recentEdits, session.recentId]);

  const history = useMemo(
    () =>
      historyState.sessionId === session.recentId
        ? { past: historyState.past, future: historyState.future }
        : {
            past: savedHistory?.past ?? [],
            future: savedHistory?.future ?? [],
          },
    [historyState, session.recentId, savedHistory]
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

  // Warm up dedicated Modal FLUX.1 Fill GPU container when opening Object Removal tab
  useEffect(() => {
    if (!session.hasImage || activeTool !== 'REMOVE') return;
    const now = Date.now();
    if (now - fluxWarmupAtRef.current > 60_000) {
      fluxWarmupAtRef.current = now;
      void warmupGenerativeInpaint().catch(() => {
        fluxWarmupAtRef.current = 0;
      });
    }
  }, [activeTool, session.hasImage]);

  // Synchronize Layer 2 retouch state when active photo changes
  useEffect(() => {
    setRemovalStrokes([]);
    setDraftPolygonPoints([]);
    setPolygonHoverPoint(null);
    setRemovalHistory([]);
    setRemovalRedoHistory([]);
    draggingVertexRef.current = null;
    setDraggingPolygonVertex(null);
    setRemovalIsProcessing(false);
    setRemovalStatusMsg('Chạm các điểm quanh vật thể');
    if (!session.hasImage) {
      setRemovalBaseLayer(null);
      nc41WebEngine.setEditorRetouchLayer(null, null);
      return;
    }
    setRemovalBaseLayer(nc41WebEngine.getEditorRetouchLayer());
  }, [session.recentId, session.hasImage]);

  // Synchronize manual subject mask state when active photo changes (instant IndexedDB/Drive restore)
  useEffect(() => {
    subjectPngSeqRef.current += 1;
    isDrawingSubjectRef.current = false;
    draggingSubjectVertexRef.current = null;
    setDraggingSubjectVertex(null);
    subjectStrokesRef.current = [];
    setSubjectStrokes([]);
    setSubjectRedoStrokes([]);
    setDraftSubjectPolygonPoints([]);
    setSubjectPolygonHoverPoint(null);
    setSubjectInvertMask(false);
    setSubjectFeather(DEFAULT_SUBJECT_FEATHER_AMOUNT);

    if (!session.hasImage) {
      subjectBaseMaskRef.current = null;
      subjectHardMaskRef.current = null;
      setSubjectMask(null);
      setSubjectShowMask(true);
      setSubjectImageRect(null);
      nc41WebEngine.setEditorSubjectMask(null, 0, 0, null);
      return;
    }

    const restored = nc41WebEngine.getEditorSubjectMask();
    if (restored) {
      const cloned: SubjectMaskBuffer = {
        width: restored.width,
        height: restored.height,
        data: restored.data.slice(),
      };
      subjectBaseMaskRef.current = cloned;
      subjectHardMaskRef.current = cloned;
      setSubjectMask({
        width: restored.width,
        height: restored.height,
        mask: restored.data,
        bbox: computeMaskBbox(restored.data, restored.width, restored.height),
        pngBlob: nc41WebEngine.getEditorSubjectMaskPng() ?? undefined,
      });
      setSubjectShowMask(false);
      setSubjectImageRect(nc41WebEngine.getEditorDisplayImageRect());
    } else {
      subjectBaseMaskRef.current = null;
      subjectHardMaskRef.current = null;
      setSubjectMask(null);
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
    const state = useDarkroomStore.getState();
    const curSessionId = state.activeEditorSession.recentId;
    const seedPast =
      state.recentEdits.find((r) => r.id === curSessionId)?.editHistory?.past ??
      [];
    setHistoryState((prev) => {
      const basePast =
        prev.sessionId === curSessionId ? prev.past : seedPast;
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
    const state = useDarkroomStore.getState();
    const curSessionId = state.activeEditorSession.recentId;
    const seed = state.recentEdits.find((r) => r.id === curSessionId)
      ?.editHistory;
    setHistoryState((prev) => {
      const basePast =
        prev.sessionId === curSessionId ? prev.past : seed?.past ?? [];
      const baseFuture =
        prev.sessionId === curSessionId ? prev.future : seed?.future ?? [];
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
    const state = useDarkroomStore.getState();
    const curSessionId = state.activeEditorSession.recentId;
    const seed = state.recentEdits.find((r) => r.id === curSessionId)
      ?.editHistory;
    setHistoryState((prev) => {
      const basePast =
        prev.sessionId === curSessionId ? prev.past : seed?.past ?? [];
      const baseFuture =
        prev.sessionId === curSessionId ? prev.future : seed?.future ?? [];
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
      return await saveEditorProgress({
        past: history.past.slice(-MAX_HISTORY_STEPS),
        future: history.future.slice(0, MAX_HISTORY_STEPS),
      });
    } finally {
      setIsSavingProgress(false);
    }
  }, [session.hasImage, isSavingProgress, saveEditorProgress, history]);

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
    pushHistoryBeforeMutation();
    setActiveCommunityRecipe(null);
    setRemovalStrokes([]);
    setRemovalBaseLayer(null);
    setRemovalHistory([]);
    setRemovalRedoHistory([]);
    draggingVertexRef.current = null;
    setDraggingPolygonVertex(null);
    subjectPngSeqRef.current += 1;
    subjectStrokesRef.current = [];
    subjectBaseMaskRef.current = null;
    subjectHardMaskRef.current = null;
    setSubjectStrokes([]);
    setSubjectRedoStrokes([]);
    setDraftSubjectPolygonPoints([]);
    setSubjectPolygonHoverPoint(null);
    draggingSubjectVertexRef.current = null;
    setDraggingSubjectVertex(null);
    setSubjectMask(null);
    nc41WebEngine.setEditorSubjectMask(null, 0, 0, null);
    resetEditorParams();
  };

  const handleResetActiveTool = () => {
    if (!activeTool) return;
    if (activeTool === 'PRESETS') {
      if (recipeSheetOpen) {
        pushHistoryBeforeMutation();
        setEditorActiveRecipeId(null);
        setActiveCommunityRecipe(null);
        applyEditorParams(buildResetCustomRecipeParams(session.params), true);
      }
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
    if (activeTool === 'CROP') {
      if (cropSubTab === 'ASPECT') {
        commitLr({
          cropAspect: CropAspectRatio.ORIGINAL,
          cropX: 0,
          cropY: 0,
          cropW: 1,
          cropH: 1,
        });
      } else {
        const curLr = getLightroom(session.params);
        const resetRect =
          curLr.rotation !== 0 && curLr.cropAspect !== CropAspectRatio.ORIGINAL
            ? computeCropRectForAspect(
                Math.max(1, session.imageWidth),
                Math.max(1, session.imageHeight),
                curLr.cropAspect
              )
            : {};
        commitLr({
          rotation: 0,
          straighten: 0,
          flipH: false,
          flipV: false,
          ...resetRect,
        });
      }
      return;
    }
    commitLr(getAllAdjustResetPatch());
  };

  const markEditorUnsaved = useCallback(() => {
    useDarkroomStore.setState((s) => ({
      activeEditorSession: {
        ...s.activeEditorSession,
        hasUnsavedThumbChanges: true,
      },
    }));
  }, []);

  const persistSubjectMaskPngAsync = useCallback(
    (mask: Uint8Array, width: number, height: number) => {
      const seq = ++subjectPngSeqRef.current;
      void encodeMaskToPngBlob(mask, width, height).then((blob) => {
        if (seq !== subjectPngSeqRef.current) return;
        nc41WebEngine.setEditorSubjectMask(mask, width, height, blob);
        setSubjectMask((prev) =>
          prev && prev.width === width && prev.height === height
            ? { ...prev, pngBlob: blob ?? undefined }
            : prev
        );
      });
    },
    []
  );

  const rebuildSubjectMask = useCallback(
    (
      nextStrokes: SubjectMaskStroke[],
      featherVal: number,
      persistPng: boolean
    ) => {
      const current = useDarkroomStore.getState().activeEditorSession;
      if (!current.hasImage || current.imageWidth <= 0 || current.imageHeight <= 0) {
        return;
      }
      subjectStrokesRef.current = nextStrokes;
      const base = subjectBaseMaskRef.current;
      const { width, height } = base
        ? { width: base.width, height: base.height }
        : computeSubjectMaskDimensions(current.imageWidth, current.imageHeight);

      if (nextStrokes.length === 0 && !base) {
        subjectPngSeqRef.current += 1;
        subjectHardMaskRef.current = null;
        setSubjectMask(null);
        nc41WebEngine.setEditorSubjectMask(null, 0, 0, null);
        if (persistPng) markEditorUnsaved();
        return;
      }

      const hard = rasterizeHardSubjectMask(width, height, nextStrokes, base);
      subjectHardMaskRef.current = { data: hard, width, height };
      const feathered = applyFeatherToMask(hard, width, height, featherVal);

      if (!hasMaskCoverage(feathered)) {
        subjectPngSeqRef.current += 1;
        setSubjectMask(null);
        nc41WebEngine.setEditorSubjectMask(null, 0, 0, null);
        if (persistPng) markEditorUnsaved();
        return;
      }

      setSubjectMask({
        width,
        height,
        mask: feathered,
        bbox: computeMaskBbox(feathered, width, height),
      });
      nc41WebEngine.setEditorSubjectMask(feathered, width, height, null);
      if (persistPng) {
        markEditorUnsaved();
        persistSubjectMaskPngAsync(feathered, width, height);
      }
    },
    [markEditorUnsaved, persistSubjectMaskPngAsync]
  );

  const applySubjectFeather = useCallback(
    (featherVal: number, persistPng: boolean) => {
      setSubjectFeather(featherVal);
      const hard = subjectHardMaskRef.current;
      if (!hard) return;
      const feathered = applyFeatherToMask(
        hard.data,
        hard.width,
        hard.height,
        featherVal
      );
      if (!hasMaskCoverage(feathered)) {
        subjectPngSeqRef.current += 1;
        setSubjectMask(null);
        nc41WebEngine.setEditorSubjectMask(null, 0, 0, null);
        if (persistPng) markEditorUnsaved();
        return;
      }
      setSubjectMask({
        width: hard.width,
        height: hard.height,
        mask: feathered,
        bbox: computeMaskBbox(feathered, hard.width, hard.height),
      });
      nc41WebEngine.setEditorSubjectMask(feathered, hard.width, hard.height, null);
      if (persistPng) {
        markEditorUnsaved();
        persistSubjectMaskPngAsync(feathered, hard.width, hard.height);
      }
    },
    [markEditorUnsaved, persistSubjectMaskPngAsync]
  );

  const handleCloseSubjectPolygonDraft = useCallback(() => {
    setDraftSubjectPolygonPoints((prev) => {
      if (prev.length < 3) return prev;
      const nextStroke: SubjectMaskStroke = {
        kind: 'polygon',
        mode: subjectStrokeMode,
        points: prev,
        radiusNorm: 0,
      };
      const nextStrokes = [...subjectStrokesRef.current, nextStroke];
      setSubjectStrokes(nextStrokes);
      setSubjectRedoStrokes([]);
      setSubjectShowMask(true);
      rebuildSubjectMask(nextStrokes, subjectFeather, true);
      return [];
    });
    setSubjectPolygonHoverPoint(null);
  }, [subjectStrokeMode, subjectFeather, rebuildSubjectMask]);

  const handleUndoSubjectStroke = useCallback(() => {
    const current = subjectStrokesRef.current;
    if (current.length === 0) return;
    const last = current[current.length - 1];
    const nextStrokes = current.slice(0, -1);
    setSubjectStrokes(nextStrokes);
    setSubjectRedoStrokes((prev) => [last, ...prev]);
    setSubjectShowMask(true);
    rebuildSubjectMask(nextStrokes, subjectFeather, true);
  }, [subjectFeather, rebuildSubjectMask]);

  const handleRedoSubjectStroke = useCallback(() => {
    if (subjectRedoStrokes.length === 0) return;
    const next = subjectRedoStrokes[0];
    const nextStrokes = [...subjectStrokesRef.current, next];
    setSubjectStrokes(nextStrokes);
    setSubjectRedoStrokes((prev) => prev.slice(1));
    setSubjectShowMask(true);
    rebuildSubjectMask(nextStrokes, subjectFeather, true);
  }, [subjectRedoStrokes, subjectFeather, rebuildSubjectMask]);

  const handleClearSubjectMask = useCallback(() => {
    subjectPngSeqRef.current += 1;
    subjectStrokesRef.current = [];
    subjectBaseMaskRef.current = null;
    subjectHardMaskRef.current = null;
    draggingSubjectVertexRef.current = null;
    setDraggingSubjectVertex(null);
    setSubjectStrokes([]);
    setSubjectRedoStrokes([]);
    setDraftSubjectPolygonPoints([]);
    setSubjectPolygonHoverPoint(null);
    setSubjectInvertMask(false);
    setSubjectMask(null);
    setSubjectShowMask(true);
    nc41WebEngine.setEditorSubjectMask(null, 0, 0, null);
    markEditorUnsaved();
  }, [markEditorUnsaved]);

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

  const applyRetouchStack = useCallback(
    (base: RetouchLayerBuffer | null, entries: RetouchHistoryEntry[]) => {
      const composited = compositeRetouchHistory(entries, base);
      nc41WebEngine.setEditorRetouchLayer(composited, null);
      markEditorUnsaved();
    },
    [markEditorUnsaved]
  );

  const clientPointToSourceUv = useCallback(
    (
      clientX: number,
      clientY: number,
      allowOutside = false,
      brushSizeOverride?: number
    ) => {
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
      if (!allowOutside && (fx < 0 || fx > 1 || fy < 0 || fy > 1)) return null;

      const clampedFx = Math.max(0, Math.min(1, fx));
      const clampedFy = Math.max(0, Math.min(1, fy));
      const geom = computeFrameGeometry(
        current.imageWidth,
        current.imageHeight,
        current.params,
        false
      );
      const curLr = getLightroom(current.params);
      const srcPt = frameUvToSourceUv(
        clampedFx,
        clampedFy,
        geom,
        Boolean(curLr.flipH),
        Boolean(curLr.flipV)
      );
      const srcLongest = Math.max(current.imageWidth, current.imageHeight);
      const frameScale = geom.effWidth > 0 ? imgW / geom.effWidth : 1;
      const effectiveBrush = brushSizeOverride ?? removalBrushSize;
      const radiusNorm =
        effectiveBrush /
        2 /
        Math.max(1, srcLongest * Math.max(frameScale, 0.01));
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

  const findHitPolygonVertex = useCallback(
    (
      clientX: number,
      clientY: number,
      draftPoints: Array<{ x: number; y: number }>,
      strokes: Array<{ kind?: 'brush' | 'polygon'; points: Array<{ x: number; y: number }> }>
    ): ActivePolygonVertex | null => {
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
      const geom = computeFrameGeometry(
        current.imageWidth,
        current.imageHeight,
        current.params,
        false
      );
      const curLr = getLightroom(current.params);
      const flipH = Boolean(curLr.flipH);
      const flipV = Boolean(curLr.flipV);

      const hitRadius = 22;
      let bestDist = hitRadius;
      let best: ActivePolygonVertex | null = null;

      const checkPoint = (
        pt: { x: number; y: number },
        target: ActivePolygonVertex
      ) => {
        const framePt = sourceUvToFrameUv(pt.x, pt.y, geom, flipH, flipV);
        const px =
          bounds.left + (rect.x + framePt.x * rect.w) * bounds.width;
        const py =
          bounds.top + (rect.y + framePt.y * rect.h) * bounds.height;
        const dist = Math.hypot(clientX - px, clientY - py);
        if (dist <= bestDist) {
          bestDist = dist;
          best = target;
        }
      };

      // Check draft vertices first
      for (let i = 0; i < draftPoints.length; i++) {
        checkPoint(draftPoints[i], { kind: 'draft', pointIndex: i });
      }
      if (best) return best;

      // Check closed polygon strokes (top-most first)
      for (let sIdx = strokes.length - 1; sIdx >= 0; sIdx--) {
        const stroke = strokes[sIdx];
        if (stroke.kind !== 'polygon' || stroke.points.length < 3) continue;
        for (let pIdx = 0; pIdx < stroke.points.length; pIdx++) {
          checkPoint(stroke.points[pIdx], {
            kind: 'stroke',
            strokeIndex: sIdx,
            pointIndex: pIdx,
          });
        }
      }
      return best;
    },
    []
  );

  const handleClosePolygonDraft = useCallback(() => {
    setDraftPolygonPoints((prev) => {
      if (prev.length < 3) return prev;
      setRemovalStrokes((s) => [
        ...s,
        { kind: 'polygon', points: prev, radiusNorm: 0 },
      ]);
      setRemovalStatusMsg('Đã chọn vùng · Bấm Xóa vật thể');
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
    setRemovalStatusMsg('Đang xóa vật thể…');
    try {
      const captured = await nc41WebEngine.captureEditorCleanSourceBlob(
        1536,
        true
      );
      if (!captured) {
        throw new Error('Không thể chuẩn bị ảnh, vui lòng thử lại.');
      }
      const maskBlob = await renderStrokesToMaskPngBlob(
        strokesToApply,
        captured.width,
        captured.height
      );
      if (!maskBlob) {
        throw new Error('Vùng chọn chưa hợp lệ, vui lòng chọn lại.');
      }

      const { patch } = await runObjectInpaint(captured.blob, maskBlob, {
        mode: 'generative',
        dilatePx: 10,
        featherPx: 8,
      });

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
      setRemovalStatusMsg('Đã xóa xong');
    } catch {
      setRemovalStatusMsg('Không thể xóa vật thể, vui lòng thử lại.');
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
    setRemovalStatusMsg('Đã hoàn tác');
  };

  const handleRedoRemovalPatch = () => {
    if (removalRedoHistory.length === 0 || removalIsProcessing) return;
    const next = removalRedoHistory[0];
    const nextHistory = [...removalHistory, next];
    setRemovalHistory(nextHistory);
    setRemovalRedoHistory((prev) => prev.slice(1));
    applyRetouchStack(removalBaseLayer, nextHistory);
    setRemovalStatusMsg('Đã làm lại');
  };

  const handleClearAllRemovalPatches = () => {
    if (removalIsProcessing) return;
    setRemovalStrokes([]);
    setDraftPolygonPoints([]);
    setPolygonHoverPoint(null);
    setRemovalBaseLayer(null);
    setRemovalHistory([]);
    setRemovalRedoHistory([]);
    draggingVertexRef.current = null;
    setDraggingPolygonVertex(null);
    nc41WebEngine.setEditorRetouchLayer(null, null);
    markEditorUnsaved();
    setRemovalStatusMsg('Đã đặt lại ảnh gốc');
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
    const isSubjectMode = activeTool === 'SUBJECT';

    if (wheelCommitTimerRef.current !== null) {
      clearWheelCommitTimer();
      setEditorViewport(g.liveZoom, g.livePanX, g.livePanY);
    }

    const currentViewport = useDarkroomStore.getState().activeEditorSession;

    if (pointersRef.current.size === 1 && isSubjectMode) {
      clearLongPressTimer();
      if (subjectShapeTool === 'brush') {
        const hit = clientPointToSourceUv(
          e.clientX,
          e.clientY,
          false,
          subjectBrushSize
        );
        if (hit) {
          isDrawingSubjectRef.current = true;
          setSubjectImageRect(hit.rect);
          setSubjectShowMask(true);
          const nextStroke: SubjectMaskStroke = {
            kind: 'brush',
            mode: subjectStrokeMode,
            points: [hit.point],
            radiusNorm: hit.radiusNorm,
          };
          const nextStrokes = [...subjectStrokesRef.current, nextStroke];
          setSubjectStrokes(nextStrokes);
          setSubjectRedoStrokes([]);
          rebuildSubjectMask(nextStrokes, subjectFeather, false);
        }
        return;
      }
      if (subjectShapeTool === 'polygon') {
        const hitVertex = findHitPolygonVertex(
          e.clientX,
          e.clientY,
          draftSubjectPolygonPoints,
          subjectStrokesRef.current
        );
        if (hitVertex) {
          draggingSubjectVertexRef.current = {
            target: hitVertex,
            startClientX: e.clientX,
            startClientY: e.clientY,
            moved: false,
          };
          setDraggingSubjectVertex(hitVertex);
          setSubjectPolygonHoverPoint(null);
          g.lastTapAt = 0;
          return;
        }
      }
    }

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
      if (!removalIsProcessing && removalShapeTool === 'polygon') {
        const hitVertex = findHitPolygonVertex(
          e.clientX,
          e.clientY,
          draftPolygonPoints,
          removalStrokes
        );
        if (hitVertex) {
          draggingVertexRef.current = {
            target: hitVertex,
            startClientX: e.clientX,
            startClientY: e.clientY,
            moved: false,
          };
          setDraggingPolygonVertex(hitVertex);
          setPolygonHoverPoint(null);
          g.lastTapAt = 0;
          return;
        }
      }
    }

    if (pointersRef.current.size === 1) {
      const now = Date.now();
      const tapDist = Math.hypot(e.clientX - g.lastTapX, e.clientY - g.lastTapY);
      if (
        !isCropMode &&
        !isSubjectMode &&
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
        !isSubjectMode &&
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
      isDrawingSubjectRef.current = false;
      draggingVertexRef.current = null;
      setDraggingPolygonVertex(null);
      draggingSubjectVertexRef.current = null;
      setDraggingSubjectVertex(null);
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
        removalShapeTool === 'polygon' &&
        draftPolygonPoints.length > 0
      ) {
        const hit = clientPointToSourceUv(e.clientX, e.clientY);
        setPolygonHoverPoint(hit ? hit.point : null);
      } else if (
        activeTool === 'SUBJECT' &&
        subjectShapeTool === 'polygon' &&
        draftSubjectPolygonPoints.length > 0
      ) {
        const hit = clientPointToSourceUv(
          e.clientX,
          e.clientY,
          false,
          subjectBrushSize
        );
        setSubjectPolygonHoverPoint(hit ? hit.point : null);
      }
      return;
    }
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    const g = gestureRef.current;
    if (activeTool === 'CROP') return;

    if (
      activeTool === 'SUBJECT' &&
      subjectShapeTool === 'polygon' &&
      pointersRef.current.size === 1 &&
      draggingSubjectVertexRef.current
    ) {
      const drag = draggingSubjectVertexRef.current;
      if (
        !drag.moved &&
        Math.hypot(
          e.clientX - drag.startClientX,
          e.clientY - drag.startClientY
        ) >= 6
      ) {
        drag.moved = true;
      }
      if (drag.moved) {
        const hit = clientPointToSourceUv(
          e.clientX,
          e.clientY,
          true,
          subjectBrushSize
        );
        if (hit) {
          setSubjectImageRect(hit.rect);
          const { target } = drag;
          if (target.kind === 'draft') {
            setDraftSubjectPolygonPoints((prev) =>
              prev.map((pt, idx) =>
                idx === target.pointIndex ? hit.point : pt
              )
            );
          } else {
            const nextStrokes = subjectStrokesRef.current.map((stroke, sIdx) =>
              sIdx === target.strokeIndex
                ? {
                    ...stroke,
                    points: stroke.points.map((pt, pIdx) =>
                      pIdx === target.pointIndex ? hit.point : pt
                    ),
                  }
                : stroke
            );
            setSubjectStrokes(nextStrokes);
            rebuildSubjectMask(nextStrokes, subjectFeather, false);
          }
        }
      }
      return;
    }

    if (
      activeTool === 'SUBJECT' &&
      subjectShapeTool === 'brush' &&
      pointersRef.current.size === 1 &&
      isDrawingSubjectRef.current
    ) {
      const hit = clientPointToSourceUv(
        e.clientX,
        e.clientY,
        false,
        subjectBrushSize
      );
      if (hit) {
        const cur = subjectStrokesRef.current;
        if (cur.length > 0) {
          const last = cur[cur.length - 1];
          const updated: SubjectMaskStroke = {
            ...last,
            points: [...last.points, hit.point],
          };
          const nextStrokes = [...cur.slice(0, -1), updated];
          setSubjectStrokes(nextStrokes);
          rebuildSubjectMask(nextStrokes, subjectFeather, false);
        }
      }
      return;
    }

    if (
      activeTool === 'REMOVE' &&
      removalShapeTool === 'polygon' &&
      pointersRef.current.size === 1 &&
      draggingVertexRef.current &&
      !removalIsProcessing
    ) {
      const drag = draggingVertexRef.current;
      if (
        !drag.moved &&
        Math.hypot(
          e.clientX - drag.startClientX,
          e.clientY - drag.startClientY
        ) >= 6
      ) {
        drag.moved = true;
      }
      if (drag.moved) {
        const hit = clientPointToSourceUv(e.clientX, e.clientY, true);
        if (hit) {
          setSubjectImageRect(hit.rect);
          const { target } = drag;
          if (target.kind === 'draft') {
            setDraftPolygonPoints((prev) =>
              prev.map((pt, idx) =>
                idx === target.pointIndex ? hit.point : pt
              )
            );
          } else {
            setRemovalStrokes((prev) =>
              prev.map((stroke, sIdx) =>
                sIdx === target.strokeIndex
                  ? {
                      ...stroke,
                      points: stroke.points.map((pt, pIdx) =>
                        pIdx === target.pointIndex ? hit.point : pt
                      ),
                    }
                  : stroke
              )
            );
          }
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

    if (pointersRef.current.size === 0 && isDrawingSubjectRef.current) {
      isDrawingSubjectRef.current = false;
      rebuildSubjectMask(subjectStrokesRef.current, subjectFeather, true);
      return;
    }

    if (pointersRef.current.size === 0 && draggingSubjectVertexRef.current) {
      const drag = draggingSubjectVertexRef.current;
      draggingSubjectVertexRef.current = null;
      setDraggingSubjectVertex(null);
      if (drag.target.kind === 'stroke' && drag.moved) {
        rebuildSubjectMask(subjectStrokesRef.current, subjectFeather, true);
      } else if (
        e.type === 'pointerup' &&
        !drag.moved &&
        drag.target.kind === 'draft' &&
        drag.target.pointIndex === 0 &&
        draftSubjectPolygonPoints.length >= 3
      ) {
        handleCloseSubjectPolygonDraft();
      }
      return;
    }

    if (pointersRef.current.size === 0 && isDrawingRemovalRef.current) {
      isDrawingRemovalRef.current = false;
      return;
    }

    if (pointersRef.current.size === 0 && draggingVertexRef.current) {
      const drag = draggingVertexRef.current;
      draggingVertexRef.current = null;
      setDraggingPolygonVertex(null);
      if (
        e.type === 'pointerup' &&
        !drag.moved &&
        drag.target.kind === 'draft' &&
        drag.target.pointIndex === 0 &&
        draftPolygonPoints.length >= 3
      ) {
        handleClosePolygonDraft();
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
        subjectShapeTool === 'polygon'
      ) {
        const hit = clientPointToSourceUv(
          e.clientX,
          e.clientY,
          false,
          subjectBrushSize
        );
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

          if (draftSubjectPolygonPoints.length >= 3 && container) {
            const firstFrame = sourceUvToFrameUv(
              draftSubjectPolygonPoints[0].x,
              draftSubjectPolygonPoints[0].y,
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
              handleCloseSubjectPolygonDraft();
              return;
            }
          }

          setDraftSubjectPolygonPoints((prev) => [...prev, hit.point]);
        }
        return;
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

  const activeGroup = activeTool ? getGroupForTool(activeTool) : null;
  const hasRemovalEdits = Boolean(removalBaseLayer) || removalHistory.length > 0;
  const recipeHasCustomTweaks = hasCustomRecipeTweaks(params);
  const cropAspectModified =
    lr.cropAspect !== CropAspectRatio.ORIGINAL ||
    (lr.cropW ?? 1) < 0.995 ||
    (lr.cropH ?? 1) < 0.995 ||
    (lr.cropX ?? 0) > 0.005 ||
    (lr.cropY ?? 0) > 0.005;
  const cropRotateModified =
    lr.rotation !== 0 ||
    Math.abs(lr.straighten) > 0.1 ||
    Boolean(lr.flipH) ||
    Boolean(lr.flipV);
  const activeToolModifiedCount = activeGroup
    ? activeGroup === 'FILTERS' && recipeSheetOpen
      ? recipeHasCustomTweaks
        ? 1
        : 0
      : activeGroup === 'ADJUST'
        ? getAdjustModifiedCount(params)
        : activeGroup === 'CROP'
          ? cropSubTab === 'ASPECT'
            ? cropAspectModified
              ? 1
              : 0
            : cropRotateModified
              ? 1
              : 0
          : activeTool === 'REMOVE'
            ? hasRemovalEdits
              ? 1
              : 0
            : activeTool
              ? getToolModifiedCount(activeTool, params)
              : 0
    : 0;
  const isRemoveModeActive = activeTool === 'REMOVE';
  const isSubjectModeActive = activeTool === 'SUBJECT';
  const hasSubjectStrokeUndo =
    isSubjectModeActive && subjectStrokes.length > 0;
  const hasSubjectStrokeRedo =
    isSubjectModeActive && subjectRedoStrokes.length > 0;
  const canSmartUndo = isRemoveModeActive
    ? removalHistory.length > 0 && !removalIsProcessing
    : isSubjectModeActive && (hasSubjectStrokeUndo || hasSubjectStrokeRedo)
      ? hasSubjectStrokeUndo
      : history.past.length > 0;
  const canSmartRedo = isRemoveModeActive
    ? removalRedoHistory.length > 0 && !removalIsProcessing
    : isSubjectModeActive && (hasSubjectStrokeUndo || hasSubjectStrokeRedo)
      ? hasSubjectStrokeRedo
      : history.future.length > 0;
  const showHistogram =
    session.hasImage && (showHistogramManual || activeGroup === 'ADJUST');

  const handleExport = () => {
    if (!session.hasImage) return;
    void exportEditorFullRes(
      params.recipeEnabled === false
        ? 'Lightroom'
        : (activeCommunityRecipe?.name ?? activeRecipe?.name ?? null)
    );
  };

  return (
    <div className="flex h-dvh flex-col bg-black">
      <input
        ref={fileInputRef}
        type="file"
        accept={RAW_FILE_ACCEPT}
        className="hidden"
        onChange={handleFileChange}
      />

      {/* 1. Minimal Native Top Bar: Back | Smart Undo/Redo | Export | More */}
      <header className="flex min-h-[54px] shrink-0 items-center justify-between gap-2 bg-black/90 px-2 pt-[env(safe-area-inset-top)] backdrop-blur-xl">
        <div className="flex min-w-0 items-center gap-1">
          <button
            type="button"
            onClick={() => void handleBack()}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white transition-all active:scale-90 active:bg-white/10"
            aria-label="Quay lại"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>

          <p className="hidden truncate text-sm font-semibold text-white sm:block">
            {session.hasImage ? activeLookLabel : 'Phòng tối'}
          </p>
        </div>

        {/* Center Contextual Undo / Redo (automatically targets Object Removal / Subject strokes) */}
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            disabled={!canSmartUndo}
            onClick={() => {
              if (isRemoveModeActive) handleUndoRemovalPatch();
              else if (hasSubjectStrokeUndo) handleUndoSubjectStroke();
              else void handleUndo();
            }}
            className="flex h-11 w-11 items-center justify-center rounded-full text-white transition-all active:scale-90 active:bg-white/10 disabled:text-white/25"
            aria-label={
              isRemoveModeActive
                ? 'Hoàn tác nét xóa'
                : hasSubjectStrokeUndo
                  ? 'Hoàn tác vùng chọn'
                  : 'Hoàn tác'
            }
            title={
              isRemoveModeActive
                ? 'Hoàn tác nét xóa'
                : hasSubjectStrokeUndo
                  ? 'Hoàn tác vùng chọn'
                  : 'Hoàn tác'
            }
          >
            <Undo2 className="h-[18px] w-[18px]" />
          </button>

          <button
            type="button"
            disabled={!canSmartRedo}
            onClick={() => {
              if (isRemoveModeActive) handleRedoRemovalPatch();
              else if (hasSubjectStrokeRedo) handleRedoSubjectStroke();
              else void handleRedo();
            }}
            className="flex h-11 w-11 items-center justify-center rounded-full text-white transition-all active:scale-90 active:bg-white/10 disabled:text-white/25"
            aria-label={
              isRemoveModeActive
                ? 'Làm lại nét xóa'
                : hasSubjectStrokeRedo
                  ? 'Làm lại vùng chọn'
                  : 'Làm lại'
            }
            title={
              isRemoveModeActive
                ? 'Làm lại nét xóa'
                : hasSubjectStrokeRedo
                  ? 'Làm lại vùng chọn'
                  : 'Làm lại'
            }
          >
            <Redo2 className="h-[18px] w-[18px]" />
          </button>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            disabled={!session.hasImage}
            onClick={handleExport}
            className="flex h-9 items-center justify-center rounded-full bg-white px-4 text-xs font-semibold text-black transition-all active:scale-95 disabled:bg-white/15 disabled:text-white/40"
          >
            Xuất
          </button>

          <button
            type="button"
            onClick={() => setMoreMenuOpen(true)}
            className="relative flex h-11 w-11 items-center justify-center rounded-full text-white transition-all active:scale-90 active:bg-white/10"
            aria-label="Tùy chọn khác"
          >
            <MoreHorizontal className="h-[18px] w-[18px]" />
            {session.hasImage && session.hasUnsavedThumbChanges && (
              <span
                className="absolute right-2.5 top-2.5 h-1.5 w-1.5 rounded-full bg-[#E5A93C]"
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
          ((activeTool === 'REMOVE' && !removalIsProcessing) ||
            activeTool === 'SUBJECT')
            ? 'cursor-crosshair'
            : session.hasImage && activeTool !== 'CROP' && session.zoomScale > 1.02
              ? 'cursor-grab active:cursor-grabbing'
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

        {/* Interactive Manual Subject Mask Overlay (Polygon + Brush + Feathered Mask) */}
        {session.hasImage && activeTool === 'SUBJECT' && (
          <SubjectMaskOverlay
            containerWidth={containerSize.width}
            containerHeight={containerSize.height}
            imageWidth={session.imageWidth}
            imageHeight={session.imageHeight}
            imageRect={subjectImageRect}
            params={params}
            maskResult={subjectMask}
            strokes={subjectStrokes}
            draftPolygonPoints={draftSubjectPolygonPoints}
            hoverPoint={
              subjectShapeTool === 'polygon' && !draggingSubjectVertex
                ? subjectPolygonHoverPoint
                : null
            }
            activeVertex={draggingSubjectVertex}
            showMask={subjectShowMask}
            invertMask={subjectInvertMask}
            showGuides={subjectShowMask}
          />
        )}

        {/* Interactive Object Removal Overlay (Brush + Polygon Lasso) */}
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
              removalShapeTool === 'polygon' && !draggingPolygonVertex
                ? polygonHoverPoint
                : null
            }
            activeVertex={draggingPolygonVertex}
          />
        )}

        {/* Contextual Histogram (auto-shown in Adjust or manual toggle) & Zoom Badge */}
        {session.hasImage && (showHistogram || session.zoomScale > 1.02) && (
          <div className="absolute left-3 top-2.5 flex flex-col items-start gap-2">
            {showHistogram && <HistogramOverlay data={histogramData} />}
            {session.zoomScale > 1.02 && (
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={resetViewport}
                className="font-mono-tech rounded-full bg-black/65 px-2.5 py-1 text-xs text-white backdrop-blur-md"
              >
                {session.zoomScale.toFixed(1)}x
              </button>
            )}
          </div>
        )}

        {/* Before/After Indicator (Top-Center Floating Pill) */}
        {session.hasImage && isShowingOriginal && (
          <div className="pointer-events-none absolute left-1/2 top-3 -translate-x-1/2 rounded-full border border-white/15 bg-black/70 px-3 py-1 shadow-lg backdrop-blur-md">
            <span className="font-mono-tech text-xs font-medium text-white">
              ẢNH GỐC
            </span>
          </div>
        )}

        {/* Press-and-Hold Compare Original Button (hidden in Crop mode so it never blocks bottom-right handle) */}
        {session.hasImage && activeTool !== 'CROP' && (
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
            className={`absolute bottom-3 right-3 flex h-11 w-11 touch-none select-none items-center justify-center rounded-full border shadow-lg backdrop-blur-md transition-all active:scale-90 ${
              isShowingOriginal
                ? 'border-white bg-white text-black'
                : 'border-white/15 bg-black/45 text-white'
            }`}
            aria-label="Nhấn giữ để xem ảnh gốc"
            title="Nhấn giữ để xem ảnh gốc"
          >
            <SplitSquareHorizontal className="h-[18px] w-[18px]" />
          </button>
        )}
      </div>

      {/* 3. Clean 2-Level Bottom Sheet / Dock (100% consistent footer across ALL 4 groups, zero photo dimming) */}
      {activeTool && activeGroup ? (
        <section className="shrink-0 rounded-t-3xl border-t border-white/[0.1] bg-[#111111]/92 shadow-[0_-12px_40px_rgba(0,0,0,0.65)] backdrop-blur-2xl">
          <div className="max-h-[42dvh] overflow-y-auto px-4 pb-2.5 pt-2">
            {activeTool === 'PRESETS' ? (
              recipeSheetOpen ? (
                <CustomColorRecipePanel
                  filmStock={session.filmStock}
                  params={params}
                  onSelectFilmStock={(s) => void handleSelectCustomFilmStock(s)}
                  onPreviewParams={handlePreviewRecipeParams}
                  onCommitParams={handleCommitRecipeParams}
                />
              ) : (
                <ColorPresetsPanel
                  subTab={presetSubTab}
                  onSubTabChange={setPresetSubTab}
                  searchOpen={presetSearchOpen}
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
              )
            ) : activeTool === 'SUBJECT' ? (
              <SubjectMaskPanel
                hasImage={session.hasImage}
                shapeTool={subjectShapeTool}
                strokeMode={subjectStrokeMode}
                brushSize={subjectBrushSize}
                featherAmount={subjectFeather}
                draftPolygonPointsCount={draftSubjectPolygonPoints.length}
                hasMask={Boolean(subjectMask)}
                showMask={subjectShowMask}
                invertMask={subjectInvertMask}
                subjectExposure={params.subjectExposureEv ?? 0}
                backgroundExposure={params.backgroundExposureEv ?? 0}
                onShapeToolChange={(tool) => {
                  draggingSubjectVertexRef.current = null;
                  setDraggingSubjectVertex(null);
                  setSubjectShapeTool(tool);
                  setSubjectPolygonHoverPoint(null);
                }}
                onStrokeModeChange={setSubjectStrokeMode}
                onBrushSizeChange={setSubjectBrushSize}
                onFeatherPreview={(amount) => {
                  setSubjectShowMask(true);
                  applySubjectFeather(amount, false);
                }}
                onFeatherCommit={(amount) => {
                  applySubjectFeather(amount, true);
                }}
                onClosePolygon={handleCloseSubjectPolygonDraft}
                onUndoDraftPoint={() =>
                  setDraftSubjectPolygonPoints((prev) => prev.slice(0, -1))
                }
                onClearMask={handleClearSubjectMask}
                onToggleShowMask={() => setSubjectShowMask((v) => !v)}
                onToggleInvert={() => setSubjectInvertMask((v) => !v)}
                onSubjectExposurePreview={handleSubjectExposurePreview}
                onSubjectExposureCommit={handleSubjectExposureCommit}
                onBackgroundExposurePreview={handleBackgroundExposurePreview}
                onBackgroundExposureCommit={handleBackgroundExposureCommit}
              />
            ) : activeTool === 'REMOVE' ? (
              <ObjectRemovalPanel
                hasImage={session.hasImage}
                shapeTool={removalShapeTool}
                brushSize={removalBrushSize}
                pendingStrokesCount={removalStrokes.length}
                draftPolygonPointsCount={draftPolygonPoints.length}
                appliedCount={
                  removalHistory.length + (removalBaseLayer ? 1 : 0)
                }
                isProcessing={removalIsProcessing}
                statusMessage={removalStatusMsg}
                onShapeToolChange={(tool) => {
                  draggingVertexRef.current = null;
                  setDraggingPolygonVertex(null);
                  setRemovalShapeTool(tool);
                  setPolygonHoverPoint(null);
                  setRemovalStatusMsg(
                    tool === 'polygon'
                      ? 'Chạm các điểm quanh vật thể'
                      : 'Tô lên vật thể cần xóa'
                  );
                }}
                onBrushSizeChange={setRemovalBrushSize}
                onClosePolygon={handleClosePolygonDraft}
                onUndoDraftPoint={() =>
                  setDraftPolygonPoints((prev) => prev.slice(0, -1))
                }
                onApplyRemoval={() => void handleApplyRemoval()}
                onClearStrokes={() => {
                  draggingVertexRef.current = null;
                  setDraggingPolygonVertex(null);
                  setRemovalStrokes([]);
                  setDraftPolygonPoints([]);
                  setPolygonHoverPoint(null);
                  setRemovalStatusMsg(
                    removalShapeTool === 'polygon'
                      ? 'Chạm các điểm quanh vật thể'
                      : 'Tô lên vật thể cần xóa'
                  );
                }}
                onClearAllPatches={handleClearAllRemovalPatches}
              />
            ) : (
              <EditorAdjustmentPanels
                tool={activeTool}
                cropSubTab={cropSubTab}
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

          {/* Unified Balanced 3-Part Footer across ALL 4 groups */}
          <nav
            aria-label="Chức năng trong nhóm"
            className="flex min-h-[56px] items-center justify-between gap-2 border-t border-white/[0.06] bg-[#0A0A0A]/90 px-3 pb-6 pt-3"
          >
            <button
              type="button"
              onClick={() => {
                if (activeGroup === 'FILTERS' && recipeSheetOpen) {
                  setRecipeSheetOpen(false);
                  return;
                }
                setPresetSearchOpen(false);
                setRecipeSheetOpen(false);
                setActiveTool(null);
              }}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/[0.08] text-white transition-all hover:bg-white/[0.14] active:scale-90"
              aria-label={
                activeGroup === 'FILTERS' && recipeSheetOpen
                  ? 'Quay về bộ lọc'
                  : 'Quay về nhóm chức năng'
              }
              title="Quay về"
            >
              <ChevronLeft className="h-[18px] w-[18px]" />
            </button>

            {activeGroup === 'FILTERS' && !recipeSheetOpen ? (
              <div className="grid max-w-[230px] flex-1 grid-cols-2 gap-1 rounded-full bg-white/[0.07] p-0.5">
                <button
                  type="button"
                  onClick={() => setPresetSubTab('SAVED')}
                  className={`flex min-h-[36px] items-center justify-center whitespace-nowrap rounded-full px-2.5 text-xs transition-all active:scale-95 ${
                    presetSubTab === 'SAVED'
                      ? 'bg-white font-semibold text-black shadow-sm'
                      : 'text-[#B0B0B0] hover:text-white'
                  }`}
                >
                  Đã lưu{recipes.length > 0 ? ` (${recipes.length})` : ''}
                </button>
                <button
                  type="button"
                  onClick={() => setPresetSubTab('COMMUNITY')}
                  className={`flex min-h-[36px] items-center justify-center whitespace-nowrap rounded-full px-2.5 text-xs transition-all active:scale-95 ${
                    presetSubTab === 'COMMUNITY'
                      ? 'bg-white font-semibold text-black shadow-sm'
                      : 'text-[#B0B0B0] hover:text-white'
                  }`}
                >
                  Cộng đồng
                </button>
              </div>
            ) : activeGroup === 'RETOUCH' ? (
              <div className="grid max-w-[230px] flex-1 grid-cols-2 gap-1 rounded-full bg-white/[0.07] p-0.5">
                {RETOUCH_SUB_TOOLS.map((sub) => {
                  const selected = activeTool === sub.id;
                  const modCount =
                    sub.id === 'REMOVE'
                      ? hasRemovalEdits
                        ? 1
                        : 0
                      : getToolModifiedCount(sub.id, params);
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => handleSelectTool(sub.id)}
                      className={`flex min-h-[36px] items-center justify-center gap-1.5 rounded-full px-3 text-xs transition-all active:scale-95 ${
                        selected
                          ? 'bg-white font-semibold text-black shadow-sm'
                          : 'text-[#B0B0B0] hover:text-white'
                      }`}
                    >
                      <span>{sub.label === 'Xóa vật thể' ? 'Xóa' : sub.label}</span>
                      {modCount > 0 && (
                        <span
                          className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                            selected ? 'bg-black' : 'bg-[#E5A93C]'
                          }`}
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            ) : activeGroup === 'CROP' ? (
              <div className="grid max-w-[230px] flex-1 grid-cols-2 gap-1 rounded-full bg-white/[0.07] p-0.5">
                <button
                  type="button"
                  onClick={() => setCropSubTab('ASPECT')}
                  className={`flex min-h-[36px] items-center justify-center gap-1.5 rounded-full px-3 text-xs transition-all active:scale-95 ${
                    cropSubTab === 'ASPECT'
                      ? 'bg-white font-semibold text-black shadow-sm'
                      : 'text-[#B0B0B0] hover:text-white'
                  }`}
                >
                  <span>Cắt</span>
                  {cropAspectModified && (
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                        cropSubTab === 'ASPECT' ? 'bg-black' : 'bg-[#E5A93C]'
                      }`}
                      aria-hidden="true"
                    />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setCropSubTab('ROTATE')}
                  className={`flex min-h-[36px] items-center justify-center gap-1.5 rounded-full px-3 text-xs transition-all active:scale-95 ${
                    cropSubTab === 'ROTATE'
                      ? 'bg-white font-semibold text-black shadow-sm'
                      : 'text-[#B0B0B0] hover:text-white'
                  }`}
                >
                  <span>Xoay</span>
                  {cropRotateModified && (
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                        cropSubTab === 'ROTATE' ? 'bg-black' : 'bg-[#E5A93C]'
                      }`}
                      aria-hidden="true"
                    />
                  )}
                </button>
              </div>
            ) : (
              <div className="flex flex-1 items-center justify-center gap-1.5">
                <span className="text-sm font-semibold text-white">
                  {activeGroup === 'FILTERS' ? 'Công thức film' : 'Chỉnh'}
                </span>
                {activeToolModifiedCount > 0 && (
                  <span className="h-1.5 w-1.5 rounded-full bg-[#E5A93C]" />
                )}
              </div>
            )}

            {activeGroup === 'FILTERS' && !recipeSheetOpen ? (
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setPresetSearchOpen((v) => !v)}
                  className={`flex h-10 w-10 items-center justify-center rounded-full transition-all active:scale-90 ${
                    presetSearchOpen
                      ? 'bg-white text-black'
                      : 'bg-white/[0.08] text-[#D4D4D4] hover:text-white'
                  }`}
                  aria-label="Tìm màu"
                  title="Tìm màu"
                >
                  {presetSearchOpen ? (
                    <X className="h-4 w-4" />
                  ) : (
                    <Search className="h-4 w-4" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPresetSearchOpen(false);
                    setRecipeSheetOpen(true);
                  }}
                  className="flex h-10 w-10 items-center justify-center rounded-full bg-white/[0.08] text-[#E5A93C] transition-all hover:bg-white/[0.14] active:scale-90"
                  aria-label="Tùy chỉnh công thức film"
                  title="Công thức film"
                >
                  <SlidersHorizontal className="h-4 w-4" />
                </button>
              </div>
            ) : activeToolModifiedCount > 0 ? (
              <button
                type="button"
                onClick={handleResetActiveTool}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/[0.08] text-[#E5E5E5] transition-all hover:bg-white/[0.14] active:scale-90"
                title="Đặt lại mục đang chọn"
                aria-label="Đặt lại mục đang chọn"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
            ) : (
              <div className="h-11 w-11 shrink-0" aria-hidden="true" />
            )}
          </nav>
        </section>
      ) : (
        /* 4. Four-Group Mobile Bottom Dock (shown initially and after tapping Back) */
        <nav
          aria-label="Nhóm công cụ chỉnh ảnh"
          className="grid shrink-0 grid-cols-4 border-t border-white/[0.08] bg-[#0A0A0A]/95 px-2 pb-6 pt-3 backdrop-blur-xl"
        >
          {TOOL_GROUP_ITEMS.map((item) => {
            const Icon = item.icon;
            const modCount = getGroupModifiedCount(
              item.id,
              params,
              hasRemovalEdits
            );

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectGroup(item.id)}
                className="flex min-h-[60px] flex-col items-center justify-center gap-1 rounded-2xl text-[#D4D4D4] transition-all hover:text-white active:scale-95 active:bg-white/[0.08]"
              >
                <div className="relative flex h-8 w-14 items-center justify-center rounded-full">
                  <Icon className="h-5 w-5" strokeWidth={1.85} />
                  {modCount > 0 && (
                    <span
                      className="absolute right-3 top-1 h-1.5 w-1.5 rounded-full bg-[#E5A93C]"
                      aria-hidden="true"
                    />
                  )}
                </div>
                <span className="text-xs font-medium leading-none">
                  {item.label}
                </span>
              </button>
            );
          })}
        </nav>
      )}

      {/* 5. More Options Sheet (secondary actions only) */}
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
            onClick={() => {
              setShowHistogramManual((v) => !v);
              setMoreMenuOpen(false);
            }}
            className="flex items-center justify-between rounded-xl px-3 py-3 text-sm text-white active:bg-[#1E1E1E]"
          >
            <div className="flex items-center gap-3">
              <Activity className="h-4 w-4 text-[#E5E5E5]" />
              <span>Biểu đồ sáng (Histogram)</span>
            </div>
            <span className="text-xs text-[#A3A3A3]">
              {showHistogramManual ? 'Đang bật' : 'Tự động'}
            </span>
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
