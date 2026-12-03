import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ipc, isTauri } from "@/lib/ipc";
import { queryKeys } from "@/lib/queryKeys";
import { resolveDeckRemoteImagesPolicy } from "@/lib/remoteImages";

/**
 * Resolve and update a deck's remote-image permission (`keepsakeRemoteImages`
 * with ancestor inheritance and global `Settings → Privacy` override).
 */
export function useDeckRemoteImages(deckId: number | null | undefined) {
  const queryClient = useQueryClient();
  const tauri = isTauri();

  const decksQuery = useQuery({
    queryKey: queryKeys.decks,
    queryFn: async () => {
      try {
        return (await ipc.listDecks()) ?? [];
      } catch {
        return [];
      }
    },
    enabled: tauri,
  });

  const prefsQuery = useQuery({
    queryKey: queryKeys.collectionPrefs,
    queryFn: async () => {
      try {
        return (await ipc.getCollectionPrefs()) ?? { rollover_hour: 4 };
      } catch {
        return { rollover_hour: 4 };
      }
    },
    enabled: tauri,
  });

  const setDeckChoiceMut = useMutation({
    mutationFn: async (allow: boolean | null) => {
      if (deckId == null) return;
      await ipc.setDeckRemoteImages(deckId, allow);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.decks });
    },
  });

  const state = resolveDeckRemoteImagesPolicy(
    decksQuery.data ?? [],
    deckId,
    prefsQuery.data?.remote_images_policy,
  );

  return {
    ...state,
    isPending: setDeckChoiceMut.isPending,
    setDeckChoice: (allow: boolean | null) => setDeckChoiceMut.mutate(allow),
  };
}
