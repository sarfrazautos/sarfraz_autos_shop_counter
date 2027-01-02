import { AppShell } from "@/components/app-shell";
import { RiderDispatchPanel } from "@/components/Map/rider-dispatch-panel";

export default function MapPage() {
	return (
		<AppShell pathname="/dashboard/map">
			<RiderDispatchPanel />
		</AppShell>
	);
}
