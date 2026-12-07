import { AppShell } from "@/components/app-shell";
import { StaffAccessView } from "@/components/Access/staff-access-view";

export default function StaffAccessPage() {
	return (
		<AppShell pathname="/dashboard/access">
			<StaffAccessView />
		</AppShell>
	);
}
