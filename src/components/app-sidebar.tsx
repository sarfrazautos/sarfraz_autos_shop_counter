import Image from "next/image";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
	Sidebar,
	SidebarContent,
	SidebarFooter,
	SidebarGroup,
	SidebarHeader,
	SidebarMenu,
	SidebarMenuButton,
	SidebarMenuItem,
} from "@/components/ui/sidebar";
import { NavGroup } from "@/components/nav-group";
import { filterNavGroupsForSession, footerNavLinks } from "@/components/app-shared";
import { LatestChange } from "@/components/latest-change";
import { PlusIcon, SearchIcon } from "lucide-react";
import { getDefaultLandingPath, type AdminSessionUser } from "@/lib/session";
import { BRANCH_DISPLAY_NAME, BRANCH_LABEL, BRAND_NAME } from "@/lib/branch-config";

export function AppSidebar({
	pathname,
	sessionUser,
}: {
	pathname?: string;
	sessionUser?: AdminSessionUser | null;
}) {
	const isLoaded = sessionUser !== undefined;
	const isStaff = isLoaded && sessionUser?.userType === "staff";
	const isMasterAdmin = isLoaded && sessionUser?.userType === "admin";
	const visibleNavGroups = isLoaded ? filterNavGroupsForSession(sessionUser) : [];
	const homeHref = sessionUser ? getDefaultLandingPath(sessionUser) : "/dashboard";

	return (
		<Sidebar collapsible="icon" variant="inset" className="[&_a[aria-current=page]]:bg-primary/10! [&_a[aria-current=page]]:font-semibold! [&_a[aria-current=page]]:text-primary! [&_a[aria-current=page]_svg]:text-primary! dark:[&_a[aria-current=page]]:bg-primary/20!">
			<SidebarHeader className="h-14 justify-center">
				<SidebarMenuButton size="lg" render={<Link href={homeHref} />}>
					<div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary/10">
						<Image
							src="/logo.png"
							alt="Sarfraz Autos Logo"
							width={28}
							height={28}
							className="size-7 object-contain"
						/>
					</div>
					<div className="grid flex-1 text-left text-sm leading-tight">
						<span className="truncate font-semibold">{BRAND_NAME}</span>
						<span className="truncate text-xs text-muted-foreground">
							{isStaff
								? `${sessionUser?.name} • ${BRANCH_LABEL || sessionUser?.branchId}`
								: BRANCH_DISPLAY_NAME}
						</span>
					</div>
				</SidebarMenuButton>
			</SidebarHeader>
			<SidebarContent className="gap-2">
				{(isMasterAdmin || (isStaff && sessionUser?.allowedPages?.includes("counter"))) && (
					<SidebarGroup>
						<SidebarMenuItem className="flex items-center gap-2">
							<SidebarMenuButton
								className="min-w-8 bg-primary text-primary-foreground duration-200 ease-linear hover:bg-primary/90 hover:text-primary-foreground active:bg-primary/90 active:text-primary-foreground"
								tooltip="New Sale"
								render={<Link href="/dashboard/counter" />}
							>
								<PlusIcon />
								<span>New Sale</span>
							</SidebarMenuButton>
							{isMasterAdmin && (
								<Button
									aria-label="Search items"
									className="size-8 group-data-[collapsible=icon]:opacity-0"
									size="icon"
									variant="outline"
									render={<Link href="/dashboard/products" />}
									nativeButton={false}
								>
									<SearchIcon />
									<span className="sr-only">Search items</span>
								</Button>
							)}
						</SidebarMenuItem>
					</SidebarGroup>
				)}
				{visibleNavGroups.map((group, index) => (
					<NavGroup
						key={`sidebar-group-${index}`}
						{...group}
						pathname={pathname}
					/>
				))}
			</SidebarContent>
			{isMasterAdmin && (
				<SidebarFooter className="border-t">
					<LatestChange active={pathname === "/dashboard/notifications"} />
					<SidebarMenu>
						{footerNavLinks.map((item) => (
							<SidebarMenuItem key={item.title}>
								<SidebarMenuButton tooltip={item.title} isActive={item.path === pathname} size="sm" render={<Link href={item.path ?? "#"} aria-current={item.path === pathname ? "page" : undefined} />}>{item.icon}<span>{item.title}</span></SidebarMenuButton>
							</SidebarMenuItem>
						))}
					</SidebarMenu>
				</SidebarFooter>
			)}
		</Sidebar>
	);
}
