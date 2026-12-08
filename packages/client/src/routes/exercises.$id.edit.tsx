import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";

import { BackIcon, EntityEditPage } from "@/components/EntityPage";
import { QuestionSheetForm } from "@/components/QuestionSheetForm";
import { usePageTitle } from "@/hooks/usePageTitle";
import { useDeleteQuestionSheet, useQuestionSheet } from "@/hooks/useQuestionSheets";

export const Route = createFileRoute("/exercises/$id/edit")({
  component: EditQuestionSheetPage,
});

function EditQuestionSheetPage() {
  usePageTitle("Edit exercise");
  const { id } = Route.useParams();
  const navigate = useNavigate();
  const remove = useDeleteQuestionSheet();

  return (
    <EntityEditPage
      query={useQuestionSheet(id)}
      noun="Exercise"
      backLink={
        <Link
          to="/exercises/$id"
          params={{
            id,
          }}
        >
          <BackIcon className="size-4" />
          Back to exercise
        </Link>
      }
      deletePending={remove.isPending}
      onDelete={() =>
        remove.mutate(id, {
          onSuccess: () =>
            navigate({
              to: "/exercises",
              search: {
                tab: "questions",
              },
            }),
        })
      }
    >
      {entity => (
        <QuestionSheetForm
          questionSheet={entity}
          onSuccess={() =>
            navigate({
              to: "/exercises/$id",
              params: {
                id,
              },
            })
          }
        />
      )}
    </EntityEditPage>
  );
}
