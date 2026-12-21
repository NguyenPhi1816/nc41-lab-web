export function buildExportFilename(
  displayName: string,
  label?: string | null
): string {
  const base = displayName.replace(/\.[^/.]+$/, '') || 'nc41_photo';
  const safeLabel = (label ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return safeLabel ? `${base}_${safeLabel}.jpg` : `${base}_NC41.jpg`;
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export async function shareOrDownloadFiles(
  files: File[],
  title = 'NC41 Lab'
): Promise<'shared' | 'downloaded'> {
  if (
    files.length > 0 &&
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files })
  ) {
    try {
      await navigator.share({ files, title });
      return 'shared';
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return 'shared';
      }
    }
  }

  for (const file of files) {
    downloadBlob(file, file.name);
  }
  return 'downloaded';
}
