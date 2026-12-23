import {
  CheckCircle2,
  FolderOpen,
  ImagePlus,
  Loader2,
  Play,
  Square,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { rawDecoderClient } from '@/engine/rawDecoderClient';
import type { DecodedRawBuffer } from '@/engine/rawDecoder.types';
import { BatchWebGLPreviewSession } from '@/engine/webglBatchPreviewRenderer';
import { Select } from '@/components/Select';
import { adminApiClient } from '@/services/adminApiClient';
import { ApiError } from '@/services/nc41ApiClient';
import type { AdminCommunityRecipe } from '@/types/api';
import { FILM_STOCK_META } from '@/types/film';
import {
  isRawFileName,
  RAW_FILE_ACCEPT,
  RAW_UNSUPPORTED_MESSAGE,
} from '@/utils/rawFiles';

interface AdminBatchPreviewModalProps {
  open: boolean;
  onClose: () => void;
  onCompleted: (uploadedCount: number) => void;
  onAuthExpired: () => void;
}

export function AdminBatchPreviewModal({
  open,
  onClose,
  onCompleted,
  onAuthExpired,
}: AdminBatchPreviewModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cancelRequestedRef = useRef(false);

  const [selectedFileName, setSelectedFileName] = useState<string | null>(null);
  const [decodingFile, setDecodingFile] = useState(false);
  const [decodedBuffer, setDecodedBuffer] = useState<DecodedRawBuffer | null>(
    null
  );
  const [sourceThumbUrl, setSourceThumbUrl] = useState<string | null>(null);
  const [livePreviewUrl, setLivePreviewUrl] = useState<string | null>(null);

  const [overwriteExisting, setOverwriteExisting] = useState(false);
  const [maxEdge, setMaxEdge] = useState<2048 | 1280>(2048);

  const [running, setRunning] = useState(false);
  const [finished, setFinished] = useState(false);
  const [statusText, setStatusText] = useState<string | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  const [progress, setProgress] = useState({
    current: 0,
    total: 0,
    uploaded: 0,
    failed: 0,
    currentRecipeName: '',
    currentStockName: '',
  });

  useEffect(() => {
    return () => {
      if (sourceThumbUrl) URL.revokeObjectURL(sourceThumbUrl);
    };
  }, [sourceThumbUrl]);

  useEffect(() => {
    return () => {
      if (livePreviewUrl) URL.revokeObjectURL(livePreviewUrl);
    };
  }, [livePreviewUrl]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !running && !decodingFile) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, running, decodingFile, onClose]);

  if (!open || typeof document === 'undefined') return null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!isRawFileName(file.name)) {
      setDecodedBuffer(null);
      setSelectedFileName(null);
      setStatusText(null);
      setErrorText(RAW_UNSUPPORTED_MESSAGE);
      return;
    }

    setDecodingFile(true);
    setErrorText(null);
    setStatusText(`Đang giải mã ${file.name}...`);
    setFinished(false);

    try {
      const decoded = await rawDecoderClient.decodeFile(file, file.name, true);
      setDecodedBuffer(decoded);
      setSelectedFileName(file.name);

      // Render 1 quick neutral sample thumbnail for visual confirmation
      const previewSession = new BatchWebGLPreviewSession(decoded, 400, 360);
      try {
        const neutralBlob = await previewSession.renderRecipeBlob(
          {
            id: 'neutral',
            slug: 'neutral',
            name: file.name,
            summary: null,
            source: 'COMMUNITY',
            sourceName: 'NC41',
            sourceUrl: null,
            authorName: 'Admin',
            submittedByUserId: null,
            sensor: null,
            cameraModel: null,
            lighting: null,
            tags: [],
            featured: false,
            saveCount: 0,
            sourceLikesCount: 0,
            filmStock: 'PROVIA',
            includeExposure: false,
            exposureEv: 0,
            dynamicRange: 'DR100',
            highlightTone: 0,
            shadowTone: 0,
            color: 0,
            colorChromeEffect: 'OFF',
            colorChromeBlue: 'OFF',
            wbMode: 'AUTO',
            wbKelvin: 5500,
            wbShiftRed: 0,
            wbShiftBlue: 0,
            clarity: 0,
            sharpness: 0,
            noiseReduction: 0,
            grain: 'OFF',
            grainSize: 'SMALL',
            sourceWbLabel: null,
            sourceDynamicRangeLabel: null,
            sourceExposureNote: null,
            sourceIsoNote: null,
            previewImageUrl: null,
            previewThumbUrl: null,
            createdAt: Date.now(),
          },
          0.86,
          true
        );
        const url = URL.createObjectURL(neutralBlob);
        setSourceThumbUrl(url);
      } finally {
        previewSession.dispose();
      }
      setStatusText(
        `Đã sẵn sàng (${decoded.width}×${decoded.height}px · ${decoded.info.exifSummary || file.name})`
      );
    } catch (err) {
      setDecodedBuffer(null);
      setSelectedFileName(null);
      setErrorText(
        err instanceof Error
          ? `Không thể đọc file ảnh: ${err.message}`
          : 'Không thể giải mã ảnh đã chọn.'
      );
      setStatusText(null);
    } finally {
      setDecodingFile(false);
    }
  };

  const fetchAllAdminRecipes = async (): Promise<AdminCommunityRecipe[]> => {
    const collected: AdminCommunityRecipe[] = [];
    let currentPage = 1;
    let totalPages = 1;

    do {
      const res = await adminApiClient.listCommunityRecipes({
        page: currentPage,
        limit: 100,
        sort: 'popular',
      });
      collected.push(...res.items);
      totalPages = res.meta.totalPages;
      currentPage += 1;
    } while (currentPage <= totalPages);

    return collected;
  };

  const handleStartBatch = async () => {
    if (!decodedBuffer || running || decodingFile) return;
    cancelRequestedRef.current = false;
    setRunning(true);
    setFinished(false);
    setErrorText(null);
    setStatusText('Đang tải danh sách tất cả công thức cộng đồng...');

    let session: BatchWebGLPreviewSession | null = null;
    let uploadedCount = 0;
    let failedCount = 0;

    try {
      const allRecipes = await fetchAllAdminRecipes();
      const targets = overwriteExisting
        ? allRecipes
        : allRecipes.filter((r) => !r.previewImageUrl || !r.previewThumbUrl);

      if (targets.length === 0) {
        setStatusText(
          'Tất cả công thức cộng đồng đều đã có đủ ảnh fullsize + thumbnail. Chọn "Ghi đè lại các công thức đã có ảnh" nếu muốn tạo lại.'
        );
        setFinished(true);
        setRunning(false);
        return;
      }

      session = new BatchWebGLPreviewSession(decodedBuffer, maxEdge, 360);
      setProgress({
        current: 0,
        total: targets.length,
        uploaded: 0,
        failed: 0,
        currentRecipeName: '',
        currentStockName: '',
      });

      for (let i = 0; i < targets.length; i++) {
        if (cancelRequestedRef.current) {
          setStatusText(
            `Đã dừng sau khi hoàn tất ${uploadedCount}/${targets.length} công thức.`
          );
          break;
        }

        const recipe = targets[i];
        const stockName = FILM_STOCK_META[recipe.filmStock].displayName;
        setProgress({
          current: i + 1,
          total: targets.length,
          uploaded: uploadedCount,
          failed: failedCount,
          currentRecipeName: recipe.name,
          currentStockName: stockName,
        });
        setStatusText(`Đang áp màu & lưu (${i + 1}/${targets.length}): ${recipe.name}`);

        try {
          const { fullBlob, thumbBlob } = await session.renderRecipeAssets(
            recipe,
            {
              fullQuality: 0.94,
              thumbQuality: 0.85,
            }
          );
          const nextPreviewUrl = URL.createObjectURL(thumbBlob);
          setLivePreviewUrl(nextPreviewUrl);

          await adminApiClient.uploadCommunityRecipePreview(
            recipe.id,
            fullBlob,
            thumbBlob,
            `${recipe.slug || recipe.id}.jpg`
          );
          uploadedCount += 1;
        } catch (err) {
          if (err instanceof ApiError && err.status === 401) {
            onAuthExpired();
            return;
          }
          failedCount += 1;
        }

        setProgress({
          current: i + 1,
          total: targets.length,
          uploaded: uploadedCount,
          failed: failedCount,
          currentRecipeName: recipe.name,
          currentStockName: stockName,
        });
      }

      if (!cancelRequestedRef.current) {
        setStatusText(
          `Hoàn tất! Đã tạo & lưu ${uploadedCount} ảnh preview vào thư mục public trên backend${failedCount > 0 ? ` (${failedCount} lỗi)` : ''}.`
        );
      }
      setFinished(true);
      onCompleted(uploadedCount);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onAuthExpired();
        return;
      }
      setErrorText(
        err instanceof Error
          ? err.message
          : 'Quá trình tạo ảnh preview gặp sự cố.'
      );
    } finally {
      session?.dispose();
      setRunning(false);
    }
  };

  const percent =
    progress.total > 0
      ? Math.round((progress.current / progress.total) * 100)
      : 0;

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-6 backdrop-blur-xs">
      <div
        className="absolute inset-0"
        onClick={() => {
          if (!running && !decodingFile) onClose();
        }}
        aria-hidden="true"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-label="Tạo ảnh Preview hàng loạt"
        className="relative z-10 flex w-full max-w-[640px] flex-col overflow-hidden rounded-2xl border border-[#2A2A2A] bg-[#111111] shadow-2xl"
      >
        <input
          ref={fileInputRef}
          type="file"
          accept={RAW_FILE_ACCEPT}
          className="hidden"
          onChange={handleFileChange}
        />

        {/* Header */}
        <div className="flex items-center justify-between gap-4 border-b border-[#222222] px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#2A2A2A] bg-[#181818] text-white">
              <ImagePlus className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-white">
                Tạo ảnh Preview hàng loạt
              </h2>
              <p className="text-xs text-[#8A8A8A]">
                Chọn 1 ảnh gốc RAW (.RAF, .DNG, .CR2, .CR3, .NEF, .ARW...) để áp
                lần lượt từng công thức và lưu vào thư mục public trên máy chủ
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={running || decodingFile}
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full border border-[#2A2A2A] bg-[#181818] text-[#B8B8B8] hover:text-white disabled:opacity-40"
            aria-label="Đóng"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex flex-col gap-4 p-6">
          {/* Source Image Picker + Live Preview */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <button
              type="button"
              disabled={running || decodingFile}
              onClick={() => fileInputRef.current?.click()}
              className="flex min-h-[160px] flex-col items-center justify-center gap-2 overflow-hidden rounded-xl border border-dashed border-[#303030] bg-[#0B0B0B] p-3 text-center transition-colors hover:border-white/50 disabled:opacity-60"
            >
              {decodingFile ? (
                <>
                  <Loader2 className="h-6 w-6 animate-spin text-white" />
                  <span className="text-xs text-[#B8B8B8]">
                    Đang giải mã ảnh gốc...
                  </span>
                </>
              ) : sourceThumbUrl ? (
                <div className="relative h-full w-full">
                  <img
                    src={sourceThumbUrl}
                    alt={selectedFileName ?? 'Ảnh gốc'}
                    className="h-36 w-full rounded-lg object-cover"
                  />
                  <span className="mt-2 block truncate font-mono-tech text-xs text-[#B8B8B8]">
                    {selectedFileName} (Bấm để đổi)
                  </span>
                </div>
              ) : (
                <>
                  <FolderOpen className="h-6 w-6 text-white" />
                  <span className="text-sm font-semibold text-white">
                    Chọn 1 ảnh mẫu (.RAF / JPG)
                  </span>
                  <span className="font-mono-tech text-xs text-[#7A7A7A]">
                    VD: D:\Fujifilm\DSCF0731.RAF
                  </span>
                </>
              )}
            </button>

            <div className="flex min-h-[160px] flex-col items-center justify-center gap-2 overflow-hidden rounded-xl border border-[#242424] bg-[#0B0B0B] p-3 text-center">
              {livePreviewUrl ? (
                <div className="w-full">
                  <img
                    src={livePreviewUrl}
                    alt={progress.currentRecipeName || 'Preview'}
                    className="h-36 w-full rounded-lg object-cover"
                  />
                  <span className="mt-2 block truncate text-xs font-medium text-white">
                    {progress.currentRecipeName || 'Preview vừa tạo'}
                  </span>
                </div>
              ) : (
                <span className="text-xs text-[#6E6E6E]">
                  Ảnh sau khi áp màu từng recipe sẽ hiển thị tại đây
                </span>
              )}
            </div>
          </div>

          {/* Options */}
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-[#222222] bg-[#151515] p-3.5 sm:grid-cols-2">
            <label className="flex cursor-pointer items-center gap-2.5 text-xs text-[#E5E5E5]">
              <input
                type="checkbox"
                disabled={running}
                checked={overwriteExisting}
                onChange={(e) => setOverwriteExisting(e.target.checked)}
                className="h-4 w-4 rounded border-[#3A3A3A] bg-black accent-white"
              />
              Ghi đè lại các công thức đã có ảnh
            </label>

            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="shrink-0 text-[#8A8A8A]">Chất lượng xuất ảnh</span>
              <Select
                size="sm"
                mono
                disabled={running}
                sheetTitle="Chất lượng xuất ảnh"
                className="w-auto min-w-[240px]"
                value={String(maxEdge)}
                onChange={(val) => setMaxEdge(Number(val) === 1280 ? 1280 : 2048)}
                options={[
                  {
                    value: '2048',
                    label: 'Fullsize 2048px + Thumb 360px (Giống Editor)',
                  },
                  {
                    value: '1280',
                    label: '1280px + Thumb 360px (Nhẹ hơn)',
                  },
                ]}
              />
            </div>
          </div>

          {/* Progress Bar */}
          {(running || finished) && progress.total > 0 && (
            <div className="flex flex-col gap-2 rounded-xl border border-[#242424] bg-[#151515] p-3.5">
              <div className="flex items-center justify-between text-xs">
                <span className="truncate font-medium text-white">
                  {progress.currentRecipeName
                    ? `${progress.currentRecipeName} (${progress.currentStockName})`
                    : 'Đang chuẩn bị...'}
                </span>
                <span className="font-mono-tech shrink-0 tabular-nums text-[#B8B8B8]">
                  {progress.current}/{progress.total} ({percent}%)
                </span>
              </div>

              <div className="h-2 w-full overflow-hidden rounded-full bg-[#242424]">
                <div
                  className="h-full rounded-full bg-white transition-all duration-150"
                  style={{ width: `${percent}%` }}
                />
              </div>

              <div className="flex items-center gap-4 font-mono-tech text-xs text-[#8A8A8A]">
                <span className="text-emerald-300">
                  Đã lưu: {progress.uploaded}
                </span>
                {progress.failed > 0 && (
                  <span className="text-[#FF8A8A]">
                    Lỗi: {progress.failed}
                  </span>
                )}
              </div>
            </div>
          )}

          {statusText && (
            <p className="flex items-center gap-2 text-xs text-[#B8B8B8]">
              {finished && !running && (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
              )}
              <span>{statusText}</span>
            </p>
          )}

          {errorText && (
            <div className="rounded-xl border border-[#D93F3F]/40 bg-[#D93F3F]/10 px-3.5 py-2.5 text-xs text-[#FF8A8A]">
              {errorText}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2.5 border-t border-[#222222] bg-[#111111] px-6 py-4">
          {running ? (
            <button
              type="button"
              onClick={() => {
                cancelRequestedRef.current = true;
              }}
              className="inline-flex items-center gap-2 rounded-xl border border-[#D93F3F]/40 bg-[#D93F3F]/15 px-4 py-2.5 text-xs font-semibold text-[#FF8A8A] hover:bg-[#D93F3F]/25"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              Dừng lại
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={decodingFile}
                onClick={onClose}
                className="rounded-xl border border-[#2A2A2A] bg-[#1A1A1A] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#222222] disabled:opacity-50"
              >
                Đóng
              </button>
              <button
                type="button"
                disabled={!decodedBuffer || decodingFile}
                onClick={() => void handleStartBatch()}
                className="inline-flex items-center gap-2 rounded-xl bg-white px-5 py-2.5 text-xs font-semibold text-black active:opacity-85 disabled:opacity-45"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                Áp màu & Lưu tất cả
              </button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
