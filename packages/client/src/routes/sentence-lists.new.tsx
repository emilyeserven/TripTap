import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";

import { SentenceListForm } from "@/components/SentenceListForm";
import { Button } from "@/components/ui/button";
import { usePageTitle } from "@/hooks/usePageTitle";

export const Route = createFileRoute("/sentence-lists/new")({
  component: NewSentenceListPage,
});

function NewSentenceListPage() {
  usePageTitle("New sentence list");
  const navigate = useNavigate();

  return (
    <section className="max-w-3xl space-y-6">
      <Button
        asChild
        variant="ghost"
        size="sm"
      >
        <Link to="/sentence-lists">
          <ArrowLeft className="size-4" />
          All sentence lists
        </Link>
      </Button>
      <SentenceListForm
        onSuccess={id =>
          navigate({
            to: "/sentence-lists/$id",
            params: {
              id,
            },
          })
        }
      />
    </section>
  );
}
