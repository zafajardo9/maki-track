import { useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { NavTreeLabel, navTreeItemClassName } from "@/components/nav-tree";
import { Collapsible, CollapsiblePanel } from "@/components/ui/collapsible";
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import useChatConversations from "@/hooks/queries/chat/use-chat-conversations";
import { usePendingInvitations } from "@/hooks/queries/invitation/use-pending-invitations";
import useActiveWorkspace from "@/hooks/queries/workspace/use-active-workspace";
import { allConversations } from "@/lib/chat";

export function NavMain() {
  const { t } = useTranslation();
  const { data: workspace } = useActiveWorkspace();
  const navigate = useNavigate();
  const { data: invitations = [] } = usePendingInvitations();
  const { data: chat } = useChatConversations(workspace?.id);

  if (!workspace) return null;

  const pendingCount = invitations.length;
  const hasNewMessages = Boolean(
    chat && allConversations(chat).some((item) => item.hasUnread),
  );

  const navItems = [
    {
      title: t("navigation:sidebar.projects"),
      url: `/dashboard/workspace/${workspace.id}`,
      isActive:
        window.location.pathname === `/dashboard/workspace/${workspace.id}`,
      badge: null,
    },
    {
      title: t("navigation:sidebar.chat"),
      url: `/dashboard/workspace/${workspace.id}/chat`,
      isActive:
        window.location.pathname ===
        `/dashboard/workspace/${workspace.id}/chat`,
      badge: null,
      // Says that something is new, never from whom.
      hasNew: hasNewMessages,
    },
    {
      title: t("navigation:sidebar.members"),
      url: `/dashboard/workspace/${workspace.id}/members`,
      isActive:
        window.location.pathname ===
        `/dashboard/workspace/${workspace.id}/members`,
      badge: null,
    },
    {
      title: t("navigation:sidebar.invitations"),
      url: "/dashboard/invitations",
      isActive: window.location.pathname === "/dashboard/invitations",
      badge: pendingCount > 0 ? pendingCount : null,
    },
  ];

  return (
    <Collapsible defaultOpen className="group/collapsible">
      <SidebarGroup className="p-2">
        <NavTreeLabel>{t("navigation:sidebar.overview")}</NavTreeLabel>
        <CollapsiblePanel>
          <SidebarGroupContent>
            <SidebarMenu className="gap-0.5">
              {navItems.map((item) => (
                <SidebarMenuItem
                  key={item.url}
                  className={navTreeItemClassName}
                >
                  <SidebarMenuButton
                    tooltip={item.title}
                    isActive={item.isActive}
                    size="default"
                    className="h-8 ps-2 text-sm hover:bg-transparent hover:text-sidebar-accent-foreground active:bg-transparent"
                    onClick={() => navigate({ to: item.url })}
                  >
                    <span>{item.title}</span>
                    {item.hasNew && (
                      <span className="ml-auto flex items-center pe-1.5">
                        <span
                          aria-hidden="true"
                          className="size-2 rounded-full bg-primary"
                        />
                        <span className="sr-only">
                          {t("chat:list.newMessages")}
                        </span>
                      </span>
                    )}
                    {item.badge !== null && (
                      <span className="ml-auto flex h-5 min-w-5 items-center justify-center rounded-sm border border-sidebar-border/60 px-1 text-[11px] font-medium text-sidebar-foreground/80">
                        {item.badge}
                      </span>
                    )}
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </CollapsiblePanel>
      </SidebarGroup>
    </Collapsible>
  );
}
