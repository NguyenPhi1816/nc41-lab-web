const GAPI_SCRIPT_SRC = 'https://apis.google.com/js/api.js';

export interface PickedDriveFile {
  id: string;
  name: string;
  mimeType?: string;
  sizeBytes?: number;
}

interface GooglePickerDocument {
  id?: string;
  name?: string;
  mimeType?: string;
  sizeBytes?: number;
}

interface GooglePickerResponseData {
  action?: string;
  docs?: GooglePickerDocument[];
  [key: string]: unknown;
}

interface GooglePickerDocsView {
  setIncludeFolders: (include: boolean) => GooglePickerDocsView;
  setSelectFolderEnabled?: (enabled: boolean) => GooglePickerDocsView;
}

interface GooglePickerInstance {
  setVisible: (visible: boolean) => void;
}

interface GooglePickerBuilderInstance {
  setAppId: (appId: string) => GooglePickerBuilderInstance;
  setOAuthToken: (token: string) => GooglePickerBuilderInstance;
  setOrigin: (origin: string) => GooglePickerBuilderInstance;
  enableFeature: (feature: string) => GooglePickerBuilderInstance;
  addView: (view: unknown) => GooglePickerBuilderInstance;
  setCallback: (
    callback: (data: GooglePickerResponseData) => void
  ) => GooglePickerBuilderInstance;
  setLocale?: (locale: string) => GooglePickerBuilderInstance;
  setTitle?: (title: string) => GooglePickerBuilderInstance;
  build: () => GooglePickerInstance;
}

interface GooglePickerNamespace {
  PickerBuilder: new () => GooglePickerBuilderInstance;
  DocsView: new (viewId?: string) => GooglePickerDocsView;
  ViewId: {
    DOCS_IMAGES: string;
    DOCS: string;
  };
  Feature: {
    MULTISELECT_ENABLED: string;
  };
  Action: {
    PICKED: string;
    CANCEL: string;
  };
  Response: {
    ACTION: string;
    DOCUMENTS: string;
  };
}

interface GapiNamespace {
  load: (
    libraries: string,
    options:
      | (() => void)
      | {
          callback: () => void;
          onerror?: () => void;
          timeout?: number;
          ontimeout?: () => void;
        }
  ) => void;
}

declare global {
  interface Window {
    gapi?: GapiNamespace;
  }
}

function getGooglePickerNamespace(): GooglePickerNamespace | undefined {
  if (typeof window === 'undefined') return undefined;
  const googleObj = window.google as
    | (Window['google'] & { picker?: GooglePickerNamespace })
    | undefined;
  return googleObj?.picker;
}

let gapiScriptPromise: Promise<void> | null = null;
let pickerModulePromise: Promise<GooglePickerNamespace> | null = null;

function loadGapiScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(
      new Error('Google Picker chỉ khả dụng trên trình duyệt.')
    );
  }
  if (window.gapi?.load) {
    return Promise.resolve();
  }
  if (gapiScriptPromise) {
    return gapiScriptPromise;
  }

  gapiScriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${GAPI_SCRIPT_SRC}"]`
    );
    if (existing) {
      if (window.gapi?.load) {
        resolve();
        return;
      }
      existing.addEventListener(
        'load',
        () => {
          if (window.gapi?.load) {
            resolve();
          } else {
            gapiScriptPromise = null;
            reject(new Error('Google API script đã tải nhưng gapi không khả dụng.'));
          }
        },
        { once: true }
      );
      existing.addEventListener(
        'error',
        () => {
          gapiScriptPromise = null;
          reject(new Error('Không thể tải Google API script cho Google Picker.'));
        },
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.src = GAPI_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => {
      if (window.gapi?.load) {
        resolve();
      } else {
        gapiScriptPromise = null;
        reject(new Error('Google API (gapi) không khả dụng.'));
      }
    };
    script.onerror = () => {
      gapiScriptPromise = null;
      reject(new Error('Không thể tải Google API script cho Google Picker.'));
    };
    document.head.appendChild(script);
  });

  return gapiScriptPromise;
}

export async function loadGooglePickerApi(): Promise<GooglePickerNamespace> {
  const existing = getGooglePickerNamespace();
  if (existing?.PickerBuilder) {
    return existing;
  }
  if (pickerModulePromise) {
    return pickerModulePromise;
  }

  pickerModulePromise = (async () => {
    await loadGapiScript();
    const gapi = window.gapi;
    if (!gapi?.load) {
      throw new Error('Google API (gapi) chưa sẵn sàng.');
    }

    return new Promise<GooglePickerNamespace>((resolve, reject) => {
      gapi.load('picker', {
        callback: () => {
          const picker = getGooglePickerNamespace();
          if (picker?.PickerBuilder) {
            resolve(picker);
          } else {
            pickerModulePromise = null;
            reject(new Error('Không thể khởi tạo module Google Picker.'));
          }
        },
        onerror: () => {
          pickerModulePromise = null;
          reject(new Error('Tải module Google Picker thất bại.'));
        },
        timeout: 15000,
        ontimeout: () => {
          pickerModulePromise = null;
          reject(new Error('Hết thời gian tải Google Picker. Vui lòng thử lại.'));
        },
      });
    });
  })();

  try {
    return await pickerModulePromise;
  } catch (err) {
    pickerModulePromise = null;
    throw err;
  }
}

function resolvePickerOrigin(): string {
  const ancestors = window.location.ancestorOrigins;
  if (ancestors && ancestors.length > 0) {
    const topAncestor = ancestors[ancestors.length - 1];
    if (topAncestor) {
      return topAncestor;
    }
  }
  return window.location.origin;
}

export async function openGoogleDrivePicker(options: {
  pickerAppId: string;
  accessToken: string;
}): Promise<PickedDriveFile[]> {
  const pickerAppId = options.pickerAppId.trim();
  const accessToken = options.accessToken.trim();

  if (!pickerAppId) {
    throw new Error('Backend chưa cấu hình pickerAppId cho Google Picker.');
  }
  if (!accessToken) {
    throw new Error('Thiếu Google access token để mở Google Picker.');
  }

  const pickerNs = await loadGooglePickerApi();
  const origin = resolvePickerOrigin();

  return new Promise<PickedDriveFile[]>((resolve, reject) => {
    try {
      const imagesView = new pickerNs.DocsView(
        pickerNs.ViewId.DOCS_IMAGES
      ).setIncludeFolders(true);

      const allFilesView = new pickerNs.DocsView(
        pickerNs.ViewId.DOCS
      ).setIncludeFolders(true);

      const builder = new pickerNs.PickerBuilder()
        .setAppId(pickerAppId)
        .setOAuthToken(accessToken)
        .setOrigin(origin)
        .enableFeature(pickerNs.Feature.MULTISELECT_ENABLED)
        .addView(imagesView)
        .addView(allFilesView);

      if (typeof builder.setLocale === 'function') {
        builder.setLocale('vi');
      }
      if (typeof builder.setTitle === 'function') {
        builder.setTitle('Chọn ảnh từ Google Drive');
      }

      let settled = false;
      builder.setCallback((data: GooglePickerResponseData) => {
        const action =
          (data[pickerNs.Response.ACTION] as string | undefined) ?? data.action;

        if (action === pickerNs.Action.PICKED) {
          if (settled) return;
          settled = true;
          const rawDocs =
            (data[pickerNs.Response.DOCUMENTS] as
              | GooglePickerDocument[]
              | undefined) ??
            data.docs ??
            [];
          const files: PickedDriveFile[] = rawDocs
            .filter((doc): doc is GooglePickerDocument & { id: string } =>
              Boolean(doc && typeof doc.id === 'string' && doc.id.length > 0)
            )
            .map((doc) => ({
              id: doc.id,
              name:
                typeof doc.name === 'string' && doc.name.trim().length > 0
                  ? doc.name.trim()
                  : `drive_${doc.id}`,
              mimeType:
                typeof doc.mimeType === 'string' ? doc.mimeType : undefined,
              sizeBytes:
                typeof doc.sizeBytes === 'number' &&
                Number.isFinite(doc.sizeBytes)
                  ? doc.sizeBytes
                  : undefined,
            }));
          resolve(files);
          return;
        }

        if (action === pickerNs.Action.CANCEL) {
          if (settled) return;
          settled = true;
          resolve([]);
        }
      });

      const picker = builder.build();
      picker.setVisible(true);
    } catch (err) {
      reject(
        err instanceof Error
          ? err
          : new Error('Không thể mở cửa sổ Google Picker.')
      );
    }
  });
}
