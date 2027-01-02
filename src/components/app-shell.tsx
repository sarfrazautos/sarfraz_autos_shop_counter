import { cache, Suspense } from "react";
import { connection } from "next/server";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { AppHeader } from "@/components/app-header";
import { AppSidebar } from "@/components/app-sidebar";
import { getAdminSession } from "@/lib/session";

const shellSession = cache(async () => {
	await connection();
	return getAdminSession();
});

async function AppHeaderWithSession({ pathname }: { pathname?: string }) {
	const user = await shellSession();
	return <AppHeader pathname={pathname} showNotifications={user?.userType === "admin"} />;
}

async function AppSidebarWithSession({ pathname }: { pathname?: string }) {
	const sessionUser = await shellSession();
	return <AppSidebar pathname={pathname} sessionUser={sessionUser} />;
}

export function AppShell({
	children,
	pathname = "#/overview",
}: {
	children: React.ReactNode;
	pathname?: string;
}) {
	return (
		<div className="overflow-hidden">
			<SidebarProvider className="relative h-svh">
				<Suspense fallback={<AppSidebar pathname={pathname} />}>
					<AppSidebarWithSession pathname={pathname} />
				</Suspense>
				<SidebarInset className="min-w-0 md:peer-data-[variant=inset]:ml-0">
					<Suspense fallback={<div className="h-14 shrink-0 border-b" />}>
						<AppHeaderWithSession pathname={pathname} />
					</Suspense>
					<div className="flex flex-1 flex-col gap-4 overflow-y-auto overflow-x-hidden p-4 md:p-6">
						{children}
					</div>
				</SidebarInset>
			</SidebarProvider>
		</div>
	);
}
