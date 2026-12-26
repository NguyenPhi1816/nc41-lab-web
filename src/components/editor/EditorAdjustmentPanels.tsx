import {
  FlipHorizontal2,
  FlipVertical2,
  RotateCcw,
  RotateCw,
  Wand2,
} from 'lucide-react';
import { useState } from 'react';

import { getHslModifiedCount, type EditorToolTab } from './editorToolUtils';
import { LightroomSlider } from './LightroomSlider';
import {
  CROP_ASPECT_OPTIONS,
  CropAspectRatio,
  HslColorBand,
  ORDERED_HSL_BANDS,
  computeCropRectForAspect,
  type HslChannelAdjustment,
  type LightroomAdjustments,
} from '@/types/film';
import { formatSignedInt } from '@/utils/formatters';

interface EditorAdjustmentPanelsProps {
  tool: Exclude<EditorToolTab, 'PRESETS' | 'SUBJECT' | 'REMOVE'>;
  lr: LightroomAdjustments;
  hasImage: boolean;
  imageWidth?: number;
  imageHeight?: number;
  onPreviewLr: (patch: Partial<LightroomAdjustments>) => void;
  onCommitLr: (patch: Partial<LightroomAdjustments>) => void;
  onAutoLight: () => void;
}

function formatLightroomEv(ev: number): string {
  const clean = Math.abs(ev) < 0.01 ? 0 : ev;
  const sign = clean > 0 ? '+' : clean < 0 ? '-' : '';
  return `${sign}${Math.abs(clean).toFixed(2)}`;
}

function formatDegrees(deg: number): string {
  const clean = Math.abs(deg) < 0.05 ? 0 : deg;
  const sign = clean > 0 ? '+' : clean < 0 ? '-' : '';
  return `${sign}${Math.abs(clean).toFixed(1)}°`;
}

export function EditorAdjustmentPanels({
  tool,
  lr,
  hasImage,
  imageWidth = 3,
  imageHeight = 2,
  onPreviewLr,
  onCommitLr,
  onAutoLight,
}: EditorAdjustmentPanelsProps) {
  const [colorMixOpen, setColorMixOpen] = useState(false);
  const [activeHslBand, setActiveHslBand] = useState<HslColorBand>(
    HslColorBand.RED
  );

  // =========================================================================
  // 1. LIGHT (Ánh sáng)
  // =========================================================================
  if (tool === 'LIGHT') {
    return (
      <div className="flex flex-col gap-1">
        <div className="mb-0.5 flex justify-end">
          <button
            type="button"
            disabled={!hasImage}
            onClick={onAutoLight}
            className="flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.07] px-3 py-1 text-xs font-medium text-white transition-all hover:bg-white/[0.12] active:scale-95 disabled:opacity-40"
          >
            <Wand2 className="h-3.5 w-3.5 text-[#E5A93C]" />
            <span>Tự động</span>
          </button>
        </div>

        <LightroomSlider
          label="Phơi sáng"
          value={lr.exposure}
          min={-5}
          max={5}
          step={0.05}
          defaultValue={0}
          formatValue={formatLightroomEv}
          onPreview={(exposure) => onPreviewLr({ exposure })}
          onCommit={(exposure) => onCommitLr({ exposure })}
        />
        <LightroomSlider
          label="Tương phản"
          value={lr.contrast}
          min={-100}
          max={100}
          step={1}
          defaultValue={0}
          formatValue={(v) => formatSignedInt(Math.round(v))}
          onPreview={(contrast) => onPreviewLr({ contrast })}
          onCommit={(contrast) => onCommitLr({ contrast })}
        />
        <LightroomSlider
          label="Vùng sáng"
          value={lr.highlights}
          min={-100}
          max={100}
          step={1}
          defaultValue={0}
          formatValue={(v) => formatSignedInt(Math.round(v))}
          onPreview={(highlights) => onPreviewLr({ highlights })}
          onCommit={(highlights) => onCommitLr({ highlights })}
        />
        <LightroomSlider
          label="Vùng tối"
          value={lr.shadows}
          min={-100}
          max={100}
          step={1}
          defaultValue={0}
          formatValue={(v) => formatSignedInt(Math.round(v))}
          onPreview={(shadows) => onPreviewLr({ shadows })}
          onCommit={(shadows) => onCommitLr({ shadows })}
        />
        <LightroomSlider
          label="Điểm trắng"
          value={lr.whites}
          min={-100}
          max={100}
          step={1}
          defaultValue={0}
          formatValue={(v) => formatSignedInt(Math.round(v))}
          onPreview={(whites) => onPreviewLr({ whites })}
          onCommit={(whites) => onCommitLr({ whites })}
        />
        <LightroomSlider
          label="Điểm đen"
          value={lr.blacks}
          min={-100}
          max={100}
          step={1}
          defaultValue={0}
          formatValue={(v) => formatSignedInt(Math.round(v))}
          onPreview={(blacks) => onPreviewLr({ blacks })}
          onCommit={(blacks) => onCommitLr({ blacks })}
        />
      </div>
    );
  }

  // =========================================================================
  // 2. COLOR (Màu sắc + B&W + HSL)
  // =========================================================================
  if (tool === 'COLOR') {
    const hslModCount = getHslModifiedCount(lr);
    const activeBandMeta =
      ORDERED_HSL_BANDS.find((b) => b.id === activeHslBand) ??
      ORDERED_HSL_BANDS[0];
    const activeChannel = lr.hsl[activeHslBand] ?? { hue: 0, sat: 0, lum: 0 };
    const bandModified =
      Math.abs(activeChannel.hue) > 0.5 ||
      Math.abs(activeChannel.sat) > 0.5 ||
      Math.abs(activeChannel.lum) > 0.5;

    const patchHslBand = (
      mode: 'preview' | 'commit',
      patch: Partial<HslChannelAdjustment>
    ) => {
      const nextHsl = {
        ...lr.hsl,
        [activeHslBand]: {
          ...activeChannel,
          ...patch,
        },
      };
      if (mode === 'preview') {
        onPreviewLr({ hsl: nextHsl });
      } else {
        onCommitLr({ hsl: nextHsl });
      }
    };

    return (
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center rounded-full bg-white/[0.06] p-0.5">
            <button
              type="button"
              onClick={() => setColorMixOpen(false)}
              className={`rounded-full px-3 py-1 text-xs transition-all active:scale-95 ${
                !colorMixOpen
                  ? 'bg-white font-semibold text-black shadow-sm'
                  : 'text-[#9A9A9A] hover:text-white'
              }`}
            >
              Cơ bản
            </button>
            <button
              type="button"
              onClick={() => setColorMixOpen(true)}
              className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-xs transition-all active:scale-95 ${
                colorMixOpen
                  ? 'bg-white font-semibold text-black shadow-sm'
                  : 'text-[#9A9A9A] hover:text-white'
              }`}
            >
              <span>HSL</span>
              {hslModCount > 0 && (
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    colorMixOpen ? 'bg-black' : 'bg-[#E5A93C]'
                  }`}
                  aria-hidden="true"
                />
              )}
            </button>
          </div>

          <button
            type="button"
            onClick={() => onCommitLr({ bw: !lr.bw })}
            className={`rounded-full px-3 py-1 text-xs transition-all active:scale-95 ${
              lr.bw
                ? 'bg-white font-semibold text-black shadow-sm'
                : 'bg-white/[0.07] font-medium text-[#A3A3A3] hover:text-white'
            }`}
          >
            B&amp;W
          </button>
        </div>

        {colorMixOpen ? (
          <div className="flex flex-col gap-1.5">
            <div className="grid grid-cols-8 rounded-2xl bg-white/[0.04] px-1.5 py-2">
              {ORDERED_HSL_BANDS.map((band) => {
                const ch = lr.hsl[band.id];
                const edited =
                  ch &&
                  (Math.abs(ch.hue) > 0.5 ||
                    Math.abs(ch.sat) > 0.5 ||
                    Math.abs(ch.lum) > 0.5);
                const selected = activeHslBand === band.id;
                return (
                  <button
                    key={band.id}
                    type="button"
                    onClick={() => setActiveHslBand(band.id)}
                    className="flex flex-col items-center gap-1.5 py-0.5 transition-transform active:scale-90"
                    aria-label={band.label}
                  >
                    <span
                      className={`h-6 w-6 rounded-full transition-all ${
                        selected
                          ? 'scale-110 ring-2 ring-white ring-offset-2 ring-offset-[#161616]'
                          : 'opacity-80 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: band.swatch }}
                    />
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        edited ? 'bg-[#E5A93C]' : 'bg-transparent'
                      }`}
                    />
                  </button>
                );
              })}
            </div>

            {bandModified && (
              <div className="flex items-center justify-between px-0.5">
                <span className="text-xs font-medium text-[#A3A3A3]">
                  {activeBandMeta.label}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    patchHslBand('commit', { hue: 0, sat: 0, lum: 0 })
                  }
                  className="flex items-center gap-1 rounded-full px-2 py-0.5 text-xs text-[#9A9A9A] transition-colors hover:text-white active:scale-95"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Đặt lại màu này</span>
                </button>
              </div>
            )}

            <LightroomSlider
              label="Sắc độ"
              value={activeChannel.hue}
              min={-100}
              max={100}
              step={1}
              defaultValue={0}
              formatValue={(v) => formatSignedInt(Math.round(v))}
              onPreview={(hue) => patchHslBand('preview', { hue })}
              onCommit={(hue) => patchHslBand('commit', { hue })}
            />
            <LightroomSlider
              label="Độ bão hòa"
              value={activeChannel.sat}
              min={-100}
              max={100}
              step={1}
              defaultValue={0}
              formatValue={(v) => formatSignedInt(Math.round(v))}
              onPreview={(sat) => patchHslBand('preview', { sat })}
              onCommit={(sat) => patchHslBand('commit', { sat })}
            />
            <LightroomSlider
              label="Độ sáng"
              value={activeChannel.lum}
              min={-100}
              max={100}
              step={1}
              defaultValue={0}
              formatValue={(v) => formatSignedInt(Math.round(v))}
              onPreview={(lum) => patchHslBand('preview', { lum })}
              onCommit={(lum) => patchHslBand('commit', { lum })}
            />
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            <LightroomSlider
              label="Nhiệt độ"
              value={lr.temp}
              min={-100}
              max={100}
              step={1}
              defaultValue={0}
              gradient="linear-gradient(90deg, #3B82F6 0%, #93C5FD 32%, #E5E7EB 50%, #FCD34D 72%, #F97316 100%)"
              formatValue={(v) => formatSignedInt(Math.round(v))}
              onPreview={(temp) => onPreviewLr({ temp })}
              onCommit={(temp) => onCommitLr({ temp })}
            />
            <LightroomSlider
              label="Sắc thái"
              value={lr.tint}
              min={-100}
              max={100}
              step={1}
              defaultValue={0}
              gradient="linear-gradient(90deg, #22C55E 0%, #86EFAC 32%, #E5E7EB 50%, #F0ABFC 72%, #EC4899 100%)"
              formatValue={(v) => formatSignedInt(Math.round(v))}
              onPreview={(tint) => onPreviewLr({ tint })}
              onCommit={(tint) => onCommitLr({ tint })}
            />
            <LightroomSlider
              label="Độ rực rỡ"
              value={lr.vibrance}
              min={-100}
              max={100}
              step={1}
              defaultValue={0}
              formatValue={(v) => formatSignedInt(Math.round(v))}
              onPreview={(vibrance) => onPreviewLr({ vibrance })}
              onCommit={(vibrance) => onCommitLr({ vibrance })}
            />
            <LightroomSlider
              label="Độ bão hòa"
              value={lr.saturation}
              min={-100}
              max={100}
              step={1}
              defaultValue={0}
              formatValue={(v) => formatSignedInt(Math.round(v))}
              onPreview={(saturation) => onPreviewLr({ saturation })}
              onCommit={(saturation) => onCommitLr({ saturation })}
            />
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // 3. EFFECTS (Hiệu ứng)
  // =========================================================================
  if (tool === 'EFFECTS') {
    return (
      <div className="flex flex-col gap-1">
        <LightroomSlider
          label="Kết cấu"
          value={lr.texture}
          min={-100}
          max={100}
          step={1}
          defaultValue={0}
          formatValue={(v) => formatSignedInt(Math.round(v))}
          onPreview={(texture) => onPreviewLr({ texture })}
          onCommit={(texture) => onCommitLr({ texture })}
        />
        <LightroomSlider
          label="Độ trong"
          value={lr.clarity}
          min={-100}
          max={100}
          step={1}
          defaultValue={0}
          formatValue={(v) => formatSignedInt(Math.round(v))}
          onPreview={(clarity) => onPreviewLr({ clarity })}
          onCommit={(clarity) => onCommitLr({ clarity })}
        />
        <LightroomSlider
          label="Khử sương mù"
          value={lr.dehaze}
          min={-100}
          max={100}
          step={1}
          defaultValue={0}
          formatValue={(v) => formatSignedInt(Math.round(v))}
          onPreview={(dehaze) => onPreviewLr({ dehaze })}
          onCommit={(dehaze) => onCommitLr({ dehaze })}
        />
        <LightroomSlider
          label="Tối góc"
          value={lr.vignette}
          min={-100}
          max={100}
          step={1}
          defaultValue={0}
          formatValue={(v) => formatSignedInt(Math.round(v))}
          onPreview={(vignette) => onPreviewLr({ vignette })}
          onCommit={(vignette) => onCommitLr({ vignette })}
        />
        <LightroomSlider
          label="Ánh mờ"
          value={lr.fade}
          min={0}
          max={100}
          step={1}
          defaultValue={0}
          formatValue={(v) => `${Math.round(v)}`}
          onPreview={(fade) => onPreviewLr({ fade })}
          onCommit={(fade) => onCommitLr({ fade })}
        />
        <LightroomSlider
          label="Hạt nhiễu"
          value={lr.grain}
          min={0}
          max={100}
          step={1}
          defaultValue={0}
          formatValue={(v) => `${Math.round(v)}`}
          onPreview={(grain) => onPreviewLr({ grain })}
          onCommit={(grain) => onCommitLr({ grain })}
        />
        {lr.grain > 0 && (
          <LightroomSlider
            label="Kích thước hạt"
            value={lr.grainSize}
            min={0}
            max={100}
            step={1}
            defaultValue={35}
            formatValue={(v) => `${Math.round(v)}`}
            onPreview={(grainSize) => onPreviewLr({ grainSize })}
            onCommit={(grainSize) => onCommitLr({ grainSize })}
          />
        )}
      </div>
    );
  }

  // =========================================================================
  // 4. DETAIL (Chi tiết)
  // =========================================================================
  if (tool === 'DETAIL') {
    return (
      <div className="flex flex-col gap-1">
        <LightroomSlider
          label="Làm nét"
          value={lr.sharpening}
          min={0}
          max={150}
          step={1}
          defaultValue={0}
          formatValue={(v) => `${Math.round(v)}`}
          onPreview={(sharpening) => onPreviewLr({ sharpening })}
          onCommit={(sharpening) => onCommitLr({ sharpening })}
        />
        <LightroomSlider
          label="Giảm nhiễu"
          value={lr.noiseReduction}
          min={0}
          max={100}
          step={1}
          defaultValue={0}
          formatValue={(v) => `${Math.round(v)}`}
          onPreview={(noiseReduction) => onPreviewLr({ noiseReduction })}
          onCommit={(noiseReduction) => onCommitLr({ noiseReduction })}
        />
        <LightroomSlider
          label="Giảm nhiễu màu"
          value={lr.colorNoiseReduction}
          min={0}
          max={100}
          step={1}
          defaultValue={0}
          formatValue={(v) => `${Math.round(v)}`}
          onPreview={(colorNoiseReduction) =>
            onPreviewLr({ colorNoiseReduction })
          }
          onCommit={(colorNoiseReduction) =>
            onCommitLr({ colorNoiseReduction })
          }
        />
      </div>
    );
  }

  // =========================================================================
  // 5. CROP & STRAIGHTEN (Cắt & Xoay)
  // =========================================================================
  const currentRotation = (((lr.rotation ?? 0) % 360) + 360) % 360;
  const currentAspect = lr.cropAspect ?? CropAspectRatio.ORIGINAL;
  const rotCode = Math.round(currentRotation / 90) % 4;
  const isRotated90 = rotCode === 1 || rotCode === 3;
  const safeImgW = Math.max(1, imageWidth);
  const safeImgH = Math.max(1, imageHeight);
  const orientedW = isRotated90 ? safeImgH : safeImgW;
  const orientedH = isRotated90 ? safeImgW : safeImgH;

  const handleSelectAspect = (aspect: CropAspectRatio) => {
    const nextRect = computeCropRectForAspect(orientedW, orientedH, aspect, {
      cropX: lr.cropX ?? 0,
      cropY: lr.cropY ?? 0,
      cropW: lr.cropW ?? 1,
      cropH: lr.cropH ?? 1,
    });
    onCommitLr({ cropAspect: aspect, ...nextRect });
  };

  const handleRotate90 = (deltaDeg: number) => {
    const nextRot = (currentRotation + deltaDeg) % 360;
    const nextRotCode = Math.round(nextRot / 90) % 4;
    const nextRotated90 = nextRotCode === 1 || nextRotCode === 3;
    const nextOrientedW = nextRotated90 ? safeImgH : safeImgW;
    const nextOrientedH = nextRotated90 ? safeImgW : safeImgH;
    const nextRect = computeCropRectForAspect(
      nextOrientedW,
      nextOrientedH,
      currentAspect
    );
    onCommitLr({ rotation: nextRot, ...nextRect });
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="no-scrollbar flex snap-x snap-mandatory gap-1.5 overflow-x-auto py-0.5">
        {CROP_ASPECT_OPTIONS.map((opt) => {
          const active = currentAspect === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => handleSelectAspect(opt.value)}
              className={`font-mono-tech min-w-[50px] shrink-0 snap-start rounded-full px-3 py-1.5 text-xs transition-all active:scale-95 ${
                active
                  ? 'bg-white font-semibold text-black shadow-sm'
                  : 'bg-white/[0.07] text-[#A3A3A3] hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      <LightroomSlider
        compact
        label="Xoay góc"
        value={lr.straighten}
        min={-45}
        max={45}
        step={0.5}
        defaultValue={0}
        formatValue={formatDegrees}
        onPreview={(straighten) => onPreviewLr({ straighten })}
        onCommit={(straighten) => onCommitLr({ straighten })}
      />

      <div className="grid grid-cols-4 gap-2">
        <button
          type="button"
          onClick={() => handleRotate90(270)}
          className="flex h-10 items-center justify-center rounded-2xl bg-white/[0.07] text-[#E5E5E5] transition-all hover:bg-white/[0.12] active:scale-95"
          aria-label="Xoay trái 90 độ"
          title="Xoay trái 90°"
        >
          <RotateCcw className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={() => handleRotate90(90)}
          className="flex h-10 items-center justify-center rounded-2xl bg-white/[0.07] text-[#E5E5E5] transition-all hover:bg-white/[0.12] active:scale-95"
          aria-label="Xoay phải 90 độ"
          title="Xoay phải 90°"
        >
          <RotateCw className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={() => onCommitLr({ flipH: !lr.flipH })}
          className={`flex h-10 items-center justify-center rounded-2xl transition-all active:scale-95 ${
            lr.flipH
              ? 'bg-white text-black shadow-sm'
              : 'bg-white/[0.07] text-[#E5E5E5] hover:bg-white/[0.12]'
          }`}
          aria-label="Lật ngang"
          title="Lật ngang"
        >
          <FlipHorizontal2 className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={() => onCommitLr({ flipV: !lr.flipV })}
          className={`flex h-10 items-center justify-center rounded-2xl transition-all active:scale-95 ${
            lr.flipV
              ? 'bg-white text-black shadow-sm'
              : 'bg-white/[0.07] text-[#E5E5E5] hover:bg-white/[0.12]'
          }`}
          aria-label="Lật dọc"
          title="Lật dọc"
        >
          <FlipVertical2 className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
