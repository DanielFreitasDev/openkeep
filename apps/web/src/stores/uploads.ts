import { create } from 'zustand';

/** On its way to the server, or not through after several tries. */
export type UploadState = 'sending' | 'failed';

interface UploadsState {
  /** By attachment id; whatever the server already has is not here. */
  byId: Readonly<Record<string, UploadState>>;
  mark: (id: string, state: UploadState) => void;
  clear: (id: string) => void;
  reset: () => void;
}

/** What the pictures show of the media queue (`lib/media-outbox.ts`), which alone writes it. */
export const useUploadsStore = create<UploadsState>((set) => ({
  byId: {},
  mark: (id, state) =>
    set((s) => (s.byId[id] === state ? s : { byId: { ...s.byId, [id]: state } })),
  clear: (id) =>
    set((s) => {
      if (!(id in s.byId)) return s;
      const { [id]: _, ...byId } = s.byId;
      return { byId };
    }),
  reset: () => set({ byId: {} }),
}));
