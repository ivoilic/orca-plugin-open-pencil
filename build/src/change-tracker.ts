export type ChangeTracker = {
  /** Whether a new revision should be synced. Once edited, undoing to the original syncs too. */
  shouldSync: (unsaved: boolean) => boolean;
  /** Starts over for a newly loaded document. */
  reset: () => void;
};

export const createChangeTracker = (): ChangeTracker => {
  let edited = false;
  return {
    shouldSync: (unsaved) => {
      if (unsaved) edited = true;
      return edited;
    },
    reset: () => {
      edited = false;
    },
  };
};
