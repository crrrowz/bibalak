import { useQuery } from "@tanstack/react-query";
import { ipc, isTauri } from "@/lib/ipc";
import { queryKeys } from "@/lib/queryKeys";

/** Read-only query for `ProgressWindowDto` (today breakdown + current ISO week Mon..Sun). */
export function useProgressWindow(deckId: number | null = null, enabled = true) {
  const tauri = isTauri();
  return useQuery({
    queryKey: queryKeys.progressWindow(deckId),
    queryFn: () => ipc.getProgressWindow(deckId),
    enabled: tauri && enabled,
  });
}
