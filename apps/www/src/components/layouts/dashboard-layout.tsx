import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@deadlock-mods/ui/components/breadcrumb";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from "@deadlock-mods/ui/components/sidebar";
import { Separator } from "@deadlock-mods/ui/components/separator";
import { Link, useLocation } from "@tanstack/react-router";
import { Home, Megaphone } from "@deadlock-mods/ui/icons";
import * as React from "react";
import Logo from "@/components/logo";
import UserMenu from "@/components/user-menu";
import { APP_NAME } from "@/lib/constants";

interface DashboardLayoutProps {
  children: React.ReactNode;
}

const navigationItems = [
  {
    title: "Home",
    url: "/dashboard",
    icon: Home,
  },
  {
    title: "Announcements",
    url: "/dashboard/announcements",
    icon: Megaphone,
  },
] as const;

function getBreadcrumbs(pathname: string) {
  const breadcrumbs: Array<{ label: string; href: string }> = [];

  if (pathname === "/dashboard") {
    breadcrumbs.push({ label: "Dashboard", href: "/dashboard" });
  } else if (pathname.startsWith("/dashboard/")) {
    breadcrumbs.push({ label: "Dashboard", href: "/dashboard" });

    const segments = pathname.split("/").filter(Boolean);
    if (segments.length > 1) {
      const currentItem = navigationItems.find((item) => item.url === pathname);
      if (currentItem) {
        breadcrumbs.push({
          label: currentItem.title,
          href: currentItem.url,
        });
      }
    }
  }

  return breadcrumbs;
}

export function DashboardLayout({ children }: DashboardLayoutProps) {
  const location = useLocation();
  const breadcrumbs = getBreadcrumbs(location.pathname);

  return (
    <SidebarProvider cookieName='sidebar_state' sidebarWidth='16rem'>
      <Sidebar collapsible='icon' variant='inset'>
        <SidebarHeader className='border-b border-sidebar-border'>
          <div className='flex items-center gap-2 px-2 py-2'>
            <Logo className='h-6 w-auto' />
            <span className='font-bold text-sm group-data-[collapsible=icon]:hidden'>
              {APP_NAME}
            </span>
          </div>
        </SidebarHeader>
        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupLabel>Navigation</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {navigationItems.map((item) => {
                  const isActive =
                    location.pathname === item.url ||
                    (item.url !== "/dashboard" &&
                      location.pathname.startsWith(item.url));
                  return (
                    <SidebarMenuItem key={item.url}>
                      <SidebarMenuButton
                        asChild
                        isActive={isActive}
                        tooltip={item.title}>
                        <Link to={item.url}>
                          <item.icon className='h-5 w-5' />
                          <span>{item.title}</span>
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
        <SidebarFooter className='border-t border-sidebar-border p-2'>
          <div className='flex items-center justify-between w-full'>
            <UserMenu />
          </div>
        </SidebarFooter>
      </Sidebar>
      <SidebarInset>
        <header className='flex h-16 shrink-0 items-center gap-2 transition-[width,height] ease-linear group-has-data-[collapsible=icon]/sidebar-wrapper:h-12'>
          <div className='flex items-center gap-2 px-4'>
            <SidebarTrigger className='-ml-1' />
            <Separator
              orientation='vertical'
              className='mr-2 data-[orientation=vertical]:h-4'
            />
            <Breadcrumb>
              <BreadcrumbList>
                {breadcrumbs.map((crumb, index) => (
                  <React.Fragment key={crumb.href}>
                    {index > 0 && (
                      <BreadcrumbSeparator className='hidden md:block' />
                    )}
                    <BreadcrumbItem
                      className={index === 0 ? "hidden md:block" : ""}>
                      {index === breadcrumbs.length - 1 ? (
                        <BreadcrumbPage>{crumb.label}</BreadcrumbPage>
                      ) : (
                        <BreadcrumbLink asChild>
                          <Link to={crumb.href}>{crumb.label}</Link>
                        </BreadcrumbLink>
                      )}
                    </BreadcrumbItem>
                  </React.Fragment>
                ))}
              </BreadcrumbList>
            </Breadcrumb>
          </div>
        </header>
        <main className='flex-1 overflow-auto'>{children}</main>
      </SidebarInset>
    </SidebarProvider>
  );
}
