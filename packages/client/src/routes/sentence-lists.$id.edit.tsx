import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";

import { BackIcon, EntityEditPage } from "@/components/EntityPage";
import { SentenceListForm } from "@/components/SentenceListForm";
import { usePageTitle } from "@/hooks/usePageTitle";
import { useDeleteSentenceList, useSentenceList } from "@/hooks/useSentenceLists";

export const Route = createFileRoute("/sentence-lists/$id/edit")({
  component: EditSentenceListPage,
});

function EditSentenceListPage() {
  usePageTitle("Edit sentence list");
  const { id } = Route.useParams();
  const navigate = useNavigate();
  const remove = useDeleteSentenceList();

  return (
    <EntityEditPage
      query={useSentenceList(id)}
      noun="Sentence list"
      backLink={
        <Link
          to="/sentence-lists/$id"
          params={{
            id,
          }}
        >
          <BackIcon className="size-4" />
          Back to list
        </Link>
      }
      deletePending={remove.isPending}
      onDelete={() =>
        remove.mutate(id, {
          onSuccess: () =>
            navigate({
              to: "/sentence-lists",
            }),
        })
      }
    >
      {entity => (
        <SentenceListForm
          list={entity}
          onSuccess={() =>
            navigate({
              to: "/sentence-lists/$id",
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
