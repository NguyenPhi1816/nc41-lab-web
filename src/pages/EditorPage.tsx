import {
  ArrowLeft,
  BookmarkPlus,
  ChevronDown,
  ChevronUp,
  Compass,
  Download,
  FolderOpen,
  HardDrive,
  ImagePlus,
  RotateCcw,
  SlidersHorizontal,
  SplitSquareHorizontal,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { BottomSheet } from '@/components/BottomSheet';
import {
  SegmentedRow,
  SteppedRulerSlider,
  WbShiftPad,
} from '@/components/DarkroomControls';
import { FilmCanisterStrip } from '@/components/FilmCanister';
import { nc41WebEngine } from '@/engine/nc41WebEngine';
import { useDarkroomStore } from '@/store/useDarkroomStore';
import {
  EFFECT_STRENGTH_META,
  EFFECT_STRENGTH_OPTIONS,
  FILM_STOCK_META,
  GRAIN_MODE_META,
  GRAIN_MODE_OPTIONS,
  GRAIN_SIZE_META,
  GRAIN_SIZE_OPTIONS,
  WHITE_BALANCE_META,
  WHITE_BALANCE_MODES,
  WhiteBalanceMode,
  type FilmParams,
  type FilmStockId,
} from '@/types/film';
import { formatEv, formatHalfStep, formatSignedInt } from '@/utils/formatters';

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
  const applyEditorParams = useDarkroomStore((s) => s.applyEditorParams);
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
  const saveOrUpdateRecipe = useDarkroomStore((s) => s.saveOrUpdateRecipe);

  const [isSheetExpanded, setIsSheetExpanded] = useState(false);
  const [importSheetOpen, setImportSheetOpen] = useState(false);
  const [exportSheetOpen, setExportSheetOpen] = useState(false);
  const [recipeName, setRecipeName] = useState('');
  const [includeExposure, setIncludeExposure] = useState(false);

  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const gestureRef = useRef({
    startZoom: 1,
    startPanX: 0,
    startPanY: 0,
    startDist: 0,
    lastX: 0,
    lastY: 0,
    lastTapAt: 0,
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(container.clientWidth * dpr));
    canvas.height = Math.max(1, Math.round(container.clientHeight * dpr));
    nc41WebEngine.attachCanvas(canvas);

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(1, Math.round(entry.contentRect.width * dpr));
      const h = Math.max(1, Math.round(entry.contentRect.height * dpr));
      nc41WebEngine.resizeCanvas(w, h);
    });
    observer.observe(container);

    return () => {
      observer.disconnect();
      nc41WebEngine.detachCanvas();
    };
  }, []);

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

  const handleSelectFilm = (stockId: FilmStockId) => {
    const entry = officialLuts.find((l) => l.stockId === stockId);
    if (entry) {
      void selectEditorFilm(entry);
    }
  };

  const previewPatch = (patch: Partial<FilmParams>) => {
    previewEditorParams({ ...session.params, ...patch });
  };

  const commitPatch = (patch: Partial<FilmParams>) => {
    applyEditorParams({ ...session.params, ...patch }, true);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!session.hasImage) return;
    (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 1) {
      const now = Date.now();
      if (now - gestureRef.current.lastTapAt < 280) {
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
    } else if (pointersRef.current.size === 2) {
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
    } else if (pointersRef.current.size === 1 && session.zoomScale > 1.02) {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const dx = (e.clientX - gestureRef.current.lastX) * dpr;
      const dy = (e.clientY - gestureRef.current.lastY) * dpr;
      previewEditorViewport(
        session.zoomScale,
        gestureRef.current.startPanX + dx,
        gestureRef.current.startPanY + dy
      );
    }
  };

  const onPointerUpOrCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.delete(e.pointerId);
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

  const openExportSheet = () => {
    setRecipeName(
      effectivePendingRecipe?.name ?? FILM_STOCK_META[session.filmStock].displayName
    );
    setIncludeExposure(Math.abs(session.params.exposureEv) > 0.05);
    setExportSheetOpen(true);
  };

  const params = session.params;

  return (
    <div className="flex h-dvh flex-col bg-black">
      <input
        ref={fileInputRef}
        type="file"
        accept=".raf,.dng,.cr2,.cr3,.nef,.arw,.orf,.rw2,image/*"
        className="hidden"
        onChange={handleFileChange}
      />

      {/* 1. Top Toolbar (matches RN DarkroomHeader) */}
      <header className="flex h-13 shrink-0 items-center justify-between border-b border-[#262626] px-3">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <button
            type="button"
            onClick={() => void handleBack()}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white active:bg-[#1A1A1A]"
            aria-label="Back"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>

          <div className="min-w-0">
            <p className="truncate text-[14px] font-semibold text-white">
              {session.hasImage ? session.displayName : 'Darkroom'}
            </p>
            <p className="font-mono-tech truncate text-[10px] text-[#7A7A7A]">
              {session.hasImage
                ? `${session.exifText} · ${session.megapixelsText}`
                : 'No photo loaded'}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => navigate('/community')}
            className="flex h-9 w-9 items-center justify-center rounded-full text-white active:bg-[#1A1A1A]"
            aria-label="Community Recipes"
            title="Thử công thức từ Community Recipes"
          >
            <Compass className="h-5 w-5" />
          </button>

          <button
            type="button"
            onClick={() => setImportSheetOpen(true)}
            className="flex h-9 w-9 items-center justify-center rounded-full text-white active:bg-[#1A1A1A]"
            aria-label="Import Photo"
          >
            <ImagePlus className="h-5 w-5" />
          </button>

          <button
            type="button"
            disabled={!session.hasImage}
            onClick={resetEditorParams}
            className="flex h-9 w-9 items-center justify-center rounded-full text-white active:bg-[#1A1A1A] disabled:text-[#7A7A7A]"
            aria-label="Reset Parameters"
          >
            <RotateCcw className="h-5 w-5" />
          </button>

          <button
            type="button"
            disabled={!session.hasImage}
            onClick={openExportSheet}
            className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors disabled:text-[#7A7A7A] ${
              exportSheetOpen
                ? 'bg-white text-black'
                : 'text-white active:bg-[#1A1A1A]'
            }`}
            aria-label="Export / Save"
          >
            <Download className="h-5 w-5" />
          </button>
        </div>
      </header>

      {/* 2. WebGL2 Photo Canvas */}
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
            <div className="flex w-full max-w-[300px] flex-col gap-2.5">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex w-full flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-[#262626] bg-[#121212] p-6 text-center active:opacity-80"
              >
                <ImagePlus className="h-7 w-7 text-white" />
                <p className="text-sm font-semibold text-white">
                  Import RAW or Photo
                </p>
                <p className="font-mono-tech text-[11px] text-[#7A7A7A]">
                  Từ thiết bị · .RAF · .DNG · .JPG · .PNG
                </p>
                {effectivePendingRecipe && (
                  <span className="font-mono-tech mt-1 rounded-full border border-[#262626] bg-[#1A1A1A] px-2.5 py-0.5 text-[10px] text-white">
                    {effectivePendingRecipe.name}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() =>
                  void startGoogleDriveImport({
                    recipeToApply: effectivePendingRecipe,
                    openFirstInEditor: true,
                  })
                }
                className="flex w-full items-center justify-between rounded-2xl border border-[#262626] bg-[#121212] px-4 py-3.5 text-white active:bg-[#1A1A1A]"
              >
                <div className="flex items-center gap-2.5">
                  <HardDrive className="h-4 w-4 text-white" />
                  <span className="text-xs font-semibold">
                    Import từ Google Drive
                  </span>
                </div>
                <span className="font-mono-tech text-[10px] text-[#7A7A7A]">
                  PICKER
                </span>
              </button>
            </div>
          </div>
        )}

        {/* Zoom Badge (when zoomed) */}
        {session.hasImage && session.zoomScale > 1.02 && (
          <button
            type="button"
            onClick={() => setEditorViewport(1, 0, 0)}
            className="font-mono-tech absolute left-3 top-3 rounded-full border border-[#262626] bg-black/75 px-2.5 py-1 text-[11px] font-medium text-white"
          >
            {session.zoomScale.toFixed(1)}x
          </button>
        )}

        {/* Compare Before/After floating button (bottom-right of canvas) */}
        {session.hasImage && (
          <button
            type="button"
            onClick={() =>
              setEditorComparingToggle(!session.isComparingToggle)
            }
            className={`absolute bottom-3 right-3 flex h-9 w-9 items-center justify-center rounded-full border transition-colors ${
              session.isComparingToggle || params.showOriginal
                ? 'border-white bg-white text-black'
                : 'border-[#262626] bg-black/75 text-white'
            }`}
            aria-label="Compare Before/After"
          >
            <SplitSquareHorizontal className="h-4 w-4" />
          </button>
        )}

        {session.hasImage && session.isComparingToggle && (
          <div className="pointer-events-none absolute right-3 top-3 rounded-full bg-black/75 px-2.5 py-1">
            <span className="font-mono-tech text-[10px] font-semibold tracking-wider text-white">
              ORIGINAL
            </span>
          </div>
        )}
      </div>

      {/* 3. Collapsible X-Processor 5 Adjustments Sheet (matches RN sheetPanel) */}
      <div
        className={`shrink-0 border-t border-[#262626] ${
          isSheetExpanded ? 'bg-[#121212]' : 'bg-[#141414]'
        }`}
      >
        <button
          type="button"
          onClick={() => setIsSheetExpanded((v) => !v)}
          className="flex w-full flex-col items-center px-4 pb-2.5 pt-2"
        >
          <div className="mb-2 h-1 w-9 rounded-full bg-[#3A3A3A]" />
          <div className="flex w-full items-center justify-between">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-white" />
              <span className="text-[13px] font-semibold text-white">
                Adjustments
              </span>
            </div>
            {isSheetExpanded ? (
              <ChevronDown className="h-4 w-4 text-white" />
            ) : (
              <ChevronUp className="h-4 w-4 text-white" />
            )}
          </div>
        </button>

        {isSheetExpanded && (
          <div className="max-h-64 overflow-y-auto border-t border-[#262626] px-4 py-3">
            <div className="flex flex-col gap-2">
              <SteppedRulerSlider
                label="Exposure"
                value={params.exposureEv}
                min={-3}
                max={3}
                step={1 / 3}
                formatValue={formatEv}
                onPreview={(v) => previewPatch({ exposureEv: v })}
                onCommit={(v) => commitPatch({ exposureEv: v })}
              />
              <SteppedRulerSlider
                label="Highlight"
                value={params.highlightTone}
                min={-2}
                max={4}
                step={0.5}
                formatValue={formatHalfStep}
                onPreview={(v) => previewPatch({ highlightTone: v })}
                onCommit={(v) => commitPatch({ highlightTone: v })}
              />
              <SteppedRulerSlider
                label="Shadow"
                value={params.shadowTone}
                min={-2}
                max={4}
                step={0.5}
                formatValue={formatHalfStep}
                onPreview={(v) => previewPatch({ shadowTone: v })}
                onCommit={(v) => commitPatch({ shadowTone: v })}
              />
              <SteppedRulerSlider
                label="Color"
                value={params.color}
                min={-4}
                max={4}
                step={1}
                formatValue={formatSignedInt}
                onPreview={(v) => previewPatch({ color: v })}
                onCommit={(v) => commitPatch({ color: v })}
              />
              <SegmentedRow
                label="Color Chrome"
                value={params.colorChromeEffect}
                options={EFFECT_STRENGTH_OPTIONS.map((o) => ({
                  value: o,
                  label: EFFECT_STRENGTH_META[o].label,
                }))}
                onChange={(colorChromeEffect) =>
                  commitPatch({ colorChromeEffect })
                }
              />
              <SegmentedRow
                label="FX Blue"
                value={params.colorChromeBlue}
                options={EFFECT_STRENGTH_OPTIONS.map((o) => ({
                  value: o,
                  label: EFFECT_STRENGTH_META[o].label,
                }))}
                onChange={(colorChromeBlue) => commitPatch({ colorChromeBlue })}
              />
              <SegmentedRow
                label="White Balance"
                value={params.wbMode}
                options={WHITE_BALANCE_MODES.map((m) => ({
                  value: m,
                  label: WHITE_BALANCE_META[m].shortLabel,
                }))}
                onChange={(wbMode) => commitPatch({ wbMode })}
              />
              {params.wbMode === WhiteBalanceMode.KELVIN && (
                <SteppedRulerSlider
                  label="Color Temp"
                  value={params.wbKelvin}
                  min={2500}
                  max={10000}
                  step={100}
                  defaultValue={5500}
                  formatValue={(v) => `${Math.round(v)}K`}
                  onPreview={(v) => previewPatch({ wbKelvin: v })}
                  onCommit={(v) => commitPatch({ wbKelvin: v })}
                />
              )}
              <WbShiftPad
                red={params.wbShiftRed}
                blue={params.wbShiftBlue}
                onChange={(wbShiftRed, wbShiftBlue) =>
                  commitPatch({ wbShiftRed, wbShiftBlue })
                }
              />
              <SteppedRulerSlider
                label="Clarity"
                value={params.clarity}
                min={-5}
                max={5}
                step={1}
                formatValue={formatSignedInt}
                onPreview={(v) => previewPatch({ clarity: v })}
                onCommit={(v) => commitPatch({ clarity: v })}
              />
              <SteppedRulerSlider
                label="Sharpness"
                value={params.sharpness}
                min={-4}
                max={4}
                step={1}
                formatValue={formatSignedInt}
                onPreview={(v) => previewPatch({ sharpness: v })}
                onCommit={(v) => commitPatch({ sharpness: v })}
              />
              <SteppedRulerSlider
                label="Noise Reduction"
                value={params.noiseReduction}
                min={-4}
                max={4}
                step={1}
                formatValue={formatSignedInt}
                onPreview={(v) => previewPatch({ noiseReduction: v })}
                onCommit={(v) => commitPatch({ noiseReduction: v })}
              />
              <SegmentedRow
                label="Grain Effect"
                value={params.grain}
                options={GRAIN_MODE_OPTIONS.map((o) => ({
                  value: o,
                  label: GRAIN_MODE_META[o].label,
                }))}
                onChange={(grain) => commitPatch({ grain })}
              />
              {params.grain !== 'OFF' && (
                <SegmentedRow
                  label="Grain Size"
                  value={params.grainSize}
                  options={GRAIN_SIZE_OPTIONS.map((o) => ({
                    value: o,
                    label: GRAIN_SIZE_META[o].label,
                  }))}
                  onChange={(grainSize) => commitPatch({ grainSize })}
                />
              )}
            </div>
          </div>
        )}
      </div>

      {/* 4. Persistent Film Simulation Canister Strip */}
      <div className="shrink-0 border-t border-[#262626] bg-black pb-3.5 pt-2.5">
        <FilmCanisterStrip
          selectedStock={session.filmStock}
          onSelect={handleSelectFilm}
          className="gap-1.5 px-3"
        />
      </div>

      {/* 5. Export & Save Recipe Bottom Sheet */}
      <BottomSheet
        open={exportSheetOpen}
        onClose={() => setExportSheetOpen(false)}
        title="Develop & Save"
      >
        <div className="flex flex-col gap-4">
          <button
            type="button"
            onClick={() => {
              setExportSheetOpen(false);
              void exportEditorFullRes(activeRecipe?.name ?? null);
            }}
            className="flex items-center justify-center gap-2 rounded-xl bg-white py-3.5 text-sm font-semibold text-black"
          >
            <Download className="h-4 w-4" />
            Export Full-Res JPEG
          </button>

          <div className="rounded-xl border border-[#262626] bg-[#121212] p-3.5">
            <p className="font-mono-tech mb-2.5 text-[11px] uppercase tracking-wider text-[#7A7A7A]">
              SAVE AS CUSTOM RECIPE
            </p>
            <input
              type="text"
              value={recipeName}
              onChange={(e) => setRecipeName(e.target.value)}
              placeholder="Recipe name..."
              className="mb-2.5 w-full rounded-lg border border-[#262626] bg-[#1A1A1A] px-3 py-2 text-xs text-white outline-none focus:border-white"
            />
            <label className="mb-3 flex items-center gap-2 text-xs text-[#B8B8B8]">
              <input
                type="checkbox"
                checked={includeExposure}
                onChange={(e) => setIncludeExposure(e.target.checked)}
                className="accent-white"
              />
              Include Exposure ({session.params.exposureEv.toFixed(1)} EV)
            </label>
            <div className="flex gap-2">
              {activeRecipe && (
                <button
                  type="button"
                  onClick={async () => {
                    await saveOrUpdateRecipe({
                      name: recipeName,
                      includeExposure,
                      updateRecipeId: activeRecipe.id,
                    });
                    setExportSheetOpen(false);
                  }}
                  className="flex-1 rounded-lg border border-[#2A2A2A] bg-[#1A1A1A] py-2.5 text-xs font-semibold text-white"
                >
                  Update Recipe
                </button>
              )}
              <button
                type="button"
                onClick={async () => {
                  await saveOrUpdateRecipe({
                    name: recipeName,
                    includeExposure,
                  });
                  setExportSheetOpen(false);
                }}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/20 bg-white/10 py-2.5 text-xs font-semibold text-white"
              >
                <BookmarkPlus className="h-3.5 w-3.5" />
                Save New
              </button>
            </div>
          </div>
        </div>
      </BottomSheet>

      {/* 6. Import Source Picker Bottom Sheet */}
      <BottomSheet
        open={importSheetOpen}
        onClose={() => setImportSheetOpen(false)}
        title="Chọn nguồn import"
      >
        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            onClick={() => {
              setImportSheetOpen(false);
              fileInputRef.current?.click();
            }}
            className="flex items-center justify-between rounded-2xl bg-white px-4 py-4 text-black active:opacity-90"
          >
            <div className="flex items-center gap-3">
              <FolderOpen className="h-5 w-5" />
              <span className="text-[15px] font-semibold">Từ thiết bị</span>
            </div>
            <span className="font-mono-tech text-[11px] font-medium text-black/80">
              RAF · DNG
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
            className="flex items-center justify-between rounded-2xl border border-[#262626] bg-[#1A1A1A] px-4 py-4 text-white active:opacity-85"
          >
            <div className="flex items-center gap-3">
              <HardDrive className="h-5 w-5" />
              <span className="text-[15px] font-semibold">
                Import từ Google Drive
              </span>
            </div>
            <span className="font-mono-tech text-[11px] text-white/70">
              PICKER
            </span>
          </button>
        </div>
      </BottomSheet>
    </div>
  );
}
