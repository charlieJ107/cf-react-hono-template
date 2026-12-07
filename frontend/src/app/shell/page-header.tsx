import { useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { PageHeaderSlot } from "./page-header-slot";

/**
 * Renders a page's header content (title, page actions) into the shell's top bar, next to the
 * sidebar trigger. Pages without one leave the bar with the trigger only.
 */
export function PageHeader({ children }: { children: ReactNode }) {
  const slot = useContext(PageHeaderSlot);
  return slot ? createPortal(children, slot) : null;
}
