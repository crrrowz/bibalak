import { CardFace } from "@/components/CardFace";
import { cn } from "@/lib/utils";

export const MINI_BASE_FONT_PX = 16;
export const MINI_WORD_FONT_PX = 22;
export const DEFAULT_MINI_SCALE = 0.8;

export interface StudioMiniCardPreviewProps {
  html: string;
  css: string;
  night: boolean;
  scale?: number;
  frameWidth?: number;
  className?: string;
}

const MINI_CARD_OVERRIDES = `
.card {
  min-height: 0 !important;
  display: flex;
  flex-direction: column;
  justify-content: flex-start !important;
  align-items: center;
  text-align: center !important;
  padding: 0.6rem 0.75rem !important;
  font-size: ${MINI_BASE_FONT_PX}px !important;
  line-height: 1.35 !important;
  word-break: break-word;
}
.card .studio-word {
  font-size: ${MINI_WORD_FONT_PX}px !important;
  margin-bottom: 0.15rem !important;
}
`;

/**
 * Renders the top portion of a card at >= 12 px effective front text size
 * (0.8 x 16 px = 12.8 px base, 0.8 x 22 px = 17.6 px headline word) cropped
 * inside a fixed-height overflow-hidden box with a soft bottom fade.
 */
export function StudioMiniCardPreview({
  html,
  css,
  night,
  scale = DEFAULT_MINI_SCALE,
  frameWidth = 196,
  className,
}: StudioMiniCardPreviewProps) {
  return (
    <div
      data-testid="studio-mini-card"
      className={cn(
        "pointer-events-none relative flex h-[84px] w-full items-start justify-center overflow-hidden bg-card",
        night ? "dark" : "light",
        className,
      )}
    >
      <div
        data-testid="studio-mini-card-frame"
        data-base-font-px={MINI_BASE_FONT_PX}
        className="shrink-0"
        style={{
          width: frameWidth,
          height: 150,
          transform: `scale(${scale})`,
          transformOrigin: "top center",
        }}
      >
        <CardFace
          html={html}
          css={`
            ${css}\n${MINI_CARD_OVERRIDES}
          `}
          tauri={false}
          night={night}
          scale={1}
          className="h-full w-full overflow-hidden rounded-lg bg-card p-1"
        />
      </div>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-5 bg-gradient-to-t from-card via-card/75 to-transparent"
      />
    </div>
  );
}
