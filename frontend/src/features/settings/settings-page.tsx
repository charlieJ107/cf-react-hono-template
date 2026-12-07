import type { ComponentType } from "react";
import { PageHeader } from "@/app/shell/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useSettings } from "./api";

/** A feature's part of the Settings page; registered in app/settings-sections.ts. */
export type SettingsSection = { id: string; title: string; Component: ComponentType };

/**
 * `/settings` (settings/console): one titled section per registered feature, in registration
 * order. The page names no feature: the sections are handed to it. Each control saves when it
 * changes; there is no Save button. While `GET /api/settings` fails, the page shows the error
 * with Retry and no controls.
 */
export function SettingsPage({ sections }: { sections: readonly SettingsSection[] }) {
  const { data, error, mutate } = useSettings();
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <PageHeader><h1 className="min-w-0 flex-1 truncate font-medium">Settings</h1></PageHeader>
      {error ? (
        <Card>
          <CardHeader>
            <CardTitle>Couldn't load your settings</CardTitle>
            <CardDescription>{error instanceof Error ? error.message : "Unexpected error"}</CardDescription>
          </CardHeader>
          <CardFooter><Button variant="outline" onClick={() => void mutate()}>Retry</Button></CardFooter>
        </Card>
      ) : !data ? (
        <Skeleton className="h-40 w-full" />
      ) : sections.map(({ id, title, Component }) => (
        <Card key={id}>
          <CardHeader><CardTitle><h2>{title}</h2></CardTitle></CardHeader>
          <CardContent className="divide-y"><Component /></CardContent>
        </Card>
      ))}
    </div>
  );
}
