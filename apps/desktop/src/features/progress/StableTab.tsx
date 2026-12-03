import { StablePanel } from "@/features/game/depth/StablePanel";
import { GameCharacterLayout } from "./GameCharacterLayout";

/** Game-style `Stable` tab inside `/progress`, keeping `AvatarStage` beside `StablePanel`. */
export function StableTab() {
  return <GameCharacterLayout>{() => <StablePanel />}</GameCharacterLayout>;
}
