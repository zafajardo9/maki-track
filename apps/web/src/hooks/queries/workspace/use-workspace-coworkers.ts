import { useQuery } from "@tanstack/react-query";
import useAuth from "@/components/providers/auth-provider/hooks/use-auth";
import getWorkspaceMembers from "@/fetchers/workspace/get-workspace-members";

/** Current members other than the signed-in user. Excludes invitees. */
export default function useWorkspaceCoworkers(
  workspaceId: string,
  enabled: boolean,
) {
  const { user } = useAuth();
  return useQuery({
    // Shares the prefix that membership changes already reset.
    queryKey: ["workspace-users", workspaceId, "coworkers"],
    queryFn: () => getWorkspaceMembers(workspaceId),
    enabled: enabled && Boolean(user?.id),
    refetchOnMount: "always",
    select: (members) =>
      members
        .filter((member) => member.id !== user?.id)
        .sort((a, b) => a.name.localeCompare(b.name)),
  });
}
