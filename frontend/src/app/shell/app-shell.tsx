import { useState } from "react";
import { Outlet } from "react-router";
import { ScrollArea } from "@/components/ui/scroll-area";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AppSidebar } from "./app-sidebar";
import { PageHeaderSlot } from "./page-header-slot";

/**
 * Signed-in chrome: collapsible sidebar, a fixed top bar (pages fill its slot with PageHeader)
 * and, below a divider, the page in a scroll area of the remaining height. A page that manages
 * its own scrolling (a list with its own scroll area) fills that height with `min-h-0 flex-1`, so the outer
 * area never scrolls for it.
 */
export function AppShell() {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  return (
    <SidebarProvider>
      <AppSidebar />
      <SidebarInset className="h-svh min-w-0 overflow-hidden">
        <header className="flex h-16 shrink-0 items-center gap-2 border-b px-6">
          <SidebarTrigger className="-ml-1" />
          <div ref={setSlot} className="flex min-w-0 flex-1 items-center gap-2" />
        </header>
        <ScrollArea className="min-h-0 flex-1">
          <div className="flex h-full flex-col gap-4 p-4">
            <PageHeaderSlot.Provider value={slot}>
              <Outlet />
            </PageHeaderSlot.Provider>
          </div>
        </ScrollArea>
      </SidebarInset>
    </SidebarProvider>
  );
}
