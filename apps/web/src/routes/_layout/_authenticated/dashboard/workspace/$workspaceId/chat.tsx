import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { Chat } from "@/components/chat";
import WorkspaceLayout from "@/components/common/workspace-layout";
import PageTitle from "@/components/page-title";
import useActiveWorkspace from "@/hooks/queries/workspace/use-active-workspace";

export const Route = createFileRoute(
  "/_layout/_authenticated/dashboard/workspace/$workspaceId/chat",
)({
  validateSearch: (search: Record<string, unknown>) => ({
    conversation:
      typeof search.conversation === "string" && search.conversation
        ? search.conversation
        : undefined,
  }),
  component: RouteComponent,
});

function RouteComponent() {
  const { t } = useTranslation();
  const { workspaceId } = Route.useParams();
  const { conversation } = Route.useSearch();
  const { data: workspace } = useActiveWorkspace();

  return (
    <>
      <PageTitle title={t("chat:pageTitle")} />
      <WorkspaceLayout title={t("chat:pageTitle")}>
        <Chat
          key={workspaceId}
          workspaceId={workspaceId}
          workspaceName={
            (workspace?.id === workspaceId && workspace?.name) || ""
          }
          conversationId={conversation}
        />
      </WorkspaceLayout>
    </>
  );
}
