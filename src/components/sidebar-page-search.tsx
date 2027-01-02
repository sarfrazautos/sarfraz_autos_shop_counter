"use client";

import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CornerDownLeft, Search } from "lucide-react";
import { navLinks } from "@/components/app-shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useSidebar } from "@/components/ui/sidebar";

const aliases: Record<string, string> = {
	"/dashboard/counter": "new sale",
	"/dashboard/notifications": "stock order alerts",
	"/dashboard/purchases/new": "excel bill",
	"/dashboard/orders": "invoices",
};

const pages = navLinks.flatMap(({ title, icon, path }) =>
	path ? [{ title, icon, path, keywords: [title, aliases[path], path.split("/").pop()?.replaceAll("-", " ")].join(" ").toLowerCase() }] : []
);

export function SidebarPageSearch() {
	const router = useRouter();
	const { setOpenMobile } = useSidebar();
	const input = useRef<HTMLInputElement>(null);
	const listId = useId();
	const [open, setOpen] = useState(false);
	const [query, setQuery] = useState("");
	const [index, setIndex] = useState(0);
	const words = query.trim().toLowerCase().split(/\s+/);
	const results = pages.filter(page => words.every(word => page.keywords.includes(word)));

	function select(path: string) {
		setOpen(false);
		setOpenMobile(false);
		router.push(path);
	}

	return (
		<Dialog open={open} onOpenChange={next => {
			setOpen(next);
			if (next) {
				setQuery("");
				setIndex(0);
			}
		}}>
			<DialogTrigger render={<Button variant="outline" size="icon" className="size-8 group-data-[collapsible=icon]:hidden" />}
				aria-label="Search pages" title="Search pages">
				<Search />
			</DialogTrigger>
			<DialogContent initialFocus={input} className="gap-0 overflow-hidden p-0 shadow-xl sm:max-w-lg">
				<DialogTitle className="sr-only">Search pages</DialogTitle>
				<div className="flex items-center gap-3 border-b py-2 pl-4 pr-12">
					<Search className="size-5 shrink-0 text-muted-foreground" />
					<Input ref={input} type="text" role="combobox" autoComplete="off" aria-label="Search pages"
						aria-expanded="true" aria-autocomplete="list" aria-controls={listId}
						aria-activedescendant={results[index] ? listId + index : undefined}
						className="h-9 border-0 bg-transparent px-0 shadow-none focus-visible:ring-0 dark:bg-transparent"
						placeholder="Search pages..." value={query}
						onChange={event => {
							setQuery(event.target.value);
							setIndex(0);
							document.getElementById(listId)?.scrollTo(0, 0);
						}}
						onKeyDown={event => {
							if (!results.length || event.nativeEvent.isComposing) return;
							if (event.key === "Enter") {
								event.preventDefault();
								select(results[index].path);
							} else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
								event.preventDefault();
								const next = (index + (event.key === "ArrowDown" ? 1 : -1) + results.length) % results.length;
								setIndex(next);
								document.getElementById(listId + next)?.scrollIntoView({ block: "nearest" });
							}
						}}
					/>
				</div>
				<ul id={listId} role="listbox" aria-label="Pages" className="max-h-[min(48dvh,22rem)] overflow-y-auto overscroll-contain p-2 empty:hidden">
					{results.map((page, i) => (
						<li key={page.path} id={listId + i} role="option" aria-selected={i === index}
							className="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 aria-selected:bg-primary/10 aria-selected:font-medium aria-selected:text-primary"
							onMouseMove={() => setIndex(i)} onClick={() => select(page.path)}>
							{page.icon}{page.title}
							{i === index && <CornerDownLeft className="ml-auto size-4" />}
						</li>
					))}
				</ul>
				{!results.length && <p role="status" className="p-8 text-center text-muted-foreground">No matching pages</p>}
				<div className="hidden gap-5 border-t bg-muted/40 px-5 py-3 text-xs text-muted-foreground sm:flex">
					<span>&uarr; &darr; Navigate</span><span>Enter to open</span><span>Esc to close</span>
				</div>
			</DialogContent>
		</Dialog>
	);
}
