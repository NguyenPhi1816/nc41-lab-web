import {
  Activity,
  ArrowLeft,
  Check,
  ChevronLeft,
  CircleDot,
  Crop,
  Eraser,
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
  Sparkles,
  SplitSquareHorizontal,
  Undo2,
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
  MASK_SUB_TABS,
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
  type MaskEditorSubTab,
} from '@/components/editor/editorToolUtils';
import { HistogramOverlay } from '@/components/editor/HistogramOverlay';
import {
  LocalMaskOverlay,
  type ActiveMaskHandle,
  type DisplayImageRect,
} from '@/components/editor/LocalMaskOverlay';
import { MaskAdjustmentDrawer } from '@/components/editor/MaskAdjustmentDrawer';
import { MaskCanvasHud } from '@/components/editor/MaskCanvasHud';
import {
  ObjectRemovalOverlay,
  type ActivePolygonVertex,
} from '@/components/editor/ObjectRemovalOverlay';
import {
  ObjectRemovalPanel,
  type RemovalShapeTool,
} from '@/components/editor/ObjectRemovalPanel';
import {
  SkinRetouchPanel,
  type SkinBrushSubMode,
} from '@/components/editor/SkinRetouchPanel';
import {
  runObjectInpaint,
  warmupGenerativeInpaint,
} from '@/engine/inpaintClient';
import { nc41WebEngine } from '@/engine/nc41WebEngine';
import type {
  RetouchHistoryEntry,
  RetouchLayerBuffer,
} from '@/engine/retouchLayer.types';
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
import {
  createDefaultLocalMaskAdjustments,
  getActiveLocalMasks,
  hasLocalMaskAdjustments,
  MAX_LOCAL_MASKS,
  type BrushMaskComponent,
  type BrushStroke,
  type ColorRangeComponent,
  type LinearGradientComponent,
  type LocalMaskAdjustments,
  type LocalMaskComponent,
  type LocalMaskLayer,
  type LocalMaskOperation,
  type LocalMaskToolType,
  type LuminanceRangeComponent,
  type MaskPoint,
  type PackedLocalMasksBuffer,
  type PolygonMaskComponent,
  type RadialGradientComponent,
} from '@/types/localMask';
import { generateUuid } from '@/utils/formatters';
import {
  computeLocalMaskResolution,
  getBrushStrokes,
  rasterizeAllLocalMasks,
  sampleColorAtSourceUv,
  stampBrushStroke,
  type MaskSampleSource,
} from '@/utils/localMaskRaster';
import { RAW_FILE_ACCEPT } from '@/utils/rawFiles';
import { compositeRetouchHistory } from '@/utils/retouchLayerCodec';
import {
  frameUvToSourceUv,
  renderStrokesToMaskPngBlob,
  sourceUvToFrameUv,
  type RemovalStroke,
} from '@/utils/retouchMaskGeometry';
import {
  applyPatchToSampleSourceInPlace,
  computeFrequencySeparationStrokePatch,
  computeSpotHealPatch,
} from '@/utils/spotHealing';

const MAX_HISTORY_STEPS = 20;

const TOOL_GROUP_ITEMS: {
  id: EditorToolGroupId;
  label: string;
  icon: typeof Layers;
}[] = [
  { id: 'FILTERS', label: 'Bộ lọc', icon: Layers },
  { id: 'ADJUST', label: 'Chỉnh', icon: SlidersHorizontal },
  { id: 'MASK', label: 'Mask', icon: CircleDot },
  { id: 'SKIN', label: 'Xóa mụn', icon: Sparkles },
  { id: 'REMOVE', label: 'Xóa', icon: Eraser },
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
  const [presetSubTab, setPresetSubTab] = useState<PresetSubTab>(() =>
    useDarkroomStore.getState().recipes.length > 0 ? 'SAVED' : 'COMMUNITY'
  );
  const [recipeSheetOpen, setRecipeSheetOpen] = useState(false);
  const [presetSearchOpen, setPresetSearchOpen] = useState(false);
  const [cropSubTab, setCropSubTab] = useState<CropSubTab>('ASPECT');
  const [showHistogramManual, setShowHistogramManual] = useState(false);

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
      } else if (group === 'MASK') {
        setActiveTool('SUBJECT');
        const curMasks =
          useDarkroomStore.getState().activeEditorSession.params.masks ?? [];
        if (curMasks.length === 0) {
          setMaskPickerOpen(true);
        }
      } else if (group === 'SKIN') {
        setActiveTool('SKIN');
      } else if (group === 'REMOVE') {
        setActiveTool('REMOVE');
      } else {
        setActiveTool('CROP');
      }
    },
    [activeTool]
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

  // Lightroom-style Multi-Layer Local Masking state
  const [activeMaskId, setActiveMaskId] = useState<string | null>(null);
  const [activeMaskComponentId, setActiveMaskComponentId] = useState<
    string | null
  >(null);
  const [maskDrawerTab, setMaskDrawerTab] = useState<
    Exclude<MaskEditorSubTab, 'MASK'> | null
  >(null);
  const [maskPickerOpen, setMaskPickerOpen] = useState(false);
  const [maskShowOverlay, setMaskShowOverlay] = useState(true);
  const [maskBrushSize, setMaskBrushSize] = useState(48);
  const [maskBrushFeather, setMaskBrushFeather] = useState(50);
  const [maskBrushFlow, setMaskBrushFlow] = useState(100);
  const [maskPolygonFeather, setMaskPolygonFeather] = useState(25);
  const [brushDraftMode, setBrushDraftMode] = useState<'new' | 'edit' | null>(
    null
  );
  const [brushStrokeOp, setBrushStrokeOp] = useState<LocalMaskOperation>('add');
  const [brushDraftHasStrokes, setBrushDraftHasStrokes] = useState(false);
  const [pendingPolygonDraft, setPendingPolygonDraft] = useState(false);
  const [draftMaskPolygonPoints, setDraftMaskPolygonPoints] = useState<
    MaskPoint[]
  >([]);
  const [maskPolygonHoverPoint, setMaskPolygonHoverPoint] =
    useState<MaskPoint | null>(null);
  const [activeMaskHandle, setActiveMaskHandle] =
    useState<ActiveMaskHandle | null>(null);
  const [packedLocalMasks, setPackedLocalMasks] =
    useState<PackedLocalMasksBuffer | null>(null);
  const [liveMasksPreview, setLiveMasksPreview] = useState<
    LocalMaskLayer[] | null
  >(null);
  const [subjectImageRect, setSubjectImageRect] =
    useState<DisplayImageRect | null>(null);
  const draftMasksRef = useRef<LocalMaskLayer[] | null>(null);
  const maskPreviewRafRef = useRef<number | null>(null);
  const pendingMaskPreviewRef = useRef<{
    masks: LocalMaskLayer[];
    skipRasterize: boolean;
    skipReactState: boolean;
  } | null>(null);
  const maskSampleSourceRef = useRef<MaskSampleSource | null>(null);
  const brushDraftCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const brushDraftStrokesRef = useRef<BrushStroke[]>([]);
  const isDrawingBrushDraftRef = useRef(false);
  const pendingClosePolygonTimerRef = useRef<number | null>(null);
  const lastVertexTapRef = useRef<{ time: number; key: string } | null>(null);
  const draggingMaskHandleRef = useRef<{
    handle: ActiveMaskHandle;
    maskId: string;
    startClientX: number;
    startClientY: number;
    startSrcPt: MaskPoint;
    initialComp: LocalMaskComponent;
    moved: boolean;
  } | null>(null);

  // Layer 2 Object Removal (Retouch) & Skin Retouch state — stored in uncropped srcUv space
  const [removalShapeTool, setRemovalShapeTool] =
    useState<RemovalShapeTool>('polygon');
  const [skinSubMode, setSkinSubMode] = useState<SkinBrushSubMode>('smooth');
  const [skinStatusMsg, setSkinStatusMsg] = useState(
    'Quét cọ lên vùng da để làm đều màu & giữ lỗ chân lông'
  );
  const [removalBrushSize, setRemovalBrushSize] = useState(40);
  const [spotBrushSize, setSpotBrushSize] = useState(24);
  const [spotFeather, setSpotFeather] = useState(0.6);
  const [smoothBrushSize, setSmoothBrushSize] = useState(32);
  const [smoothStrength, setSmoothStrength] = useState(0.6);
  const [smoothTexturePreserve, setSmoothTexturePreserve] = useState(0.85);
  const [smoothPreviewStroke, setSmoothPreviewStroke] = useState<{
    points: Array<{ x: number; y: number }>;
    radiusNorm: number;
    fading?: boolean;
  } | null>(null);
  const smoothStrokeRef = useRef<{
    points: Array<{ x: number; y: number }>;
    radiusNorm: number;
  } | null>(null);
  const activeSpotTouchRef = useRef<{
    point: { x: number; y: number };
    radiusNorm: number;
    clientX: number;
    clientY: number;
  } | null>(null);
  const skinFeedbackTimerRef = useRef<number | null>(null);
  const [spotHoverCursor, setSpotHoverCursor] = useState<{
    point: { x: number; y: number };
    radiusNorm: number;
    filled?: boolean;
  } | null>(null);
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
  const spotSourceCacheRef = useRef<MaskSampleSource | null>(null);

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

  // Warm up dedicated Modal FLUX.1 Fill GPU container only when opening Object Removal tab
  useEffect(() => {
    if (!session.hasImage || activeTool !== 'REMOVE') {
      return;
    }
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
    if (skinFeedbackTimerRef.current !== null) {
      window.clearTimeout(skinFeedbackTimerRef.current);
      skinFeedbackTimerRef.current = null;
    }
    activeSpotTouchRef.current = null;
    setSpotHoverCursor(null);
    smoothStrokeRef.current = null;
    setSmoothPreviewStroke(null);
    spotSourceCacheRef.current = null;
    setRemovalHistory([]);
    setRemovalRedoHistory([]);
    draggingVertexRef.current = null;
    setDraggingPolygonVertex(null);
    setRemovalIsProcessing(false);
    setRemovalStatusMsg('Chạm các điểm quanh vật thể');
    setSkinStatusMsg('Quét cọ lên vùng da để làm đều màu & giữ lỗ chân lông');
    if (!session.hasImage) {
      setRemovalBaseLayer(null);
      nc41WebEngine.setEditorRetouchLayer(null, null);
    } else {
      setRemovalBaseLayer(nc41WebEngine.getEditorRetouchLayer());
    }
    return () => {
      if (skinFeedbackTimerRef.current !== null) {
        window.clearTimeout(skinFeedbackTimerRef.current);
        skinFeedbackTimerRef.current = null;
      }
    };
  }, [session.recentId, session.hasImage]);

  // Reset transient masking interaction state when active photo changes
  useEffect(() => {
    if (maskPreviewRafRef.current !== null) {
      window.cancelAnimationFrame(maskPreviewRafRef.current);
      maskPreviewRafRef.current = null;
    }
    if (pendingClosePolygonTimerRef.current !== null) {
      window.clearTimeout(pendingClosePolygonTimerRef.current);
      pendingClosePolygonTimerRef.current = null;
    }
    pendingMaskPreviewRef.current = null;
    maskSampleSourceRef.current = null;
    draftMasksRef.current = null;
    brushDraftStrokesRef.current = [];
    isDrawingBrushDraftRef.current = false;
    draggingMaskHandleRef.current = null;
    setBrushDraftMode(null);
    setBrushDraftHasStrokes(false);
    setPendingPolygonDraft(false);
    setLiveMasksPreview(null);
    setActiveMaskHandle(null);
    setDraftMaskPolygonPoints([]);
    setMaskPolygonHoverPoint(null);
    setMaskPickerOpen(false);
    setMaskShowOverlay(true);

    if (!session.hasImage) {
      setActiveMaskId(null);
      setActiveMaskComponentId(null);
      setPackedLocalMasks(null);
      setSubjectImageRect(null);
      nc41WebEngine.setEditorLocalMasks(null);
      return;
    }

    const latestMasks =
      useDarkroomStore.getState().activeEditorSession.params.masks ?? [];
    if (latestMasks.length > 0) {
      const last = latestMasks[latestMasks.length - 1];
      setActiveMaskId(last.id);
      setActiveMaskComponentId(
        last.components[last.components.length - 1]?.id ?? null
      );
      setMaskDrawerTab(null);
      setMaskShowOverlay(false);
    } else {
      setActiveMaskId(null);
      setActiveMaskComponentId(null);
      setMaskDrawerTab(null);
    }
  }, [session.recentId, session.hasImage]);

  // Rasterize and upload Lightroom local masks whenever params.masks changes
  const ensureMaskSampleSource = useCallback((): MaskSampleSource | null => {
    if (maskSampleSourceRef.current) return maskSampleSourceRef.current;
    const sampled = nc41WebEngine.captureEditorCleanSourcePixels(512, true);
    if (sampled) {
      maskSampleSourceRef.current = sampled;
    }
    return sampled;
  }, []);

  useEffect(() => {
    if (!session.hasImage || session.imageWidth <= 0 || session.imageHeight <= 0) {
      setPackedLocalMasks(null);
      nc41WebEngine.setEditorLocalMasks(null);
      return;
    }
    const masks = session.params.masks ?? [];
    const active = getActiveLocalMasks(masks);
    if (active.length === 0) {
      setPackedLocalMasks(null);
      nc41WebEngine.setEditorLocalMasks(null);
      return;
    }
    const needsSample = active.some((m) =>
      m.components.some((c) => c.type === 'luminance' || c.type === 'color')
    );
    const sample = needsSample ? ensureMaskSampleSource() : null;
    const res = computeLocalMaskResolution(
      session.imageWidth,
      session.imageHeight,
      512
    );
    const packed = rasterizeAllLocalMasks(active, res.width, res.height, sample);
    setPackedLocalMasks(packed);
    nc41WebEngine.setEditorLocalMasks(packed);
  }, [
    session.hasImage,
    session.imageWidth,
    session.imageHeight,
    session.params.masks,
    ensureMaskSampleSource,
  ]);

  // Sync displayed image rect when entering Subject/Skin/Remove tool or resizing/geometry changes
  const activeLrForRect = getLightroom(session.params);
  useEffect(() => {
    if (
      (activeTool !== 'SUBJECT' &&
        activeTool !== 'SKIN' &&
        activeTool !== 'REMOVE') ||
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
        masks: current.params.masks
          ? structuredClone(current.params.masks)
          : undefined,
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
    spotSourceCacheRef.current = null;
    if (skinFeedbackTimerRef.current !== null) {
      window.clearTimeout(skinFeedbackTimerRef.current);
      skinFeedbackTimerRef.current = null;
    }
    activeSpotTouchRef.current = null;
    setSpotHoverCursor(null);
    smoothStrokeRef.current = null;
    setSmoothPreviewStroke(null);
    draggingVertexRef.current = null;
    setDraggingPolygonVertex(null);
    if (maskPreviewRafRef.current !== null) {
      window.cancelAnimationFrame(maskPreviewRafRef.current);
      maskPreviewRafRef.current = null;
    }
    if (pendingClosePolygonTimerRef.current !== null) {
      window.clearTimeout(pendingClosePolygonTimerRef.current);
      pendingClosePolygonTimerRef.current = null;
    }
    pendingMaskPreviewRef.current = null;
    brushDraftStrokesRef.current = [];
    isDrawingBrushDraftRef.current = false;
    draggingMaskHandleRef.current = null;
    draftMasksRef.current = null;
    setBrushDraftMode(null);
    setBrushDraftHasStrokes(false);
    setPendingPolygonDraft(false);
    setLiveMasksPreview(null);
    setActiveMaskHandle(null);
    setActiveMaskId(null);
    setActiveMaskComponentId(null);
    setDraftMaskPolygonPoints([]);
    setMaskPolygonHoverPoint(null);
    setMaskPickerOpen(false);
    setPackedLocalMasks(null);
    nc41WebEngine.setEditorLocalMasks(null);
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
    if (activeTool === 'REMOVE' || activeTool === 'SKIN') {
      handleClearAllRemovalPatches();
      return;
    }
    if (activeTool === 'SUBJECT') {
      pushHistoryBeforeMutation();
      const curMasks = session.params.masks ?? [];
      const target =
        curMasks.find((m) => m.id === activeMaskId) ??
        curMasks[curMasks.length - 1];
      if (target && hasLocalMaskAdjustments(target.adjustments)) {
        const nextMasks = curMasks.map((m) =>
          m.id === target.id
            ? { ...m, adjustments: createDefaultLocalMaskAdjustments() }
            : m
        );
        applyEditorParams({ ...session.params, masks: nextMasks }, true);
      } else {
        setActiveMaskId(null);
        setActiveMaskComponentId(null);
        setDraftMaskPolygonPoints([]);
        setPendingPolygonDraft(false);
        setBrushDraftMode(null);
        setBrushDraftHasStrokes(false);
        brushDraftStrokesRef.current = [];
        setMaskPickerOpen(false);
        applyEditorParams(
          {
            ...session.params,
            masks: [],
            subjectExposureEv: 0,
            backgroundExposureEv: 0,
          },
          true
        );
      }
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

  const currentMasks = useMemo(
    () => liveMasksPreview ?? session.params.masks ?? [],
    [liveMasksPreview, session.params.masks]
  );

  const activeMaskLayer = useMemo(
    () =>
      currentMasks.find((m) => m.id === activeMaskId) ??
      currentMasks[currentMasks.length - 1] ??
      null,
    [currentMasks, activeMaskId]
  );

  const activeMaskComponent = useMemo(() => {
    if (!activeMaskLayer) return null;
    return (
      activeMaskLayer.components.find((c) => c.id === activeMaskComponentId) ??
      activeMaskLayer.components[activeMaskLayer.components.length - 1] ??
      null
    );
  }, [activeMaskLayer, activeMaskComponentId]);

  const activeMaskOverlayAlpha = useMemo(() => {
    if (!activeMaskLayer || !packedLocalMasks) return null;
    const idx = packedLocalMasks.maskIds.indexOf(activeMaskLayer.id);
    if (idx < 0) return null;
    return packedLocalMasks.perMaskAlpha[idx] ?? null;
  }, [activeMaskLayer, packedLocalMasks]);

  const rasterizeAndUploadMasks = useCallback(
    (masks: LocalMaskLayer[], maxEdge = 512) => {
      const current = useDarkroomStore.getState().activeEditorSession;
      if (
        !current.hasImage ||
        current.imageWidth <= 0 ||
        current.imageHeight <= 0
      ) {
        setPackedLocalMasks(null);
        nc41WebEngine.setEditorLocalMasks(null);
        return;
      }
      const active = getActiveLocalMasks(masks);
      if (active.length === 0) {
        setPackedLocalMasks(null);
        nc41WebEngine.setEditorLocalMasks(null);
        return;
      }
      const needsSample = active.some((m) =>
        m.components.some((c) => c.type === 'luminance' || c.type === 'color')
      );
      const sample = needsSample ? ensureMaskSampleSource() : null;
      const res = computeLocalMaskResolution(
        current.imageWidth,
        current.imageHeight,
        maxEdge
      );
      const packed = rasterizeAllLocalMasks(
        active,
        res.width,
        res.height,
        sample
      );
      setPackedLocalMasks(packed);
      nc41WebEngine.setEditorLocalMasks(packed);
    },
    [ensureMaskSampleSource]
  );

  const updateMasksParams = useCallback(
    (
      nextMasks: LocalMaskLayer[],
      commit: boolean,
      recordHistory = false,
      skipRasterize = false,
      skipReactState = false
    ) => {
      if (recordHistory) {
        pushHistoryBeforeMutation();
      }
      const latest = useDarkroomStore.getState().activeEditorSession.params;
      if (commit) {
        if (maskPreviewRafRef.current !== null) {
          window.cancelAnimationFrame(maskPreviewRafRef.current);
          maskPreviewRafRef.current = null;
        }
        pendingMaskPreviewRef.current = null;
        draftMasksRef.current = null;
        setLiveMasksPreview(null);
        applyEditorParams({ ...latest, masks: nextMasks }, true);
        return;
      }

      draftMasksRef.current = nextMasks;
      pendingMaskPreviewRef.current = {
        masks: nextMasks,
        skipRasterize,
        skipReactState,
      };
      if (maskPreviewRafRef.current === null) {
        maskPreviewRafRef.current = window.requestAnimationFrame(() => {
          maskPreviewRafRef.current = null;
          const pending = pendingMaskPreviewRef.current;
          pendingMaskPreviewRef.current = null;
          if (!pending) return;
          if (!pending.skipReactState) {
            setLiveMasksPreview(pending.masks);
          }
          if (!pending.skipRasterize) {
            rasterizeAndUploadMasks(pending.masks, 384);
          }
          const curParams =
            useDarkroomStore.getState().activeEditorSession.params;
          previewEditorParams({ ...curParams, masks: pending.masks });
        });
      }
    },
    [
      pushHistoryBeforeMutation,
      applyEditorParams,
      previewEditorParams,
      rasterizeAndUploadMasks,
    ]
  );

  const repaintBrushDraftCanvas = useCallback(() => {
    const canvas = brushDraftCanvasRef.current;
    const current = useDarkroomStore.getState().activeEditorSession;
    if (
      !canvas ||
      !current.hasImage ||
      current.imageWidth <= 0 ||
      current.imageHeight <= 0
    ) {
      return;
    }
    const rect = subjectImageRect ?? nc41WebEngine.getEditorDisplayImageRect();
    if (!rect || rect.w <= 0 || rect.h <= 0) return;

    const width = Math.max(1, Math.round(rect.w * containerSize.width));
    const height = Math.max(1, Math.round(rect.h * containerSize.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pxW = Math.max(1, Math.round(width * dpr));
    const pxH = Math.max(1, Math.round(height * dpr));
    if (canvas.width !== pxW || canvas.height !== pxH) {
      canvas.width = pxW;
      canvas.height = pxH;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, pxW, pxH);

    const strokes = brushDraftStrokesRef.current;
    if (strokes.length === 0) return;

    const geom = computeFrameGeometry(
      current.imageWidth,
      current.imageHeight,
      current.params,
      false
    );
    const curLr = getLightroom(current.params);
    const flipH = Boolean(curLr.flipH);
    const flipV = Boolean(curLr.flipV);
    const o = sourceUvToFrameUv(0, 0, geom, flipH, flipV);
    const px = sourceUvToFrameUv(1, 0, geom, flipH, flipV);
    const py = sourceUvToFrameUv(0, 1, geom, flipH, flipV);

    const res = computeLocalMaskResolution(
      current.imageWidth,
      current.imageHeight,
      512
    );
    const mw = Math.max(1, res.width);
    const mh = Math.max(1, res.height);

    const a = (((px.x - o.x) * width) / mw) * dpr;
    const b = (((px.y - o.y) * height) / mw) * dpr;
    const c = (((py.x - o.x) * width) / mh) * dpr;
    const d = (((py.y - o.y) * height) / mh) * dpr;
    const e = o.x * width * dpr;
    const f = o.y * height * dpr;

    ctx.setTransform(a, b, c, d, e, f);
    for (const stroke of strokes) {
      if (stroke.points.length === 0) continue;
      ctx.globalCompositeOperation =
        stroke.op === 'subtract' ? 'destination-out' : 'source-over';
      ctx.globalAlpha = Math.max(0.05, Math.min(1, stroke.flow / 100));
      stampBrushStroke(ctx, stroke, mw, mh, '239,68,68');
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }, [containerSize.width, containerSize.height, subjectImageRect]);

  // Keep live 2D brush draft aligned when zooming/panning/resizing
  useEffect(() => {
    if (brushDraftMode !== null) {
      repaintBrushDraftCanvas();
    }
  }, [brushDraftMode, repaintBrushDraftCanvas, session.params]);

  const handlePickMaskTool = useCallback(
    (tool: LocalMaskToolType) => {
      if (!session.hasImage) return;
      const latestMasks =
        useDarkroomStore.getState().activeEditorSession.params.masks ?? [];
      if (latestMasks.length >= MAX_LOCAL_MASKS) return;

      setMaskPickerOpen(false);
      setMaskShowOverlay(true);
      setMaskDrawerTab(null);
      setDraftMaskPolygonPoints([]);
      setMaskPolygonHoverPoint(null);
      setPendingPolygonDraft(false);
      brushDraftStrokesRef.current = [];
      setBrushDraftHasStrokes(false);

      // Brush & Polygon wait in lightweight 2D draft mode until finished (zero mid-draw lag!)
      if (tool === 'brush') {
        setBrushStrokeOp('add');
        setBrushDraftMode('new');
        setSubjectImageRect(nc41WebEngine.getEditorDisplayImageRect());
        return;
      }
      if (tool === 'polygon') {
        setBrushDraftMode(null);
        setPendingPolygonDraft(true);
        setSubjectImageRect(nc41WebEngine.getEditorDisplayImageRect());
        return;
      }

      setBrushDraftMode(null);
      const cid = generateUuid();
      let newComp: LocalMaskComponent;
      if (tool === 'linear') {
        const comp: LinearGradientComponent = {
          id: cid,
          type: 'linear',
          op: 'add',
          x1: 0.5,
          y1: 0.18,
          x2: 0.5,
          y2: 0.58,
        };
        newComp = comp;
      } else if (tool === 'radial') {
        const comp: RadialGradientComponent = {
          id: cid,
          type: 'radial',
          op: 'add',
          cx: 0.5,
          cy: 0.5,
          rx: 0.28,
          ry: 0.28,
          rotation: 0,
          feather: 50,
        };
        newComp = comp;
      } else if (tool === 'luminance') {
        const comp: LuminanceRangeComponent = {
          id: cid,
          type: 'luminance',
          op: 'add',
          minLuma: 0.55,
          maxLuma: 1.0,
          feather: 30,
        };
        newComp = comp;
      } else {
        const sample = ensureMaskSampleSource();
        const picked = sampleColorAtSourceUv(sample, 0.5, 0.5);
        const comp: ColorRangeComponent = {
          id: cid,
          type: 'color',
          op: 'add',
          sampleX: 0.5,
          sampleY: 0.5,
          targetR: picked.r,
          targetG: picked.g,
          targetB: picked.b,
          tolerance: 35,
          feather: 35,
        };
        newComp = comp;
      }

      const newLayer: LocalMaskLayer = {
        id: generateUuid(),
        name: `Mask ${latestMasks.length + 1}`,
        enabled: true,
        inverted: false,
        components: [newComp],
        adjustments: createDefaultLocalMaskAdjustments(),
      };
      const nextMasks = [...latestMasks, newLayer];
      setActiveMaskId(newLayer.id);
      setActiveMaskComponentId(newComp.id);
      updateMasksParams(nextMasks, true, true);
    },
    [session.hasImage, ensureMaskSampleSource, updateMasksParams]
  );

  const handleCommitBrushDraft = useCallback(() => {
    const strokes = brushDraftStrokesRef.current;
    if (strokes.length === 0) return;

    const latestMasks =
      useDarkroomStore.getState().activeEditorSession.params.masks ?? [];

    if (brushDraftMode === 'new') {
      if (latestMasks.length >= MAX_LOCAL_MASKS) return;
      const cid = generateUuid();
      const comp: BrushMaskComponent = {
        id: cid,
        type: 'brush',
        op: 'add',
        strokes: strokes.map((s) => ({ ...s, points: [...s.points] })),
        points: [],
        radiusNorm: 0.05,
        feather: maskBrushFeather,
        flow: maskBrushFlow,
      };
      const newLayer: LocalMaskLayer = {
        id: generateUuid(),
        name: `Mask ${latestMasks.length + 1}`,
        enabled: true,
        inverted: false,
        components: [comp],
        adjustments: createDefaultLocalMaskAdjustments(),
      };
      const nextMasks = [...latestMasks, newLayer];
      brushDraftStrokesRef.current = [];
      setBrushDraftHasStrokes(false);
      setBrushDraftMode(null);
      setActiveMaskId(newLayer.id);
      setActiveMaskComponentId(cid);
      setMaskShowOverlay(true);
      updateMasksParams(nextMasks, true, true);
      return;
    }

    if (brushDraftMode === 'edit' && activeMaskLayer && activeMaskComponent) {
      const nextMasks = latestMasks.map((m) => {
        if (m.id !== activeMaskLayer.id) return m;
        return {
          ...m,
          components: m.components.map((c) =>
            c.id === activeMaskComponent.id && c.type === 'brush'
              ? {
                  ...c,
                  strokes: strokes.map((s) => ({
                    ...s,
                    points: [...s.points],
                  })),
                  points: [],
                }
              : c
          ),
        };
      });
      brushDraftStrokesRef.current = [];
      setBrushDraftHasStrokes(false);
      setBrushDraftMode(null);
      setMaskShowOverlay(true);
      updateMasksParams(nextMasks, true, true);
    }
  }, [
    brushDraftMode,
    activeMaskLayer,
    activeMaskComponent,
    maskBrushFeather,
    maskBrushFlow,
    updateMasksParams,
  ]);

  const handleCancelBrushDraft = useCallback(() => {
    brushDraftStrokesRef.current = [];
    setBrushDraftHasStrokes(false);
    setBrushDraftMode(null);
    repaintBrushDraftCanvas();
  }, [repaintBrushDraftCanvas]);

  const handleCloseMaskPolygonDraft = useCallback(() => {
    if (draftMaskPolygonPoints.length < 3) return;
    const pts = draftMaskPolygonPoints;
    setDraftMaskPolygonPoints([]);
    setMaskPolygonHoverPoint(null);
    setPendingPolygonDraft(false);

    const latestMasks =
      useDarkroomStore.getState().activeEditorSession.params.masks ?? [];
    if (latestMasks.length >= MAX_LOCAL_MASKS) return;

    const cid = generateUuid();
    const created: PolygonMaskComponent = {
      id: cid,
      type: 'polygon',
      op: 'add',
      points: pts,
      feather: maskPolygonFeather,
    };
    const newLayer: LocalMaskLayer = {
      id: generateUuid(),
      name: `Mask ${latestMasks.length + 1}`,
      enabled: true,
      inverted: false,
      components: [created],
      adjustments: createDefaultLocalMaskAdjustments(),
    };
    setActiveMaskId(newLayer.id);
    setActiveMaskComponentId(cid);
    setMaskShowOverlay(true);
    updateMasksParams([...latestMasks, newLayer], true, true);
  }, [draftMaskPolygonPoints, maskPolygonFeather, updateMasksParams]);

  const handlePreviewMaskAdjustment = useCallback(
    (patch: Partial<LocalMaskAdjustments>) => {
      if (!activeMaskLayer) return;
      setMaskShowOverlay(false);
      const latestMasks =
        draftMasksRef.current ??
        useDarkroomStore.getState().activeEditorSession.params.masks ??
        [];
      const nextMasks = latestMasks.map((m) =>
        m.id === activeMaskLayer.id
          ? { ...m, adjustments: { ...m.adjustments, ...patch } }
          : m
      );
      updateMasksParams(nextMasks, false, false, true);
    },
    [activeMaskLayer, updateMasksParams]
  );

  const handleCommitMaskAdjustment = useCallback(
    (patch: Partial<LocalMaskAdjustments>) => {
      if (!activeMaskLayer) return;
      setMaskShowOverlay(false);
      const latestMasks =
        draftMasksRef.current ??
        useDarkroomStore.getState().activeEditorSession.params.masks ??
        [];
      const nextMasks = latestMasks.map((m) =>
        m.id === activeMaskLayer.id
          ? { ...m, adjustments: { ...m.adjustments, ...patch } }
          : m
      );
      updateMasksParams(nextMasks, true, true);
    },
    [activeMaskLayer, updateMasksParams]
  );

  const handlePreviewMaskComponentPatch = useCallback(
    (componentId: string, patch: Partial<LocalMaskComponent>) => {
      if (!activeMaskLayer) return;
      setMaskShowOverlay(true);
      const latestMasks =
        draftMasksRef.current ??
        useDarkroomStore.getState().activeEditorSession.params.masks ??
        [];
      const nextMasks = latestMasks.map((m) =>
        m.id === activeMaskLayer.id
          ? {
              ...m,
              components: m.components.map((c) =>
                c.id === componentId
                  ? ({ ...c, ...patch } as LocalMaskComponent)
                  : c
              ),
            }
          : m
      );
      updateMasksParams(nextMasks, false, false);
    },
    [activeMaskLayer, updateMasksParams]
  );

  const handleCommitMaskComponentPatch = useCallback(
    (componentId: string, patch: Partial<LocalMaskComponent>) => {
      if (!activeMaskLayer) return;
      const latestMasks =
        draftMasksRef.current ??
        useDarkroomStore.getState().activeEditorSession.params.masks ??
        [];
      const nextMasks = latestMasks.map((m) =>
        m.id === activeMaskLayer.id
          ? {
              ...m,
              components: m.components.map((c) =>
                c.id === componentId
                  ? ({ ...c, ...patch } as LocalMaskComponent)
                  : c
              ),
            }
          : m
      );
      updateMasksParams(nextMasks, true, true);
    },
    [activeMaskLayer, updateMasksParams]
  );

  const handleToggleInvertActiveMask = useCallback(() => {
    if (!activeMaskLayer) return;
    const latestMasks =
      useDarkroomStore.getState().activeEditorSession.params.masks ?? [];
    const nextMasks = latestMasks.map((m) =>
      m.id === activeMaskLayer.id ? { ...m, inverted: !m.inverted } : m
    );
    updateMasksParams(nextMasks, true, true);
  }, [activeMaskLayer, updateMasksParams]);

  const handleToggleEnableActiveMask = useCallback(() => {
    if (!activeMaskLayer) return;
    const latestMasks =
      useDarkroomStore.getState().activeEditorSession.params.masks ?? [];
    const nextMasks = latestMasks.map((m) =>
      m.id === activeMaskLayer.id ? { ...m, enabled: !m.enabled } : m
    );
    updateMasksParams(nextMasks, true, true);
  }, [activeMaskLayer, updateMasksParams]);

  const handleDuplicateActiveMask = useCallback(() => {
    if (!activeMaskLayer) return;
    const latestMasks =
      useDarkroomStore.getState().activeEditorSession.params.masks ?? [];
    if (latestMasks.length >= MAX_LOCAL_MASKS) return;
    const cloned = structuredClone(activeMaskLayer);
    cloned.id = generateUuid();
    cloned.name = `Mask ${latestMasks.length + 1}`;
    cloned.components = cloned.components.map((c) => ({
      ...c,
      id: generateUuid(),
    }));
    const nextMasks = [...latestMasks, cloned];
    setActiveMaskId(cloned.id);
    setActiveMaskComponentId(
      cloned.components[cloned.components.length - 1]?.id ?? null
    );
    updateMasksParams(nextMasks, true, true);
  }, [activeMaskLayer, updateMasksParams]);

  const handleDeleteActiveMask = useCallback(() => {
    if (!activeMaskLayer) return;
    const latestMasks =
      useDarkroomStore.getState().activeEditorSession.params.masks ?? [];
    const nextMasks = latestMasks.filter((m) => m.id !== activeMaskLayer.id);
    const fallback = nextMasks[nextMasks.length - 1] ?? null;
    brushDraftStrokesRef.current = [];
    setBrushDraftMode(null);
    setBrushDraftHasStrokes(false);
    setPendingPolygonDraft(false);
    setActiveMaskId(fallback?.id ?? null);
    setActiveMaskComponentId(
      fallback?.components[fallback.components.length - 1]?.id ?? null
    );
    setDraftMaskPolygonPoints([]);
    setMaskPolygonHoverPoint(null);
    if (nextMasks.length === 0) {
      setMaskPickerOpen(true);
    }
    updateMasksParams(nextMasks, true, true);
  }, [activeMaskLayer, updateMasksParams]);

  const deleteMaskPolygonVertex = useCallback(
    (handle: ActiveMaskHandle) => {
      if (handle.kind === 'polygon-draft') {
        setDraftMaskPolygonPoints((prev) =>
          prev.filter((_, idx) => idx !== handle.pointIndex)
        );
        return;
      }
      if (handle.kind === 'polygon-vertex' && activeMaskLayer) {
        const latestMasks =
          useDarkroomStore.getState().activeEditorSession.params.masks ?? [];
        const targetComp = activeMaskLayer.components.find(
          (c) => c.id === handle.componentId && c.type === 'polygon'
        );
        if (!targetComp || targetComp.type !== 'polygon') return;
        const remaining = targetComp.points.filter(
          (_, idx) => idx !== handle.pointIndex
        );
        if (remaining.length < 3) {
          // Drop back into lightweight draft mode with the remaining points
          const nextMasks = latestMasks.filter(
            (m) => m.id !== activeMaskLayer.id
          );
          setActiveMaskId(null);
          setActiveMaskComponentId(null);
          setPendingPolygonDraft(true);
          setDraftMaskPolygonPoints(remaining);
          updateMasksParams(nextMasks, true, true);
          return;
        }
        handleCommitMaskComponentPatch(handle.componentId, {
          points: remaining,
        });
      }
    },
    [activeMaskLayer, handleCommitMaskComponentPatch, updateMasksParams]
  );

  const deleteRemovalPolygonVertex = useCallback(
    (target: ActivePolygonVertex) => {
      if (target.kind === 'draft') {
        setDraftPolygonPoints((prev) =>
          prev.filter((_, idx) => idx !== target.pointIndex)
        );
        return;
      }
      setRemovalStrokes((prev) => {
        const stroke = prev[target.strokeIndex];
        if (!stroke || stroke.kind !== 'polygon') return prev;
        const remaining = stroke.points.filter(
          (_, idx) => idx !== target.pointIndex
        );
        if (remaining.length < 3) {
          if (remaining.length > 0) {
            setDraftPolygonPoints(remaining);
          }
          return prev.filter((_, sIdx) => sIdx !== target.strokeIndex);
        }
        return prev.map((s, sIdx) =>
          sIdx === target.strokeIndex ? { ...s, points: remaining } : s
        );
      });
    },
    []
  );

  const findHitMaskHandle = useCallback(
    (clientX: number, clientY: number): ActiveMaskHandle | null => {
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

      const toClient = (pt: MaskPoint) => {
        const framePt = sourceUvToFrameUv(pt.x, pt.y, geom, flipH, flipV);
        return {
          x: bounds.left + (rect.x + framePt.x * rect.w) * bounds.width,
          y: bounds.top + (rect.y + framePt.y * rect.h) * bounds.height,
        };
      };

      const hitRadius = 32;
      let bestDist = hitRadius;
      let best: ActiveMaskHandle | null = null;

      const check = (pt: { x: number; y: number }, handle: ActiveMaskHandle) => {
        const d = Math.hypot(clientX - pt.x, clientY - pt.y);
        if (d <= bestDist) {
          bestDist = d;
          best = handle;
        }
      };

      // Draft polygon vertices first
      for (let i = 0; i < draftMaskPolygonPoints.length; i++) {
        check(toClient(draftMaskPolygonPoints[i]), {
          kind: 'polygon-draft',
          pointIndex: i,
        });
      }
      if (best) return best;

      if (!activeMaskComponent) return null;

      if (activeMaskComponent.type === 'linear') {
        const p1 = toClient({
          x: activeMaskComponent.x1,
          y: activeMaskComponent.y1,
        });
        const p2 = toClient({
          x: activeMaskComponent.x2,
          y: activeMaskComponent.y2,
        });
        const mid = { x: (p1.x + p2.x) * 0.5, y: (p1.y + p2.y) * 0.5 };
        check(mid, {
          kind: 'linear-center',
          componentId: activeMaskComponent.id,
        });
        check(p1, {
          kind: 'linear-start',
          componentId: activeMaskComponent.id,
        });
        check(p2, { kind: 'linear-end', componentId: activeMaskComponent.id });
      } else if (activeMaskComponent.type === 'radial') {
        const aspect = current.imageWidth / Math.max(1, current.imageHeight);
        const cosR = Math.cos(activeMaskComponent.rotation);
        const sinR = Math.sin(activeMaskComponent.rotation);
        const ellipsePt = (angle: number): MaskPoint => {
          const lx = Math.cos(angle) * activeMaskComponent.rx * aspect;
          const ly = Math.sin(angle) * activeMaskComponent.ry;
          return {
            x: activeMaskComponent.cx + (lx * cosR - ly * sinR) / aspect,
            y: activeMaskComponent.cy + (lx * sinR + ly * cosR),
          };
        };
        const center = toClient({
          x: activeMaskComponent.cx,
          y: activeMaskComponent.cy,
        });
        const rxPos = toClient(ellipsePt(0));
        const rxNeg = toClient(ellipsePt(Math.PI));
        const ryPos = toClient(ellipsePt(Math.PI * 0.5));
        const ryNeg = toClient(ellipsePt(-Math.PI * 0.5));
        const dx = ryNeg.x - center.x;
        const dy = ryNeg.y - center.y;
        const dLen = Math.max(1, Math.hypot(dx, dy));
        const rotHandle = {
          x: ryNeg.x + (dx / dLen) * 26,
          y: ryNeg.y + (dy / dLen) * 26,
        };
        check(rotHandle, {
          kind: 'radial-rotate',
          componentId: activeMaskComponent.id,
        });
        check(rxPos, {
          kind: 'radial-rx-pos',
          componentId: activeMaskComponent.id,
        });
        check(rxNeg, {
          kind: 'radial-rx-neg',
          componentId: activeMaskComponent.id,
        });
        check(ryPos, {
          kind: 'radial-ry-pos',
          componentId: activeMaskComponent.id,
        });
        check(ryNeg, {
          kind: 'radial-ry-neg',
          componentId: activeMaskComponent.id,
        });
        check(center, {
          kind: 'radial-center',
          componentId: activeMaskComponent.id,
        });
      } else if (
        activeMaskComponent.type === 'polygon' &&
        activeMaskComponent.points.length >= 3
      ) {
        for (let i = 0; i < activeMaskComponent.points.length; i++) {
          check(toClient(activeMaskComponent.points[i]), {
            kind: 'polygon-vertex',
            componentId: activeMaskComponent.id,
            pointIndex: i,
          });
        }
      } else if (activeMaskComponent.type === 'color') {
        check(
          toClient({
            x: activeMaskComponent.sampleX,
            y: activeMaskComponent.sampleY,
          }),
          { kind: 'color-sample', componentId: activeMaskComponent.id }
        );
      }

      return best;
    },
    [draftMaskPolygonPoints, activeMaskComponent]
  );

  const applyRetouchStack = useCallback(
    (base: RetouchLayerBuffer | null, entries: RetouchHistoryEntry[]) => {
      const composited = compositeRetouchHistory(entries, base);
      nc41WebEngine.setEditorRetouchLayer(composited, null);
      maskSampleSourceRef.current = null;
      spotSourceCacheRef.current = null;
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

  const commitClientSkinPatch = useCallback(
    (
      source: MaskSampleSource,
      patch: ReturnType<typeof computeSpotHealPatch>,
      statusText: string
    ) => {
      if (!patch) return;

      // Update cached source pixels in-place (~0.05ms) so consecutive strokes see updated skin
      applyPatchToSampleSourceInPlace(source, patch);

      const nextHistory: RetouchHistoryEntry[] = [
        ...removalHistory,
        { kind: 'patch', patch },
      ];
      const composited = compositeRetouchHistory(nextHistory, removalBaseLayer);
      nc41WebEngine.setEditorRetouchLayer(composited, null);
      maskSampleSourceRef.current = null;
      markEditorUnsaved();

      setRemovalHistory(nextHistory);
      setRemovalRedoHistory([]);
      setSkinStatusMsg(statusText);
    },
    [removalHistory, removalBaseLayer, markEditorUnsaved]
  );

  const ensureSpotSourceCache = useCallback((): MaskSampleSource | null => {
    let source = spotSourceCacheRef.current;
    if (!source) {
      source = nc41WebEngine.captureEditorCleanSourcePixels(2048, true);
      if (!source) return null;
      spotSourceCacheRef.current = source;
    }
    return source;
  }, []);

  const handleApplySpotHealAtPoint = useCallback(
    (clientX: number, clientY: number) => {
      if (!session.hasImage || removalIsProcessing) return;
      const hit = clientPointToSourceUv(clientX, clientY, false, spotBrushSize);
      if (!hit) return;
      setSubjectImageRect(hit.rect);

      const source = ensureSpotSourceCache();
      if (!source) return;

      const patch = computeSpotHealPatch(source, {
        x: hit.point.x,
        y: hit.point.y,
        radiusNorm: hit.radiusNorm,
        feather: spotFeather,
        opacity: 1,
        mode: 'heal',
      });
      commitClientSkinPatch(
        source,
        patch,
        'Đã chấm nốt · chạm tiếp hoặc hoàn tác'
      );
    },
    [
      session.hasImage,
      removalIsProcessing,
      clientPointToSourceUv,
      spotBrushSize,
      spotFeather,
      ensureSpotSourceCache,
      commitClientSkinPatch,
    ]
  );

  const handleCommitSmoothStroke = useCallback(
    (stroke: { points: Array<{ x: number; y: number }>; radiusNorm: number }) => {
      if (!session.hasImage || removalIsProcessing || stroke.points.length === 0) {
        return;
      }
      const source = ensureSpotSourceCache();
      if (!source) return;

      const patch = computeFrequencySeparationStrokePatch(source, {
        points: stroke.points,
        radiusNorm: stroke.radiusNorm,
        strength: smoothStrength,
        texturePreserve: smoothTexturePreserve,
      });
      commitClientSkinPatch(
        source,
        patch,
        'Đã làm đều da · quét tiếp hoặc hoàn tác'
      );
    },
    [
      session.hasImage,
      removalIsProcessing,
      ensureSpotSourceCache,
      smoothStrength,
      smoothTexturePreserve,
      commitClientSkinPatch,
    ]
  );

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
    spotSourceCacheRef.current = null;
    if (skinFeedbackTimerRef.current !== null) {
      window.clearTimeout(skinFeedbackTimerRef.current);
      skinFeedbackTimerRef.current = null;
    }
    activeSpotTouchRef.current = null;
    setSpotHoverCursor(null);
    smoothStrokeRef.current = null;
    setSmoothPreviewStroke(null);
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
    // Ignore pointer events originating from React portals (e.g. BottomSheet)
    if (
      containerRef.current &&
      e.target instanceof Node &&
      !containerRef.current.contains(e.target)
    ) {
      return;
    }
    if (
      activeTool === 'SUBJECT' &&
      (maskPickerOpen ||
        (currentMasks.length === 0 &&
          brushDraftMode === null &&
          !pendingPolygonDraft))
    ) {
      return;
    }
    try {
      (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic/iOS Safari touch capture edge cases
    }
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    const g = gestureRef.current;
    const isCropMode = activeTool === 'CROP';
    const isSkinMode = activeTool === 'SKIN';
    const isRemoveMode = activeTool === 'REMOVE';
    const isSubjectMode = activeTool === 'SUBJECT';

    if (wheelCommitTimerRef.current !== null) {
      clearWheelCommitTimer();
      setEditorViewport(g.liveZoom, g.livePanX, g.livePanY);
    }

    const currentViewport = useDarkroomStore.getState().activeEditorSession;

    if (pointersRef.current.size === 1 && isSubjectMode) {
      clearLongPressTimer();
      setMaskDrawerTab(null);

      // 1. Lightweight 2D Brush Draft mode (new OR editing an existing brush mask — ZERO lag!)
      if (brushDraftMode !== null) {
        const hit = clientPointToSourceUv(
          e.clientX,
          e.clientY,
          false,
          maskBrushSize
        );
        if (hit) {
          setSubjectImageRect(hit.rect);
          setMaskShowOverlay(true);
          if (
            brushDraftMode === 'edit' &&
            brushDraftStrokesRef.current.length === 0 &&
            activeMaskComponent?.type === 'brush'
          ) {
            brushDraftStrokesRef.current = getBrushStrokes(
              activeMaskComponent
            ).map((s) => ({ ...s, points: [...s.points] }));
          }
          brushDraftStrokesRef.current.push({
            op: brushStrokeOp,
            points: [hit.point],
            radiusNorm: hit.radiusNorm,
            feather: maskBrushFeather,
            flow: maskBrushFlow,
          });
          isDrawingBrushDraftRef.current = true;
          repaintBrushDraftCanvas();
        }
        return;
      }

      // 2. Check interactive handle hit (Linear, Radial, Polygon, Color sample)
      const hitHandle = findHitMaskHandle(e.clientX, e.clientY);
      if (hitHandle) {
        const hit = clientPointToSourceUv(e.clientX, e.clientY, true, maskBrushSize);
        if (hit) {
          setSubjectImageRect(hit.rect);
          setMaskShowOverlay(true);
          const initialComp: LocalMaskComponent =
            hitHandle.kind === 'polygon-draft'
              ? {
                  id: 'draft',
                  type: 'polygon',
                  op: 'add',
                  points: draftMaskPolygonPoints,
                  feather: maskPolygonFeather,
                }
              : structuredClone(activeMaskComponent!);
          draggingMaskHandleRef.current = {
            handle: hitHandle,
            maskId: activeMaskLayer?.id ?? 'draft',
            startClientX: e.clientX,
            startClientY: e.clientY,
            startSrcPt: hit.point,
            initialComp,
            moved: false,
          };
          setActiveMaskHandle(hitHandle);
          setMaskPolygonHoverPoint(null);
          g.lastTapAt = 0;
          return;
        }
      }

      // 3. Existing Brush mask: auto-enter fast 2D edit draft on first stroke
      if (activeMaskLayer && activeMaskComponent?.type === 'brush') {
        const hit = clientPointToSourceUv(
          e.clientX,
          e.clientY,
          false,
          maskBrushSize
        );
        if (hit) {
          setSubjectImageRect(hit.rect);
          setMaskShowOverlay(true);
          const seed = getBrushStrokes(activeMaskComponent).map((s) => ({
            ...s,
            points: [...s.points],
          }));
          seed.push({
            op: brushStrokeOp,
            points: [hit.point],
            radiusNorm: hit.radiusNorm,
            feather: maskBrushFeather,
            flow: maskBrushFlow,
          });
          brushDraftStrokesRef.current = seed;
          isDrawingBrushDraftRef.current = true;
          setBrushDraftMode('edit');
          setBrushDraftHasStrokes(true);
          window.requestAnimationFrame(() => repaintBrushDraftCanvas());
        }
        return;
      }

      // 4. Color range: tap/drag anywhere on image to sample target color
      if (activeMaskLayer && activeMaskComponent?.type === 'color') {
        const hit = clientPointToSourceUv(e.clientX, e.clientY, false);
        if (hit) {
          setSubjectImageRect(hit.rect);
          setMaskShowOverlay(true);
          pushHistoryBeforeMutation();
          const sample = ensureMaskSampleSource();
          const picked = sampleColorAtSourceUv(sample, hit.point.x, hit.point.y);
          draggingMaskHandleRef.current = {
            handle: { kind: 'color-sample', componentId: activeMaskComponent.id },
            maskId: activeMaskLayer.id,
            startClientX: e.clientX,
            startClientY: e.clientY,
            startSrcPt: hit.point,
            initialComp: structuredClone(activeMaskComponent),
            moved: true,
          };
          setActiveMaskHandle({
            kind: 'color-sample',
            componentId: activeMaskComponent.id,
          });
          handlePreviewMaskComponentPatch(activeMaskComponent.id, {
            sampleX: hit.point.x,
            sampleY: hit.point.y,
            targetR: picked.r,
            targetG: picked.g,
            targetB: picked.b,
          });
          return;
        }
      }
    }

    if (pointersRef.current.size === 1 && isSkinMode) {
      clearLongPressTimer();
      if (skinFeedbackTimerRef.current !== null) {
        window.clearTimeout(skinFeedbackTimerRef.current);
        skinFeedbackTimerRef.current = null;
      }
      if (!removalIsProcessing && skinSubMode === 'smooth') {
        const hit = clientPointToSourceUv(
          e.clientX,
          e.clientY,
          false,
          smoothBrushSize
        );
        if (hit) {
          setSubjectImageRect(hit.rect);
          const nextStroke = {
            points: [hit.point],
            radiusNorm: hit.radiusNorm,
          };
          smoothStrokeRef.current = nextStroke;
          setSmoothPreviewStroke({ ...nextStroke, fading: false });
          setSpotHoverCursor({
            point: hit.point,
            radiusNorm: hit.radiusNorm,
            filled: false,
          });
        }
        return;
      }
      if (!removalIsProcessing && skinSubMode === 'spot') {
        const hit = clientPointToSourceUv(
          e.clientX,
          e.clientY,
          false,
          spotBrushSize
        );
        if (hit) {
          setSubjectImageRect(hit.rect);
          activeSpotTouchRef.current = {
            point: hit.point,
            radiusNorm: hit.radiusNorm,
            clientX: e.clientX,
            clientY: e.clientY,
          };
          setSpotHoverCursor({
            point: hit.point,
            radiusNorm: hit.radiusNorm,
            filled: true,
          });
        }
        return;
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
        !isSkinMode &&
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
        !isSkinMode &&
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
      if (skinFeedbackTimerRef.current !== null) {
        window.clearTimeout(skinFeedbackTimerRef.current);
        skinFeedbackTimerRef.current = null;
      }
      activeSpotTouchRef.current = null;
      smoothStrokeRef.current = null;
      setSmoothPreviewStroke(null);
      setSpotHoverCursor(null);
      isDrawingBrushDraftRef.current = false;
      draggingVertexRef.current = null;
      setDraggingPolygonVertex(null);
      draggingMaskHandleRef.current = null;
      setActiveMaskHandle(null);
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
      if (activeTool === 'SKIN' && !removalIsProcessing) {
        const activeSize =
          skinSubMode === 'smooth' ? smoothBrushSize : spotBrushSize;
        const hit = clientPointToSourceUv(
          e.clientX,
          e.clientY,
          false,
          activeSize
        );
        if (hit) {
          setSubjectImageRect(hit.rect);
          setSpotHoverCursor({
            point: hit.point,
            radiusNorm: hit.radiusNorm,
          });
        } else {
          setSpotHoverCursor(null);
        }
      } else if (
        activeTool === 'REMOVE' &&
        !removalIsProcessing &&
        removalShapeTool === 'polygon' &&
        draftPolygonPoints.length > 0
      ) {
        const hit = clientPointToSourceUv(e.clientX, e.clientY);
        setPolygonHoverPoint(hit ? hit.point : null);
      } else if (
        activeTool === 'SUBJECT' &&
        !maskPickerOpen &&
        draftMaskPolygonPoints.length > 0
      ) {
        const hit = clientPointToSourceUv(e.clientX, e.clientY, false);
        setMaskPolygonHoverPoint(hit ? hit.point : null);
      }
      return;
    }
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    const g = gestureRef.current;
    if (activeTool === 'CROP') return;

    if (
      activeTool === 'SUBJECT' &&
      pointersRef.current.size === 1 &&
      draggingMaskHandleRef.current
    ) {
      const drag = draggingMaskHandleRef.current;
      if (
        !drag.moved &&
        Math.hypot(
          e.clientX - drag.startClientX,
          e.clientY - drag.startClientY
        ) >= 4
      ) {
        drag.moved = true;
        if (drag.handle.kind !== 'polygon-draft') {
          pushHistoryBeforeMutation();
        }
      }
      if (drag.moved) {
        const hit = clientPointToSourceUv(e.clientX, e.clientY, true);
        if (hit) {
          setSubjectImageRect(hit.rect);
          const { handle, initialComp, startSrcPt } = drag;

          if (handle.kind === 'polygon-draft') {
            setDraftMaskPolygonPoints((prev) =>
              prev.map((pt, idx) =>
                idx === handle.pointIndex ? hit.point : pt
              )
            );
          } else if (
            handle.kind === 'polygon-vertex' &&
            initialComp.type === 'polygon'
          ) {
            const nextPts = initialComp.points.map((pt, idx) =>
              idx === handle.pointIndex ? hit.point : pt
            );
            handlePreviewMaskComponentPatch(handle.componentId, {
              points: nextPts,
            });
          } else if (
            handle.kind === 'linear-start' &&
            initialComp.type === 'linear'
          ) {
            handlePreviewMaskComponentPatch(handle.componentId, {
              x1: hit.point.x,
              y1: hit.point.y,
            });
          } else if (
            handle.kind === 'linear-end' &&
            initialComp.type === 'linear'
          ) {
            handlePreviewMaskComponentPatch(handle.componentId, {
              x2: hit.point.x,
              y2: hit.point.y,
            });
          } else if (
            handle.kind === 'linear-center' &&
            initialComp.type === 'linear'
          ) {
            const dx = hit.point.x - startSrcPt.x;
            const dy = hit.point.y - startSrcPt.y;
            handlePreviewMaskComponentPatch(handle.componentId, {
              x1: initialComp.x1 + dx,
              y1: initialComp.y1 + dy,
              x2: initialComp.x2 + dx,
              y2: initialComp.y2 + dy,
            });
          } else if (
            handle.kind === 'radial-center' &&
            initialComp.type === 'radial'
          ) {
            const dx = hit.point.x - startSrcPt.x;
            const dy = hit.point.y - startSrcPt.y;
            handlePreviewMaskComponentPatch(handle.componentId, {
              cx: Math.max(0, Math.min(1, initialComp.cx + dx)),
              cy: Math.max(0, Math.min(1, initialComp.cy + dy)),
            });
          } else if (
            (handle.kind === 'radial-rx-pos' ||
              handle.kind === 'radial-rx-neg' ||
              handle.kind === 'radial-ry-pos' ||
              handle.kind === 'radial-ry-neg') &&
            initialComp.type === 'radial'
          ) {
            const aspect =
              session.imageWidth / Math.max(1, session.imageHeight);
            const dx = (hit.point.x - initialComp.cx) * aspect;
            const dy = hit.point.y - initialComp.cy;
            const cosR = Math.cos(-initialComp.rotation);
            const sinR = Math.sin(-initialComp.rotation);
            const lx = dx * cosR - dy * sinR;
            const ly = dx * sinR + dy * cosR;
            if (
              handle.kind === 'radial-rx-pos' ||
              handle.kind === 'radial-rx-neg'
            ) {
              const nextRx = Math.max(
                0.02,
                Math.min(1.4, Math.abs(lx) / Math.max(0.01, aspect))
              );
              handlePreviewMaskComponentPatch(handle.componentId, {
                rx: nextRx,
              });
            } else {
              const nextRy = Math.max(0.02, Math.min(1.4, Math.abs(ly)));
              handlePreviewMaskComponentPatch(handle.componentId, {
                ry: nextRy,
              });
            }
          } else if (
            handle.kind === 'radial-rotate' &&
            initialComp.type === 'radial'
          ) {
            const aspect =
              session.imageWidth / Math.max(1, session.imageHeight);
            const dx = (hit.point.x - initialComp.cx) * aspect;
            const dy = hit.point.y - initialComp.cy;
            const angle = Math.atan2(dy, dx) + Math.PI * 0.5;
            handlePreviewMaskComponentPatch(handle.componentId, {
              rotation: angle,
            });
          } else if (
            handle.kind === 'color-sample' &&
            initialComp.type === 'color'
          ) {
            const sample = ensureMaskSampleSource();
            const picked = sampleColorAtSourceUv(
              sample,
              hit.point.x,
              hit.point.y
            );
            handlePreviewMaskComponentPatch(handle.componentId, {
              sampleX: hit.point.x,
              sampleY: hit.point.y,
              targetR: picked.r,
              targetG: picked.g,
              targetB: picked.b,
            });
          }
        }
      }
      return;
    }

    if (
      activeTool === 'SUBJECT' &&
      pointersRef.current.size === 1 &&
      isDrawingBrushDraftRef.current
    ) {
      const hit = clientPointToSourceUv(
        e.clientX,
        e.clientY,
        false,
        maskBrushSize
      );
      if (hit) {
        const strokes = brushDraftStrokesRef.current;
        const activeStroke = strokes[strokes.length - 1];
        if (activeStroke) {
          const lastPt = activeStroke.points[activeStroke.points.length - 1];
          if (
            !lastPt ||
            Math.hypot(hit.point.x - lastPt.x, hit.point.y - lastPt.y) >= 0.0025
          ) {
            activeStroke.points.push(hit.point);
            repaintBrushDraftCanvas();
          }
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
      activeTool === 'SKIN' &&
      skinSubMode === 'smooth' &&
      pointersRef.current.size === 1 &&
      smoothStrokeRef.current &&
      !removalIsProcessing
    ) {
      const hit = clientPointToSourceUv(
        e.clientX,
        e.clientY,
        false,
        smoothBrushSize
      );
      if (hit) {
        setSubjectImageRect(hit.rect);
        const cur = smoothStrokeRef.current;
        const last = cur.points[cur.points.length - 1];
        if (!last || Math.hypot(hit.point.x - last.x, hit.point.y - last.y) >= 0.002) {
          const updated = {
            ...cur,
            points: [...cur.points, hit.point],
          };
          smoothStrokeRef.current = updated;
          setSmoothPreviewStroke({ ...updated, fading: false });
        }
        setSpotHoverCursor({
          point: hit.point,
          radiusNorm: hit.radiusNorm,
          filled: false,
        });
      }
      return;
    }

    if (
      activeTool === 'SKIN' &&
      skinSubMode === 'spot' &&
      pointersRef.current.size === 1 &&
      activeSpotTouchRef.current &&
      !removalIsProcessing
    ) {
      const hit = clientPointToSourceUv(
        e.clientX,
        e.clientY,
        false,
        spotBrushSize
      );
      if (hit) {
        setSubjectImageRect(hit.rect);
        activeSpotTouchRef.current = {
          point: hit.point,
          radiusNorm: hit.radiusNorm,
          clientX: e.clientX,
          clientY: e.clientY,
        };
        setSpotHoverCursor({
          point: hit.point,
          radiusNorm: hit.radiusNorm,
          filled: true,
        });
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
      if (
        activeTool === 'SUBJECT' ||
        activeTool === 'SKIN' ||
        activeTool === 'REMOVE'
      ) {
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
        if (
          activeTool === 'SUBJECT' ||
          activeTool === 'SKIN' ||
          activeTool === 'REMOVE'
        ) {
          setSubjectImageRect(nc41WebEngine.getEditorDisplayImageRect());
        }
      }
    }
  };

  const onPointerUpOrCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.delete(e.pointerId);

    if (pointersRef.current.size === 0 && isDrawingBrushDraftRef.current) {
      isDrawingBrushDraftRef.current = false;
      setBrushDraftHasStrokes(brushDraftStrokesRef.current.length > 0);
      return;
    }

    if (pointersRef.current.size === 0 && draggingMaskHandleRef.current) {
      const drag = draggingMaskHandleRef.current;
      draggingMaskHandleRef.current = null;
      setActiveMaskHandle(null);
      if (
        e.type === 'pointerup' &&
        !drag.moved &&
        (drag.handle.kind === 'polygon-draft' ||
          drag.handle.kind === 'polygon-vertex')
      ) {
        const key =
          drag.handle.kind === 'polygon-draft'
            ? `m-draft-${drag.handle.pointIndex}`
            : `m-v-${drag.handle.componentId}-${drag.handle.pointIndex}`;
        const now = Date.now();
        const prevTap = lastVertexTapRef.current;
        if (prevTap && prevTap.key === key && now - prevTap.time < 320) {
          if (pendingClosePolygonTimerRef.current !== null) {
            window.clearTimeout(pendingClosePolygonTimerRef.current);
            pendingClosePolygonTimerRef.current = null;
          }
          lastVertexTapRef.current = null;
          deleteMaskPolygonVertex(drag.handle);
          return;
        }
        lastVertexTapRef.current = { time: now, key };

        if (
          drag.handle.kind === 'polygon-draft' &&
          drag.handle.pointIndex === 0 &&
          draftMaskPolygonPoints.length >= 3
        ) {
          if (pendingClosePolygonTimerRef.current !== null) {
            window.clearTimeout(pendingClosePolygonTimerRef.current);
          }
          pendingClosePolygonTimerRef.current = window.setTimeout(() => {
            pendingClosePolygonTimerRef.current = null;
            handleCloseMaskPolygonDraft();
          }, 220);
        }
      } else if (drag.moved && drag.handle.kind !== 'polygon-draft') {
        const latestMasks =
          draftMasksRef.current ??
          useDarkroomStore.getState().activeEditorSession.params.masks ??
          [];
        updateMasksParams(latestMasks, true, false);
      }
      return;
    }

    if (pointersRef.current.size === 0 && smoothStrokeRef.current) {
      const finishedStroke = smoothStrokeRef.current;
      smoothStrokeRef.current = null;
      if (skinFeedbackTimerRef.current !== null) {
        window.clearTimeout(skinFeedbackTimerRef.current);
        skinFeedbackTimerRef.current = null;
      }
      if (e.type === 'pointerup') {
        handleCommitSmoothStroke(finishedStroke);
        setSmoothPreviewStroke({ ...finishedStroke, fading: true });
        const isMouse = e.pointerType === 'mouse';
        skinFeedbackTimerRef.current = window.setTimeout(() => {
          skinFeedbackTimerRef.current = null;
          setSmoothPreviewStroke(null);
          if (!isMouse) {
            setSpotHoverCursor(null);
          }
        }, 320);
      } else {
        setSmoothPreviewStroke(null);
        setSpotHoverCursor(null);
      }
      return;
    }

    if (pointersRef.current.size === 0 && activeSpotTouchRef.current) {
      const finishedSpot = activeSpotTouchRef.current;
      activeSpotTouchRef.current = null;
      if (skinFeedbackTimerRef.current !== null) {
        window.clearTimeout(skinFeedbackTimerRef.current);
        skinFeedbackTimerRef.current = null;
      }
      if (e.type === 'pointerup') {
        handleApplySpotHealAtPoint(finishedSpot.clientX, finishedSpot.clientY);
        const isMouse = e.pointerType === 'mouse';
        setSpotHoverCursor({
          point: finishedSpot.point,
          radiusNorm: finishedSpot.radiusNorm,
          filled: true,
        });
        skinFeedbackTimerRef.current = window.setTimeout(() => {
          skinFeedbackTimerRef.current = null;
          setSpotHoverCursor((prev) =>
            isMouse && prev ? { ...prev, filled: false } : null
          );
        }, 320);
      } else {
        setSpotHoverCursor(null);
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
      if (e.type === 'pointerup' && !drag.moved) {
        const key =
          drag.target.kind === 'draft'
            ? `r-draft-${drag.target.pointIndex}`
            : `r-v-${drag.target.strokeIndex}-${drag.target.pointIndex}`;
        const now = Date.now();
        const prevTap = lastVertexTapRef.current;
        if (prevTap && prevTap.key === key && now - prevTap.time < 320) {
          if (pendingClosePolygonTimerRef.current !== null) {
            window.clearTimeout(pendingClosePolygonTimerRef.current);
            pendingClosePolygonTimerRef.current = null;
          }
          lastVertexTapRef.current = null;
          deleteRemovalPolygonVertex(drag.target);
          return;
        }
        lastVertexTapRef.current = { time: now, key };

        if (
          drag.target.kind === 'draft' &&
          drag.target.pointIndex === 0 &&
          draftPolygonPoints.length >= 3
        ) {
          if (pendingClosePolygonTimerRef.current !== null) {
            window.clearTimeout(pendingClosePolygonTimerRef.current);
          }
          pendingClosePolygonTimerRef.current = window.setTimeout(() => {
            pendingClosePolygonTimerRef.current = null;
            handleClosePolygonDraft();
          }, 220);
        }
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
        activeTool === 'SKIN' &&
        skinSubMode === 'spot' &&
        !removalIsProcessing
      ) {
        handleApplySpotHealAtPoint(e.clientX, e.clientY);
        return;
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
        !maskPickerOpen &&
        pendingPolygonDraft
      ) {
        const hit = clientPointToSourceUv(e.clientX, e.clientY, false);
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

          if (draftMaskPolygonPoints.length >= 3 && container) {
            const firstFrame = sourceUvToFrameUv(
              draftMaskPolygonPoints[0].x,
              draftMaskPolygonPoints[0].y,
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
              handleCloseMaskPolygonDraft();
              return;
            }
          }

          setDraftMaskPolygonPoints((prev) => [...prev, hit.point]);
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
      if (
        activeTool === 'SUBJECT' ||
        activeTool === 'SKIN' ||
        activeTool === 'REMOVE'
      ) {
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
          : activeTool === 'REMOVE' || activeTool === 'SKIN'
            ? hasRemovalEdits
              ? 1
              : 0
            : activeTool
              ? getToolModifiedCount(activeTool, params)
              : 0
    : 0;
  const isRemoveModeActive = activeTool === 'REMOVE' || activeTool === 'SKIN';
  const canSmartUndo = isRemoveModeActive
    ? removalHistory.length > 0 && !removalIsProcessing
    : history.past.length > 0;
  const canSmartRedo = isRemoveModeActive
    ? removalRedoHistory.length > 0 && !removalIsProcessing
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

        {/* Center Contextual Undo / Redo (automatically targets Object Removal in REMOVE mode) */}
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            disabled={!canSmartUndo}
            onClick={() => {
              if (isRemoveModeActive) handleUndoRemovalPatch();
              else void handleUndo();
            }}
            className="flex h-11 w-11 items-center justify-center rounded-full text-white transition-all active:scale-90 active:bg-white/10 disabled:text-white/25"
            aria-label={isRemoveModeActive ? 'Hoàn tác nét xóa' : 'Hoàn tác'}
            title={isRemoveModeActive ? 'Hoàn tác nét xóa' : 'Hoàn tác'}
          >
            <Undo2 className="h-[18px] w-[18px]" />
          </button>

          <button
            type="button"
            disabled={!canSmartRedo}
            onClick={() => {
              if (isRemoveModeActive) handleRedoRemovalPatch();
              else void handleRedo();
            }}
            className="flex h-11 w-11 items-center justify-center rounded-full text-white transition-all active:scale-90 active:bg-white/10 disabled:text-white/25"
            aria-label={isRemoveModeActive ? 'Làm lại nét xóa' : 'Làm lại'}
            title={isRemoveModeActive ? 'Làm lại nét xóa' : 'Làm lại'}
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
        onDoubleClick={(e) => {
          if (!session.hasImage) return;
          if (activeTool === 'SUBJECT' && !maskPickerOpen) {
            const hit = findHitMaskHandle(e.clientX, e.clientY);
            if (
              hit &&
              (hit.kind === 'polygon-draft' || hit.kind === 'polygon-vertex')
            ) {
              if (pendingClosePolygonTimerRef.current !== null) {
                window.clearTimeout(pendingClosePolygonTimerRef.current);
                pendingClosePolygonTimerRef.current = null;
              }
              deleteMaskPolygonVertex(hit);
            }
          } else if (
            activeTool === 'REMOVE' &&
            removalShapeTool === 'polygon' &&
            !removalIsProcessing
          ) {
            const hit = findHitPolygonVertex(
              e.clientX,
              e.clientY,
              draftPolygonPoints,
              removalStrokes
            );
            if (hit) {
              if (pendingClosePolygonTimerRef.current !== null) {
                window.clearTimeout(pendingClosePolygonTimerRef.current);
                pendingClosePolygonTimerRef.current = null;
              }
              deleteRemovalPolygonVertex(hit);
            }
          }
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUpOrCancel}
        onPointerCancel={onPointerUpOrCancel}
        onPointerLeave={(e) => {
          if (e.pointerType === 'mouse') {
            setSpotHoverCursor(null);
          }
        }}
        className={`relative min-h-0 flex-1 touch-none select-none overflow-hidden bg-black ${
          session.hasImage &&
          (((activeTool === 'REMOVE' || activeTool === 'SKIN') &&
            !removalIsProcessing) ||
            (activeTool === 'SUBJECT' &&
              !maskPickerOpen &&
              maskDrawerTab === null &&
              (brushDraftMode !== null ||
                pendingPolygonDraft ||
                activeMaskComponent?.type === 'brush' ||
                activeMaskComponent?.type === 'polygon' ||
                activeMaskComponent?.type === 'color')))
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

        {/* Interactive Lightroom Multi-Layer Mask Overlay + Floating Canvas HUD */}
        {session.hasImage && activeTool === 'SUBJECT' && (
          <>
            <LocalMaskOverlay
              containerWidth={containerSize.width}
              containerHeight={containerSize.height}
              imageWidth={session.imageWidth}
              imageHeight={session.imageHeight}
              imageRect={subjectImageRect}
              params={params}
              activeMaskAlpha={activeMaskOverlayAlpha}
              maskWidth={packedLocalMasks?.width ?? 0}
              maskHeight={packedLocalMasks?.height ?? 0}
              activeComponent={activeMaskComponent}
              brushDraftCanvasRef={brushDraftCanvasRef}
              showBrushDraft={brushDraftMode !== null && maskShowOverlay}
              draftPolygonPoints={draftMaskPolygonPoints}
              hoverPoint={
                draftMaskPolygonPoints.length > 0 && !activeMaskHandle
                  ? maskPolygonHoverPoint
                  : null
              }
              activeHandle={activeMaskHandle}
              showOverlay={maskShowOverlay}
              showHandles={maskDrawerTab === null}
            />
            <MaskCanvasHud
              masks={currentMasks}
              activeMask={activeMaskLayer}
              activeComponent={activeMaskComponent}
              pickerOpen={maskPickerOpen}
              showOverlay={maskShowOverlay}
              hideLeftRail={maskDrawerTab !== null}
              brushDraftMode={brushDraftMode}
              brushStrokeOp={brushStrokeOp}
              brushDraftHasStrokes={brushDraftHasStrokes}
              brushSize={maskBrushSize}
              brushFeather={maskBrushFeather}
              brushFlow={maskBrushFlow}
              polygonFeather={maskPolygonFeather}
              isPolygonDrafting={pendingPolygonDraft}
              onSelectMask={(id) => {
                const found = currentMasks.find((m) => m.id === id);
                brushDraftStrokesRef.current = [];
                setBrushDraftMode(null);
                setBrushDraftHasStrokes(false);
                setPendingPolygonDraft(false);
                setActiveMaskId(id);
                setActiveMaskComponentId(
                  found?.components[found.components.length - 1]?.id ?? null
                );
                setDraftMaskPolygonPoints([]);
                setMaskPickerOpen(false);
                setMaskShowOverlay(true);
              }}
              onOpenPicker={() => {
                setMaskDrawerTab(null);
                setMaskPickerOpen(true);
                setDraftMaskPolygonPoints([]);
              }}
              onClosePicker={() => {
                setMaskPickerOpen(false);
              }}
              onPickTool={handlePickMaskTool}
              onToggleOverlay={() => setMaskShowOverlay((v) => !v)}
              onToggleInvertMask={handleToggleInvertActiveMask}
              onToggleEnableMask={handleToggleEnableActiveMask}
              onDuplicateMask={handleDuplicateActiveMask}
              onDeleteMask={handleDeleteActiveMask}
              onPreviewComponentPatch={handlePreviewMaskComponentPatch}
              onCommitComponentPatch={handleCommitMaskComponentPatch}
              onBrushStrokeOpChange={setBrushStrokeOp}
              onCommitBrushDraft={handleCommitBrushDraft}
              onCancelBrushDraft={handleCancelBrushDraft}
              onBrushSizeChange={setMaskBrushSize}
              onBrushFeatherChange={setMaskBrushFeather}
              onBrushFlowChange={setMaskBrushFlow}
              onPolygonFeatherChange={setMaskPolygonFeather}
            />
          </>
        )}

        {/* Interactive Object Removal & Skin Retouch Overlay */}
        {session.hasImage &&
          (activeTool === 'REMOVE' || activeTool === 'SKIN') && (
            <ObjectRemovalOverlay
              containerWidth={containerSize.width}
              containerHeight={containerSize.height}
              imageWidth={session.imageWidth}
              imageHeight={session.imageHeight}
              imageRect={subjectImageRect}
              params={params}
              strokes={activeTool === 'REMOVE' ? removalStrokes : []}
              draftPolygonPoints={
                activeTool === 'REMOVE' ? draftPolygonPoints : []
              }
              hoverPoint={
                activeTool === 'REMOVE' &&
                removalShapeTool === 'polygon' &&
                !draggingPolygonVertex
                  ? polygonHoverPoint
                  : null
              }
              spotHoverCursor={
                activeTool === 'SKIN' && !removalIsProcessing
                  ? spotHoverCursor
                  : null
              }
              smoothPreviewStroke={
                activeTool === 'SKIN' &&
                skinSubMode === 'smooth' &&
                !removalIsProcessing
                  ? smoothPreviewStroke
                  : null
              }
              activeVertex={
                activeTool === 'REMOVE' ? draggingPolygonVertex : null
              }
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

      {/* 3. Clean 2-Level Bottom Sheet / Dock (Canvas-first slim bar for Mask!) */}
      {activeTool && activeGroup ? (
        <section
          className={`shrink-0 border-t border-white/[0.1] bg-[#111111]/92 shadow-[0_-12px_40px_rgba(0,0,0,0.65)] backdrop-blur-2xl ${
            activeTool === 'SUBJECT' && maskDrawerTab === null
              ? ''
              : 'rounded-t-3xl'
          }`}
        >
          {(activeTool !== 'SUBJECT' ||
            (maskDrawerTab !== null && activeMaskLayer)) && (
            <div
              className={`overflow-y-auto px-4 pb-2.5 pt-2 ${
                activeTool === 'SUBJECT' ? 'max-h-[30dvh]' : 'max-h-[42dvh]'
              }`}
            >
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
                maskDrawerTab !== null && activeMaskLayer ? (
                  <MaskAdjustmentDrawer
                    activeTab={maskDrawerTab}
                    adjustments={activeMaskLayer.adjustments}
                    onPreview={handlePreviewMaskAdjustment}
                    onCommit={handleCommitMaskAdjustment}
                  />
                ) : null
              ) : activeTool === 'SKIN' ? (
                <SkinRetouchPanel
                  hasImage={session.hasImage}
                  skinSubMode={skinSubMode}
                  spotBrushSize={spotBrushSize}
                  spotFeather={spotFeather}
                  smoothBrushSize={smoothBrushSize}
                  smoothStrength={smoothStrength}
                  smoothTexturePreserve={smoothTexturePreserve}
                  statusMessage={skinStatusMsg}
                  onSkinSubModeChange={(mode) => {
                    if (skinFeedbackTimerRef.current !== null) {
                      window.clearTimeout(skinFeedbackTimerRef.current);
                      skinFeedbackTimerRef.current = null;
                    }
                    activeSpotTouchRef.current = null;
                    smoothStrokeRef.current = null;
                    setSmoothPreviewStroke(null);
                    setSpotHoverCursor(null);
                    setSkinSubMode(mode);
                    setSkinStatusMsg(
                      mode === 'smooth'
                        ? 'Quét cọ lên vùng da để làm đều màu & giữ lỗ chân lông'
                        : 'Chạm vào nốt mụn để xóa tức thì'
                    );
                  }}
                  onSpotBrushSizeChange={setSpotBrushSize}
                  onSpotFeatherChange={setSpotFeather}
                  onSmoothBrushSizeChange={setSmoothBrushSize}
                  onSmoothStrengthChange={setSmoothStrength}
                  onSmoothTexturePreserveChange={setSmoothTexturePreserve}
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
                        ? 'Chạm quanh vật thể · nhấp đúp điểm để xóa'
                        : 'Tô lên vật thể cần xóa'
                    );
                  }}
                  onBrushSizeChange={setRemovalBrushSize}
                  onApplyRemoval={() => void handleApplyRemoval()}
                  onClearStrokes={() => {
                    draggingVertexRef.current = null;
                    setDraggingPolygonVertex(null);
                    setRemovalStrokes([]);
                    setDraftPolygonPoints([]);
                    setPolygonHoverPoint(null);
                    setRemovalStatusMsg(
                      removalShapeTool === 'polygon'
                        ? 'Chạm quanh vật thể · nhấp đúp điểm để xóa'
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
          )}

          {/* Unified Balanced 3-Part Footer across ALL 5 groups */}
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
                if (activeGroup === 'MASK' && maskPickerOpen) {
                  setMaskPickerOpen(false);
                  return;
                }
                setMaskPickerOpen(false);
                setPendingPolygonDraft(false);
                setBrushDraftMode(null);
                setBrushDraftHasStrokes(false);
                brushDraftStrokesRef.current = [];
                setPresetSearchOpen(false);
                setRecipeSheetOpen(false);
                setActiveTool(null);
              }}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/[0.08] text-white transition-all hover:bg-white/[0.14] active:scale-90"
              aria-label={
                activeGroup === 'FILTERS' && recipeSheetOpen
                  ? 'Quay về bộ lọc'
                  : activeGroup === 'MASK' && maskPickerOpen
                    ? 'Hủy chọn công cụ Mask'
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
            ) : activeGroup === 'MASK' ? (
              currentMasks.length === 0 ? (
                <div className="flex flex-1 items-center justify-center">
                  <span className="text-sm font-semibold text-white">Mask</span>
                </div>
              ) : (
                <div className="grid max-w-[260px] flex-1 grid-cols-3 gap-0.5 rounded-full bg-white/[0.07] p-0.5">
                  {MASK_SUB_TABS.map((tab) => {
                    const selected = maskDrawerTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => {
                          setMaskDrawerTab((cur) => {
                            const next = cur === tab.id ? null : tab.id;
                            setMaskShowOverlay(next === null);
                            return next;
                          });
                        }}
                        className={`flex min-h-[36px] items-center justify-center whitespace-nowrap rounded-full px-2 text-xs transition-all active:scale-95 ${
                          selected
                            ? 'bg-white font-semibold text-black shadow-sm'
                            : 'text-[#B0B0B0] hover:text-white'
                        }`}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>
              )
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
                  {activeGroup === 'FILTERS'
                    ? 'Công thức film'
                    : activeGroup === 'SKIN'
                      ? 'Xóa mụn'
                      : activeGroup === 'REMOVE'
                        ? 'Xóa vật thể'
                        : 'Chỉnh'}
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
        /* 4. Five-Group Mobile Bottom Dock (shown initially and after tapping Back) */
        <nav
          aria-label="Nhóm công cụ chỉnh ảnh"
          className="grid shrink-0 grid-cols-6 border-t border-white/[0.08] bg-[#0A0A0A]/95 px-1 pb-6 pt-3 backdrop-blur-xl"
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
                <div className="relative flex h-8 w-12 items-center justify-center rounded-full">
                  <Icon className="h-5 w-5" strokeWidth={1.85} />
                  {modCount > 0 && (
                    <span
                      className="absolute right-2 top-1 h-1.5 w-1.5 rounded-full bg-[#E5A93C]"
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
