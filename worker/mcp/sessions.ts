import { isObject } from '../shared/mcp-protocol.ts';

export type AgentSession = { session: string; resumes?: string; chat?: string };
export type SessionDocument = { documentId: string; documentName: string };

const PARKED_MAX = 32;
const SESSIONS_MAX = 256;

const id = (value: unknown): string | undefined =>
  typeof value === 'string' && value.length > 0 && value.length <= 128 ? value : undefined;

export const readAgent = (value: unknown): AgentSession | undefined => {
  if (!isObject(value)) return undefined;
  const session = id(value.session);
  if (!session) return undefined;
  const agent: AgentSession = { session };
  const resumes = id(value.resumes);
  if (resumes) agent.resumes = resumes;
  if (typeof value.chat === 'string' && /^[0-9a-f]{16,64}$/.test(value.chat))
    agent.chat = value.chat;
  return agent;
};

/** The document each agent session last worked on, kept as OpenPencil's app keeps it. */
export const createSessions = () => {
  // `null` is a replacement session whose original document is unknown.
  const documents = new Map<string, SessionDocument | null>();
  const parked = new Map<string, SessionDocument>();

  const set = (session: string, document: SessionDocument | null): void => {
    documents.delete(session);
    documents.set(session, document);
    while (documents.size > SESSIONS_MAX) {
      const oldest = documents.keys().next().value;
      if (oldest === undefined) break;
      documents.delete(oldest);
    }
  };

  const resume = ({ session, resumes }: AgentSession): void => {
    if (!resumes || documents.has(session)) return;
    const retained = documents.get(resumes);
    if (retained) documents.delete(resumes);
    const document = parked.get(resumes) ?? retained;
    set(session, document ?? null);
    if (document) {
      for (const [key, binding] of parked) if (binding === document) parked.delete(key);
    }
  };

  const forget = (session: string, evicted: boolean, resumes?: string): void => {
    const document = documents.has(session)
      ? documents.get(session)
      : resumes && parked.get(resumes);
    documents.delete(session);
    if (!evicted) parked.delete(session);
    if (!evicted || !document) return;
    parked.set(session, document);
    const oldest = parked.keys().next();
    if (parked.size > PARKED_MAX && !oldest.done) parked.delete(oldest.value);
  };

  return {
    resume,
    forget,
    remember: (session: string | undefined, document: SessionDocument): void => {
      if (session !== undefined) {
        set(session, { documentId: document.documentId, documentName: document.documentName });
      }
    },
    get: (session: string): SessionDocument | null | undefined => documents.get(session),
    /** Moves sessions from a temporary document id to the file's stable one. */
    rename: (from: string, to: string): void => {
      for (const document of [...documents.values(), ...parked.values()]) {
        if (document?.documentId === from) document.documentId = to;
      }
    },
  };
};

export type Sessions = ReturnType<typeof createSessions>;
