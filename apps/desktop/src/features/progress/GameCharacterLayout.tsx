import type { ReactNode } from "react";
import type { EquipmentSlot, GameDepthStateDto, GameStateDto } from "@bibalak/ipc-types";
import { X } from "lucide-react";
import { AvatarStage } from "@/components/avatar/AvatarStage";
import { MountLayer, PetLayer, type PetSpecies } from "@/components/avatar/layers/game/pets";
import { Button } from "@/components/ui/button";
import { EQUIPMENT_SLOTS, GAME_ITEM_LOCALE } from "@/features/character/characterCatalog";
import { useUnequipGameSlotMutation } from "@/features/character/useCharacterMutations";
import { DEFAULT_AVATAR_PROFILE, TWO_HANDED_ITEM_KEYS } from "@/features/game/avatarLayers";
import { BackfillBanner } from "@/features/game/depth/BackfillBanner";
import { PET_SPECIES_LOCALE } from "@/features/game/depth/depthCatalog";
import { useGameDepthState } from "@/features/game/depth/useGameDepth";
import { useGameState } from "@/features/game/useGameState";
import { formatNumber, t } from "@/lib/i18n";
import { useReducedMotion } from "@/lib/motion";
import { getStyleSkin } from "@/lib/styles/skins";
import { cn } from "@/lib/utils";

export interface GameCharacterLayoutProps {
  children: (ctx: {
    gameState: GameStateDto;
    depthData: GameDepthStateDto | undefined;
  }) => ReactNode;
}

/**
 * Shared Game-style layout for the `Wardrobe` and `Stable` tabs inside `/progress`:
 * keeps `AvatarStage`, active companion badge, and the 8 equipment slots visible
 * beside the active panel.
 */
export function GameCharacterLayout({ children }: GameCharacterLayoutProps) {
  const reducedMotion = Boolean(useReducedMotion());
  const gameQuery = useGameState(true);
  const depthQuery = useGameDepthState(true);
  const unequipSlot = useUnequipGameSlotMutation();

  if (gameQuery.isLoading) {
    return (
      <div aria-label={t("game.loading")} className="space-y-4">
        <div className="h-44 rounded-xl border border-border bg-card" />
        <div className="h-64 rounded-xl border border-border bg-card" />
      </div>
    );
  }

  if (gameQuery.isError || !gameQuery.data) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-5 text-sm text-muted-foreground">
        <span>{t("game.error")}</span>
        <Button type="button" variant="outline" size="sm" onClick={() => void gameQuery.refetch()}>
          {t("game.retry")}
        </Button>
      </div>
    );
  }

  const gameState = gameQuery.data;
  const depthData = depthQuery.data;
  const rankInfo = getStyleSkin("game")!.rankForLevel(gameState.level);
  const profile = gameState.avatar ?? DEFAULT_AVATAR_PROFILE;
  const activePet =
    depthData?.active_pet_id != null
      ? (depthData.pets.find((p) => p.id === depthData.active_pet_id) ?? null)
      : null;

  const equippedMap = new Map<EquipmentSlot, string | null>(
    gameState.equipped.map((entry) => [entry.slot, entry.item_key]),
  );
  const mainHandKey = equippedMap.get("main_hand") ?? null;
  const twoHandedActive = Boolean(mainHandKey && TWO_HANDED_ITEM_KEYS.has(mainHandKey));

  const petKey = activePet ? `${activePet.species_key}:${activePet.variant_key}` : null;
  const petSpeciesLocale = activePet
    ? (PET_SPECIES_LOCALE[activePet.species_key as PetSpecies] ?? "game.depth.pets.owl")
    : null;

  return (
    <div className="space-y-5">
      <BackfillBanner />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(280px,340px)_1fr]">
        {/* Persistent AvatarStage + 8 equipment slots */}
        <section className="space-y-4 rounded-xl border border-border bg-card p-5">
          <div className="flex flex-wrap items-center gap-4">
            <AvatarStage
              style="game"
              size={128}
              level={gameState.level}
              profile={profile}
              equipped={gameState.equipped}
              pet={
                activePet
                  ? { speciesKey: activePet.species_key, variantKey: activePet.variant_key }
                  : null
              }
              mounted={Boolean(activePet && depthData?.mounted)}
              className="rounded-xl border border-border"
            />

            {activePet && petKey && petSpeciesLocale && (
              <div
                data-testid="character-companion"
                dir="ltr"
                className="flex flex-col items-center gap-1 rounded-xl border border-border bg-secondary/40 p-2.5"
              >
                {depthData?.mounted ? (
                  <MountLayer itemKey={petKey} className="game-pixel-art h-12 w-12" />
                ) : (
                  <PetLayer itemKey={petKey} className="game-pixel-art h-12 w-12" />
                )}
                <span className="text-[11px] font-medium text-muted-foreground">
                  {t(petSpeciesLocale)}
                </span>
              </div>
            )}
          </div>

          <div className="space-y-1">
            <h2 className="game-hud-level text-lg font-semibold text-foreground">
              {t("game.hud.rankLevel", {
                rank: t(rankInfo.labelKey),
                level: formatNumber(gameState.level),
              })}
            </h2>
            <p className="text-xs text-muted-foreground">{t("game.character.description")}</p>
          </div>

          <div className="space-y-2">
            {twoHandedActive && (
              <p className="rounded-lg border border-border bg-secondary/40 px-3 py-1.5 text-xs text-muted-foreground">
                {t("game.twoHandedHint")}
              </p>
            )}

            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-1">
              {EQUIPMENT_SLOTS.map(({ slot, labelKey }) => {
                const equippedKey = equippedMap.get(slot) ?? null;
                const itemLocale = equippedKey ? GAME_ITEM_LOCALE[equippedKey] : undefined;
                const itemName = equippedKey
                  ? itemLocale
                    ? t(itemLocale)
                    : equippedKey
                  : t("game.character.emptySlot");
                const maskedOffHand = slot === "off_hand" && twoHandedActive;

                return (
                  <div
                    key={slot}
                    className={cn(
                      "flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-1.5 text-xs",
                      maskedOffHand && "opacity-60",
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <span className="font-medium text-muted-foreground">{t(labelKey)}: </span>
                      <span className="truncate text-foreground">{itemName}</span>
                    </div>
                    {equippedKey && (
                      <button
                        type="button"
                        aria-label={t("game.character.unequipSlot", { slot: t(labelKey) })}
                        disabled={unequipSlot.isPending}
                        onClick={() => unequipSlot.mutate(slot)}
                        className={cn(
                          "shrink-0 rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          reducedMotion ? "transition-none" : "transition-colors",
                        )}
                      >
                        <X className="size-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Active style panel */}
        <section className="min-w-0 space-y-5 rounded-xl border border-border bg-card p-5">
          {children({ gameState, depthData })}
        </section>
      </div>
    </div>
  );
}
