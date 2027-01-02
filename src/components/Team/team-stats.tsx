import { Badge } from "@/components/ui/badge";
import { Store } from "lucide-react";
import { BRANCH_DISPLAY_NAME } from "@/lib/branch-config";

export function TeamStats({ total, shown }: { total?: number; shown: number }) {
	return (
		<div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
			<Store className="size-4" />
			{BRANCH_DISPLAY_NAME}
			{total !== undefined && (
				<Badge variant="secondary" aria-live="polite">
					{shown !== total && <>{shown} of </>}{total} {total === 1 ? "member" : "members"}
				</Badge>
			)}
		</div>
	);
}
