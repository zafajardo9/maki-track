import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { CollapsibleTrigger } from "@/components/ui/collapsible";
import { SidebarGroupLabel } from "@/components/ui/sidebar";

/**
 * Draws the folder-tree connectors for a row: a trunk under the group's chevron
 * and a curved branch to the row. The trunk reaches 2px past the row to bridge
 * the menu's `gap-0.5`; the last row has only the curve. The line color is mixed
 * opaque because the two overlap, and a translucent one would show darker there.
 */
export const navTreeItemClassName =
  "ps-5 [--tree-line:color-mix(in_oklab,var(--sidebar-foreground)_25%,var(--sidebar))] before:pointer-events-none before:absolute before:start-[7px] before:top-0 before:-bottom-0.5 before:w-px before:bg-(--tree-line) last:before:hidden after:pointer-events-none after:absolute after:start-[7px] after:top-0 after:h-1/2 after:w-[11px] after:rounded-es-[10px] after:border-(--tree-line) after:border-s after:border-b";

export function NavTreeLabel({ children }: { children: ReactNode }) {
  return (
    <CollapsibleTrigger
      className="data-panel-open:[&_svg]:rotate-90"
      render={
        <SidebarGroupLabel className="h-7 cursor-pointer gap-1.5 px-0 text-sidebar-accent-foreground" />
      }
    >
      <ChevronRight
        aria-hidden="true"
        className="size-3.5! text-sidebar-foreground/60 transition-transform duration-200"
      />
      <span className="truncate">{children}</span>
    </CollapsibleTrigger>
  );
}
