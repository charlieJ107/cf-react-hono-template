import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";

/**
 * One setting on the Settings page: its label, an optional description, the control, and
 * "Reset to default" while the member is overridden (settings/console "An overridden setting can be
 * reset to its default"). `htmlFor` ties the label to a native control; a control that names itself
 * (`aria-label`) leaves it out.
 */
export function SettingRow({ label, description, htmlFor, overridden, onReset, children }: {
  label: string; description?: ReactNode; htmlFor?: string; overridden: boolean; onReset: () => void; children: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
      <div className="min-w-0 flex-1">
        <label htmlFor={htmlFor} className="text-sm font-medium">{label}</label>
        {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
      </div>
      <div className="flex items-center gap-2">
        {children}
        {overridden ? <Button variant="ghost" size="sm" aria-label={`Reset ${label} to default`} onClick={onReset}>Reset to default</Button> : null}
      </div>
    </div>
  );
}
