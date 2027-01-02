"use client";

import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { XIcon, Bell } from "lucide-react";

export function LatestChange({ active }: { active: boolean }) {
	const [isOpen, setIsOpen] = useState(true);

	if (!isOpen && !active) {
		return null;
	}

	return (
		<div className="flex items-center gap-1 group-data-[collapsible=icon]:hidden">
			<Button variant="ghost" className="min-w-0 flex-1 justify-start px-2" nativeButton={false}
				render={<Link href="/dashboard/notifications" aria-current={active ? "page" : undefined} />}>
				<Bell /> Stock &amp; order alerts
			</Button>
			{!active && (
				<Button variant="ghost" size="icon-sm" aria-label="Hide alerts shortcut" onClick={() => setIsOpen(false)}>
					<XIcon />
				</Button>
			)}
		</div>
	);
}
