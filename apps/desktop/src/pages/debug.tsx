import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@deadlock-mods/ui/components/tabs";
import { useTranslation } from "react-i18next";
import { DeepLinks } from "@/components/debug/deep-links";
import { DeveloperTools } from "@/components/debug/developer-tools";
import ShardDiagnostics from "@/components/debug/shard-diagnostics";
import PageTitle from "@/components/shared/page-title";

const sections = [
  { id: "files", label: "debug.files" },
  { id: "links", label: "debug.links" },
  ...(import.meta.env.DEV ? [{ id: "tools", label: "debug.tools" }] : []),
];

const Debug = () => {
  const { t } = useTranslation();
  return (
    <Tabs defaultValue='files' className='flex h-full min-h-0 flex-col'>
      <header className='flex shrink-0 flex-wrap items-center justify-between gap-3 px-7 py-4'>
        <PageTitle
          className='min-w-0 flex-1 basis-[22rem] gap-1 pt-0 text-[13px]'
          title={t("debug.title")}
          subtitle={t("debug.description")}
        />
        <TabsList
          aria-label={t("debug.title")}
          className='h-auto gap-0.5 border bg-card p-[3px]'>
          {sections.map(({ id, label }) => (
            <TabsTrigger
              key={id}
              value={id}
              className='py-1.5 text-[13px] transition-none data-[state=inactive]:hover:text-foreground data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-none'>
              {t(label)}
            </TabsTrigger>
          ))}
        </TabsList>
      </header>
      <div className='min-h-0 flex-1 overflow-y-auto px-7 pb-7'>
        <TabsContent value='files'>
          <ShardDiagnostics />
        </TabsContent>
        <TabsContent value='links'>
          <DeepLinks />
        </TabsContent>
        {import.meta.env.DEV && (
          <TabsContent value='tools'>
            <DeveloperTools />
          </TabsContent>
        )}
      </div>
    </Tabs>
  );
};

export default Debug;
