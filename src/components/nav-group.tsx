import Link from "next/link";
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
	SidebarGroup,
	SidebarGroupLabel,
	SidebarMenu,
	SidebarMenuButton,
	SidebarMenuItem,
	SidebarMenuSub,
	SidebarMenuSubButton,
	SidebarMenuSubItem,
} from "@/components/ui/sidebar";
import type { SidebarNavGroup } from "@/components/app-shared";
import { ChevronRightIcon } from "lucide-react";

export function NavGroup({
	label,
	items,
	pathname,
}: SidebarNavGroup & { pathname?: string }) {
	return (
		<SidebarGroup className="py-1">
			{label && <SidebarGroupLabel className="text-xs font-semibold text-muted-foreground">{label}</SidebarGroupLabel>}
			<SidebarMenu>
				{items.map(item => {
					const active = item.path === pathname;
					const nested = item.subItems?.some(child => child.path === pathname);
					if (!item.subItems?.length) {
						return (
							<SidebarMenuItem key={item.title}>
								<SidebarMenuButton isActive={active} tooltip={item.title}
									render={<Link href={item.path ?? "#"} aria-current={active ? "page" : undefined} />}>
									{item.icon}<span>{item.title}</span>
								</SidebarMenuButton>
							</SidebarMenuItem>
						);
					}

					return (
						<Collapsible key={item.title} defaultOpen={active || nested} render={<SidebarMenuItem />}>
							<CollapsibleTrigger render={<SidebarMenuButton tooltip={item.title}
								className={nested ? "font-semibold [&>svg:first-child]:text-primary aria-[expanded=false]:bg-primary/10" : undefined} />}>
								{item.icon}<span>{item.title}</span>
								<ChevronRightIcon className="ml-auto transition-transform group-aria-expanded/menu-button:rotate-90" />
							</CollapsibleTrigger>
							<CollapsibleContent>
								<SidebarMenuSub>
									{item.subItems.map(child => (
										<SidebarMenuSubItem key={child.title}>
											<SidebarMenuSubButton isActive={child.path === pathname}
												render={<Link href={child.path ?? "#"} aria-current={child.path === pathname ? "page" : undefined} />}>
												{child.icon}<span>{child.title}</span>
											</SidebarMenuSubButton>
										</SidebarMenuSubItem>
									))}
								</SidebarMenuSub>
							</CollapsibleContent>
						</Collapsible>
					);
				})}
			</SidebarMenu>
		</SidebarGroup>
	);
}
