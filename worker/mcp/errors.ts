export const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

export const errorCode = (error: unknown): string | undefined => {
  if (typeof error !== 'object' || error === null || !('code' in error)) return undefined;
  return typeof error.code === 'string' ? error.code : undefined;
};

export const isMissing = (error: unknown): boolean => {
  const code = errorCode(error);
  return code === 'ENOENT' || code === 'ENOTDIR';
};

export const invalidParams = (message: string): Error =>
  Object.assign(new Error(message), { code: 'invalid_params' });

export const unavailable = (message: string): Error =>
  Object.assign(new Error(message), { code: 'unavailable' });
