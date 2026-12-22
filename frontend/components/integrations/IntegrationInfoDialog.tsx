// @ts-nocheck
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import {
  getIntegrationInfoContent,
  type IntegrationInfoContent,
} from "@/lib/integrations/info-content";
import { Mail } from "lucide-react";

function Section({ title, children, className }) {
  return (
    <section className={cn("space-y-2", className)}>
      <h3 className="text-sm font-semibold text-gray-900">{title}</h3>
      {children}
    </section>
  );
}

function BulletList({ items }) {
  return (
    <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-gray-600">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}

function NumberedList({ items }) {
  return (
    <ol className="list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-gray-600">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ol>
  );
}

function IntegrationInfoBody({ content }: { content: IntegrationInfoContent }) {
  const hasScopes = Boolean(content.scopes?.length);
  const tabs = [
    { id: "overview", label: "Overview" },
    ...(hasScopes ? [{ id: "scopes", label: "Scopes" }] : []),
    { id: "install", label: "Installation" },
    { id: "uninstall", label: "Uninstall" },
  ];

  return (
    <>
      <div className="border-b border-gray-200 px-6 py-5">
        <div className="flex items-start gap-4 rounded-xl border border-gray-200 bg-gray-50/80 p-4">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-gray-200 bg-white">
            {content.logoUrl ? (
              <img
                src={content.logoUrl}
                alt={content.name}
                className="h-9 w-9 object-contain"
              />
            ) : (
              <Mail className="h-6 w-6 text-gray-500" aria-hidden />
            )}
          </div>
          <DialogHeader className="min-w-0 flex-1 space-y-1 p-0 text-left">
            <DialogTitle className="text-lg font-semibold text-gray-900">
              {content.name} integration
            </DialogTitle>
            <p className="text-sm leading-relaxed text-gray-600">
              {content.tagline}
            </p>
          </DialogHeader>
        </div>
      </div>

      <Tabs defaultValue="overview" className="flex min-h-0 flex-1 flex-col">
        <TabsList className="mx-6 mt-4 h-auto w-auto justify-start gap-1 rounded-none border-b border-gray-200 bg-transparent p-0">
          {tabs.map((tab) => (
            <TabsTrigger
              key={tab.id}
              value={tab.id}
              className="rounded-none border-b-2 border-transparent px-3 pb-2.5 pt-1 text-sm font-normal text-gray-600 shadow-none data-[state=active]:border-gray-900 data-[state=active]:bg-transparent data-[state=active]:text-gray-900 data-[state=active]:shadow-none"
            >
              {tab.label}
            </TabsTrigger>
          ))}
        </TabsList>

        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
          <TabsContent value="overview" className="mt-0 space-y-5">
            <Section title="What's included">
              <BulletList items={content.included} />
            </Section>

            {content.syncedFields?.length ? (
              <Section title="Data synced automatically">
                <BulletList items={content.syncedFields} />
              </Section>
            ) : null}

            <Section title="Quick setup">
              <NumberedList items={content.quickSetup} />
            </Section>
          </TabsContent>

          {hasScopes ? (
            <TabsContent value="scopes" className="mt-0 space-y-4">
              {content.scopesIntro ? (
                <p className="text-sm leading-relaxed text-gray-600">
                  {content.scopesIntro}
                </p>
              ) : null}
              <div className="overflow-hidden rounded-lg border border-gray-200">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-gray-200 bg-gray-50">
                      <th className="px-3 py-2 font-medium text-gray-700">
                        Scope
                      </th>
                      <th className="px-3 py-2 font-medium text-gray-700">
                        Access
                      </th>
                      <th className="px-3 py-2 font-medium text-gray-700">Why</th>
                    </tr>
                  </thead>
                  <tbody>
                    {content.scopes.map((row) => (
                      <tr
                        key={row.scope}
                        className="border-b border-gray-100 last:border-0"
                      >
                        <td className="px-3 py-2.5 font-mono text-xs text-gray-800">
                          {row.scope}
                        </td>
                        <td className="px-3 py-2.5 text-gray-600">
                          {row.access}
                        </td>
                        <td className="px-3 py-2.5 text-gray-600">
                          {row.purpose}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </TabsContent>
          ) : null}

          <TabsContent value="install" className="mt-0 space-y-5">
            <Section title="How to connect">
              <NumberedList items={content.installSteps} />
            </Section>
          </TabsContent>

          <TabsContent value="uninstall" className="mt-0 space-y-5">
            {content.uninstallProviderSteps?.length ? (
              <Section
                title={
                  content.uninstallProviderTitle ||
                  `Uninstall in ${content.name}`
                }
              >
                <NumberedList items={content.uninstallProviderSteps} />
              </Section>
            ) : null}

            <Section title="Disconnect in thalir">
              <NumberedList items={content.disconnectSteps} />
            </Section>

            <Section title="What stops working">
              <BulletList items={content.stopsWorking} />
            </Section>
          </TabsContent>
        </div>
      </Tabs>
    </>
  );
}

export function IntegrationInfoDialog({ open, onOpenChange, providerKey }) {
  const content = providerKey ? getIntegrationInfoContent(providerKey) : null;

  return (
    <Dialog
      open={open && Boolean(content)}
      onOpenChange={(next) => {
        onOpenChange(next);
      }}
    >
      <DialogContent className="flex max-h-[85vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl">
        {content ? (
          <IntegrationInfoBody key={content.key} content={content} />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

/** @deprecated Prefer IntegrationInfoDialog with providerKey="hubspot" */
export function HubSpotInfoDialog({ open, onOpenChange }) {
  return (
    <IntegrationInfoDialog
      open={open}
      onOpenChange={onOpenChange}
      providerKey="hubspot"
    />
  );
}

/** @deprecated Prefer IntegrationInfoDialog with providerKey="pipedrive" */
export function PipedriveInfoDialog({ open, onOpenChange }) {
  return (
    <IntegrationInfoDialog
      open={open}
      onOpenChange={onOpenChange}
      providerKey="pipedrive"
    />
  );
}
