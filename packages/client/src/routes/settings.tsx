import { createFileRoute, useNavigate } from "@tanstack/react-router";

import { BookmarksTagsCard } from "@/components/BookmarksTagsCard";
import { DictionaryCard } from "@/components/DictionaryCard";
import { HermesGatewayCard } from "@/components/HermesGatewayCard";
import { MediaStorageCard } from "@/components/MediaStorageCard";
import { OcrKeysCard } from "@/components/OcrKeysCard";
import { PracticeBreakdownSkillCard } from "@/components/PracticeBreakdownSkillCard";
import { RenshuuKeyCard } from "@/components/RenshuuKeyCard";
import { RenshuuStudyCard } from "@/components/RenshuuStudyCard";
import { SkillInstallCard } from "@/components/SkillInstallCard";
import { StudyApiCard } from "@/components/StudyApiCard";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { XpRatesCard } from "@/components/XpRatesCard";
import { usePageTitle } from "@/hooks/usePageTitle";

export const Route = createFileRoute("/settings")({
  component: SettingsPage,
  validateSearch: (search: Record<string, unknown>): { tab?: string } => ({
    tab:
      search.tab === "tagging" || search.tab === "tools" || search.tab === "xp"
        ? search.tab
        : "integrations",
  }),
});

function SettingsPage() {
  usePageTitle("Settings");
  const navigate = useNavigate();
  const { tab } = Route.useSearch();
  return (
    <section className="space-y-6">
      <div>
        <p className="text-sm text-muted-foreground">
          Cloud OCR credentials, bookmarks tagging, dictionary lookup, XP rates, and
          AI-Lesson-authoring tools.
        </p>
      </div>
      <Tabs
        value={tab}
        onValueChange={next =>
          void navigate({
            to: "/settings",
            search: {
              tab: next,
            },
          })
        }
      >
        <TabsList>
          <TabsTrigger value="integrations">Integrations</TabsTrigger>
          <TabsTrigger value="tagging">Tagging</TabsTrigger>
          <TabsTrigger value="xp">XP</TabsTrigger>
          <TabsTrigger value="tools">Tools</TabsTrigger>
        </TabsList>
        <TabsContent
          value="integrations"
          className="space-y-6"
        >
          <OcrKeysCard />
          <RenshuuKeyCard />
          <HermesGatewayCard />
          <DictionaryCard />
          <MediaStorageCard />
          <StudyApiCard />
          <RenshuuStudyCard />
        </TabsContent>
        <TabsContent
          value="tagging"
          className="space-y-6"
        >
          <BookmarksTagsCard />
        </TabsContent>
        <TabsContent
          value="xp"
          className="space-y-6"
        >
          <XpRatesCard />
        </TabsContent>
        <TabsContent
          value="tools"
          className="space-y-6"
        >
          <SkillInstallCard />
          <PracticeBreakdownSkillCard />
        </TabsContent>
      </Tabs>
    </section>
  );
}
