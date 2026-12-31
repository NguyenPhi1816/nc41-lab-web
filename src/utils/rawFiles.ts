export const JPEG_FILE_EXTENSIONS = ['jpg', 'jpeg'] as const;

export const RAW_FILE_EXTENSIONS = [
  'jpg',
  'jpeg',
  'raf',
  'dng',
  'arw',
  'cr2',
  'cr3',
  'crw',
  'nef',
  'nrw',
  'orf',
  'rw2',
  'pef',
  'srw',
  'raw',
  '3fr',
  'iiq',
  'x3f',
  'gpr',
  'sr2',
  'srf',
  'kdc',
  'dcr',
  'mrw',
  'erf',
  'mef',
  'mos',
  'rwz',
] as const;

const JPEG_FILE_EXTENSION_SET: ReadonlySet<string> = new Set(
  JPEG_FILE_EXTENSIONS
);

const RAW_FILE_EXTENSION_SET: ReadonlySet<string> = new Set(
  RAW_FILE_EXTENSIONS
);

export const RAW_FILE_ACCEPT = RAW_FILE_EXTENSIONS.map(
  (ext) => `.${ext}`
).join(',');

export const RAW_UNSUPPORTED_MESSAGE =
  'Chỉ hỗ trợ tệp ảnh RAW và JPEG (.JPG, .JPEG, .RAF, .DNG, .CR2, .CR3, .NEF, .ARW, .ORF, .RW2...).';

export function getFileExtension(fileName?: string | null): string {
  if (!fileName) return '';
  const trimmed = fileName.trim();
  const idx = trimmed.lastIndexOf('.');
  if (idx <= 0 || idx === trimmed.length - 1) return '';
  return trimmed.slice(idx + 1).toLowerCase();
}

export function isJpegFileName(fileName?: string | null): boolean {
  const ext = getFileExtension(fileName);
  return ext.length > 0 && JPEG_FILE_EXTENSION_SET.has(ext);
}

export function isRawFileName(fileName?: string | null): boolean {
  const ext = getFileExtension(fileName);
  return ext.length > 0 && RAW_FILE_EXTENSION_SET.has(ext);
}
