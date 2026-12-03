import { QueryClientContext, useQuery, type QueryClient } from "@tanstack/react-query";
import { useContext, useEffect, useRef } from "react";
import { ipc } from "@/lib/ipc";
import { queryKeys } from "@/lib/queryKeys";
import { useStyle } from "@/stores/style";
import { UpdateDialog } from "./UpdateDialog";
import { UpdateProgressDialog } from "./UpdateProgressDialog";
import { runStartupUpdateCheck, useUpdateCheck } from "./updateCheck";

function UpdateCheckWithOnboarding({ queryClient }: { queryClient: QueryClient }) {
  const style = useStyle((s) => s.style);
  const started = useRef(false);
  const { data, isPending, isError } = useQuery({
    queryKey: queryKeys.motivationState,
    queryFn: () => ipc.getMotivationState(style),
  });

  const onboardingClosed = !isPending && (isError || !data || data.onboarding_completed);

  useEffect(() => {
    if (!onboardingClosed || started.current) return;
    started.current = true;
    void runStartupUpdateCheck(queryClient);
  }, [onboardingClosed, queryClient]);

  return (
    <>
      <UpdateDialog
        onStartInstall={() => void useUpdateCheck.getState().startInstall("host", queryClient)}
      />
      <UpdateProgressDialog owner="host" />
    </>
  );
}

/**
 * Runs the start-up update check once onboarding is closed and renders the
 * startup prompt / progress dialogs for the main window (UPD2-B).
 */
export function UpdateCheckHost() {
  const queryClient = useContext(QueryClientContext);
  const started = useRef(false);

  useEffect(() => {
    if (queryClient || started.current) return;
    started.current = true;
    void runStartupUpdateCheck(null);
  }, [queryClient]);

  if (queryClient) {
    return <UpdateCheckWithOnboarding queryClient={queryClient} />;
  }

  return (
    <>
      <UpdateDialog
        onStartInstall={() => void useUpdateCheck.getState().startInstall("host", null)}
      />
      <UpdateProgressDialog owner="host" />
    </>
  );
}
