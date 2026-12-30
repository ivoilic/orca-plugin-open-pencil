import type { OrcaDocumentHost, OrcaEditorContent } from '../../src/document-sync.ts';

export type MockEditorFile = { text: string } | { bytes: ArrayBuffer | Uint8Array };

export type MockEditorHostOptions = {
  readOnly?: boolean;
  colorScheme?: 'light' | 'dark';
  locale?: string;
  fileType?: string;
};

export type MockEditorEdit = {
  baseVersion: number;
  content: OrcaEditorContent;
  refused?: string;
};

export type MockEditorHost = {
  readonly orca: OrcaDocumentHost & {
    readonly document: NonNullable<OrcaDocumentHost['document']> & {
      get(): Promise<{
        readonly version: number;
        readonly readOnly: boolean;
        readonly content: OrcaEditorContent;
        readonly fileType?: string;
      }>;
    };
  };
  readonly text: string | undefined;
  readonly bytes: Uint8Array | undefined;
  readonly version: number;
  readonly edits: readonly MockEditorEdit[];
  replace(next: string | ArrayBuffer | Uint8Array): void;
  conflictNext(outside?: string | ArrayBuffer | Uint8Array): void;
  flush(): Promise<void>;
  setTheme(colorScheme: 'light' | 'dark'): void;
  dispose(): void;
};

export declare const mockEditorHost: (
  file: MockEditorFile,
  options?: MockEditorHostOptions,
) => MockEditorHost;
