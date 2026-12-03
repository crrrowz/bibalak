import { AppearanceEditor } from "@/features/character/AppearanceEditor";
import { WardrobePanel } from "@/features/character/WardrobePanel";
import { useUpdateAvatarProfileMutation } from "@/features/character/useCharacterMutations";
import { DEFAULT_AVATAR_PROFILE } from "@/features/game/avatarLayers";
import { PathSelector } from "@/features/game/depth/PathSelector";
import { t } from "@/lib/i18n";
import { useReducedMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";
import type { LocaleKey } from "@/locales/en";
import { GameCharacterLayout } from "./GameCharacterLayout";
import { WARDROBE_SUB_TABS, type WardrobeSubTab } from "./progressSearch";

const SUB_LABELS: Record<WardrobeSubTab, LocaleKey> = {
  equipment: "progress.style.sub.equipment",
  appearance: "game.character.tabAppearance",
  paths: "progress.style.sub.paths",
};

export interface WardrobeTabProps {
  sub: WardrobeSubTab;
  onSubChange: (sub: WardrobeSubTab) => void;
}

/**
 * Game-style `Wardrobe` tab inside `/progress`:
 * sub-pills `Equipment`, `Appearance`, `Level-10 paths` with `AvatarStage`
 * and 8 gear slots beside them, plus `/shop` links inside `WardrobePanel`.
 */
export function WardrobeTab({ sub, onSubChange }: WardrobeTabProps) {
  const reducedMotion = Boolean(useReducedMotion());
  const updateAvatar = useUpdateAvatarProfileMutation();

  return (
    <GameCharacterLayout>
      {({ gameState }) => {
        const profile = gameState.avatar ?? DEFAULT_AVATAR_PROFILE;
        return (
          <div className="space-y-5">
            <div
              role="group"
              aria-label={t("progress.style.wardrobeSectionsAria")}
              className="flex flex-wrap gap-1.5 border-b border-border pb-3"
            >
              {WARDROBE_SUB_TABS.map((subId) => {
                const active = sub === subId;
                return (
                  <button
                    key={subId}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onSubChange(subId)}
                    className={cn(
                      "min-h-[44px] rounded-lg px-3 py-1.5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      reducedMotion ? "transition-none" : "transition-colors",
                      active
                        ? "bg-primary text-primary-foreground"
                        : "bg-secondary/60 text-muted-foreground hover:bg-accent hover:text-foreground",
                    )}
                  >
                    {t(SUB_LABELS[subId])}
                  </button>
                );
              })}
            </div>

            {sub === "equipment" && <WardrobePanel gameState={gameState} />}
            {sub === "appearance" && (
              <AppearanceEditor
                profile={profile}
                skinId="game"
                onChange={(next) => updateAvatar.mutate(next)}
              />
            )}
            {sub === "paths" && <PathSelector />}
          </div>
        );
      }}
    </GameCharacterLayout>
  );
}
