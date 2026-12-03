import { useNavigate, useSearch } from "@tanstack/react-router";
import { ProgressHub } from "./ProgressHub";
import type { ProgressHorizon, ProgressTab, WardrobeSubTab } from "./progressSearch";

/** Desktop route frame for `/progress` wrapping `ProgressHub`. */
export function ProgressScreen() {
  const search = useSearch({ from: "/progress" });
  const navigate = useNavigate({ from: "/progress" });

  const tab: ProgressTab = search.tab ?? "today";
  const horizon: ProgressHorizon = search.horizon ?? "all";
  const deckId = search.deck ?? null;
  const sub: WardrobeSubTab = search.sub ?? "equipment";

  const setTab = (nextTab: ProgressTab) => {
    void navigate({
      search: (prev) => ({
        ...prev,
        tab: nextTab === "today" ? undefined : nextTab,
        horizon: nextTab === "all" ? prev.horizon : undefined,
        sub: nextTab === "wardrobe" ? prev.sub : undefined,
      }),
    });
  };

  const setHorizon = (nextHorizon: ProgressHorizon) => {
    void navigate({
      search: (prev) => ({
        ...prev,
        tab: "all",
        horizon: nextHorizon === "all" ? undefined : nextHorizon,
        sub: undefined,
      }),
    });
  };

  const setDeck = (nextDeck: number | null) => {
    void navigate({
      search: (prev) => ({
        ...prev,
        deck: nextDeck ?? undefined,
      }),
    });
  };

  const setSub = (nextSub: WardrobeSubTab) => {
    void navigate({
      search: (prev) => ({
        ...prev,
        tab: "wardrobe",
        sub: nextSub === "equipment" ? undefined : nextSub,
      }),
    });
  };

  const drillToBrowse = (query: string) => {
    void navigate({
      to: "/browse",
      search: {
        q: query,
        from: "progress",
        backTab: tab,
        backHorizon: tab === "all" && horizon !== "all" ? horizon : undefined,
        backDeck: deckId ?? undefined,
      },
    });
  };

  return (
    <ProgressHub
      tab={tab}
      horizon={horizon}
      deckId={deckId}
      sub={sub}
      onTabChange={setTab}
      onHorizonChange={setHorizon}
      onDeckChange={setDeck}
      onSubChange={setSub}
      onDrillToBrowse={drillToBrowse}
    />
  );
}
