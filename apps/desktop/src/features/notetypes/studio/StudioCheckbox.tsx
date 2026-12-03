import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

export interface StudioCheckboxProps {
  id: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}

/**
 * Touch-friendly checkbox button (`>= 44x44 px` hit target below 1024 px)
 * pairing cleanly with `<label htmlFor={id}>`.
 */
export function StudioCheckbox({ id, checked, disabled = false, onChange }: StudioCheckboxProps) {
  return (
    <button
      id={id}
      type="button"
      role="checkbox"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="flex min-h-11 min-w-11 shrink-0 items-center justify-end focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 lg:min-h-7 lg:min-w-7"
    >
      <span
        aria-hidden="true"
        className={cn(
          "flex size-4 items-center justify-center rounded-[4px] border transition-colors",
          checked
            ? "border-primary bg-primary text-primary-foreground"
            : "border-input bg-background",
        )}
      >
        {checked && <Check className="size-3" />}
      </span>
    </button>
  );
}
