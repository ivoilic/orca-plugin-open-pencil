import { getHost } from './host.ts';

/** Asks Orca for the document before the app loads. Orca's theme and locale arrive with it. */
export const requestDocument = async (): Promise<void> => {
  const documentApi = getHost()?.document;
  if (!documentApi) return;
  await documentApi.get();
};
