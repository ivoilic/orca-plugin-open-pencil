import { type OrcaHost, type SaveAsOptions, getHost } from './host.ts';
import { createBannerText, createButton, showBanner } from './overlay.ts';

export type SaveFileResult = 'saved' | 'cancelled';

export const errorCode = (error: unknown): string | undefined =>
  typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
    ? error.code
    : undefined;

export const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const toSaveData = async (data: Uint8Array | Blob): Promise<ArrayBuffer> => {
  if (data instanceof Blob) return data.arrayBuffer();
  const buffer = new ArrayBuffer(data.byteLength);
  new Uint8Array(buffer).set(data);
  return buffer;
};

const offerRetry = (
  files: NonNullable<OrcaHost['files']>,
  options: SaveAsOptions,
  name: string,
): Promise<SaveFileResult> =>
  new Promise((resolve, reject) => {
    const retry = createButton(`Save ${name}`, () => {
      retry.disabled = true;
      files.saveAs(options).then(
        ({ status }) => {
          remove();
          resolve(status);
        },
        (error: unknown) => {
          if (errorCode(error) === 'not_permitted') {
            retry.disabled = false;
            return;
          }
          remove();
          reject(error);
        },
      );
    });
    retry.title = name;
    const dismiss = createButton(
      'Dismiss',
      () => {
        remove();
        resolve('cancelled');
      },
      false,
    );
    const remove = showBanner([retry, dismiss]);
  });

/** Offers `data` in Orca's save dialog, with a follow-up button when the click has expired. */
export const saveFile = async (
  data: Uint8Array | Blob,
  name: string,
  mimeType?: string,
): Promise<SaveFileResult> => {
  const files = getHost()?.files;
  if (!files) throw new Error('Saving files is unavailable in this Orca frame');
  const options: SaveAsOptions = { suggestedName: name, data: await toSaveData(data) };
  if (mimeType) options.mimeType = mimeType;
  try {
    return (await files.saveAs(options)).status;
  } catch (error) {
    if (errorCode(error) !== 'not_permitted') throw error;
    return offerRetry(files, options, name);
  }
};

/** `saveFile` for callers that do not wait, reporting failures in a banner. */
export const saveFileInBackground = (
  data: Uint8Array | Blob,
  name: string,
  mimeType?: string,
): void => {
  saveFile(data, name, mimeType).catch((error: unknown) => {
    console.error(error);
    const remove = showBanner([
      createBannerText(`Could not save ${name}: ${errorText(error)}`),
      createButton('Dismiss', () => remove(), false),
    ]);
  });
};
