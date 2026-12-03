import type { ReactNode, Ref } from "react";
import { cn } from "@/lib/utils";

/**
 * Shared title class across all Card Studio panels, Inspector sections, docked
 * or modal sheets, and Code tab panels (NTR0c-TITLES). Sized slightly above the
 * 14 px DESIGN.md body scale so titles never read smaller than body copy.
 */
export const STUDIO_SECTION_TITLE_CLASS = "text-[15px] font-semibold leading-snug text-foreground";

export interface StudioSectionTitleProps {
  as?: "h1" | "h2" | "h3" | "span";
  id?: string;
  tabIndex?: number;
  ref?: Ref<HTMLHeadingElement>;
  className?: string;
  children: ReactNode;
}

export function StudioSectionTitle({
  as: Tag = "h2",
  id,
  tabIndex,
  ref,
  className,
  children,
}: StudioSectionTitleProps) {
  return (
    <Tag
      ref={ref}
      id={id}
      tabIndex={tabIndex}
      data-studio-heading="1"
      className={cn(STUDIO_SECTION_TITLE_CLASS, className)}
    >
      {children}
    </Tag>
  );
}
