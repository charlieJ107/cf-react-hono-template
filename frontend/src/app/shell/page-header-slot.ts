import { createContext } from "react";

/** The shell header's slot element, set by AppShell and read by PageHeader. */
export const PageHeaderSlot = createContext<HTMLElement | null>(null);
