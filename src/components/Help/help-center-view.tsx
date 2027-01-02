"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, Check, Copy, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";

type Guide = { id: string; title: string; group: string; markdown: string; href: string };

function subscribe(refresh: () => void) {
	window.addEventListener("hashchange", refresh);
	return () => window.removeEventListener("hashchange", refresh);
}

function matches(guide: Guide, query: string) {
	const text = (guide.group + " " + guide.markdown).toLowerCase();
	return query.toLowerCase().trim().split(/\s+/).every(word => text.includes(word));
}

function useGuideCopy() {
	const [status, setStatus] = useState<"ready" | "copied" | "manual">("ready");
	useEffect(() => {
		if (status !== "copied") return;
		const timer = setTimeout(() => setStatus("ready"), 2200);
		return () => clearTimeout(timer);
	}, [status]);

	async function copy(text: string) {
		try {
			await navigator.clipboard.writeText(text);
			setStatus("copied");
		} catch {
			setStatus("manual");
		}
	}
	return {status, copy};
}

function allGuidesText(guides: Guide[]) {
	return guides.map(guide => guide.markdown).join("\n\n---\n\n");
}

export function HelpCenterView({ guides }: { guides: Guide[] }) {
	const all = useGuideCopy();
	const hash = useSyncExternalStore(subscribe, () => window.location.hash.slice(1), () => "");
	const [query, setQuery] = useState("");
	const index = Math.max(0, guides.findIndex(g => g.id === hash));
	const current = guides[index];
	const results = guides.filter(g => matches(g, query));
	const groups = [...new Set(results.map(g => g.group))];

	function open(guide: Guide) {
		setQuery("");
		window.location.hash = guide.id;
		document.getElementById("guide-start")?.scrollIntoView({ block: "start" });
	}

	return (
		<div className="@container min-w-0 space-y-5 pb-8">
			<header className="flex flex-wrap items-center gap-3">
				<div className="grid size-11 place-items-center rounded-xl bg-primary/10 text-primary"><BookOpen /></div>
				<div>
					<h1 className="text-2xl font-semibold tracking-tight">Help Center</h1>
					<p className="text-sm text-muted-foreground">{guides.length} page guides</p>
				</div>
				<Button variant="outline" onClick={() => all.copy(allGuidesText(guides))} aria-live="polite">
					{all.status === "copied" ? <><Check />Copied all {guides.length} guides</> : <><Copy />Copy all guides for AI</>}
				</Button>
				<div className="flex w-full flex-wrap items-center gap-3 rounded-xl border bg-card px-4 py-3 @2xl:ml-auto @2xl:w-auto">
					<div className="mr-auto">
						<p className="text-xs font-medium text-muted-foreground">Shop Counter support</p>
						<a className="text-xl font-semibold tabular-nums hover:underline" href="tel:03152666263">0315-2666263</a>
					</div>
					<Button nativeButton={false} render={<a href="tel:03152666263" />}>Call</Button>
					<Button variant="outline" nativeButton={false} render={<a href="https://wa.me/923152666263" target="_blank" rel="noreferrer" />}>WhatsApp</Button>
				</div>
			</header>
			{all.status === "manual" && <label className="block text-sm">Copy all guides manually
				<textarea readOnly autoFocus onFocus={e => e.target.select()} value={allGuidesText(guides)} className="mt-2 h-40 w-full rounded-lg border p-3" />
			</label>}
			<div className="grid items-start gap-5 @3xl:grid-cols-[16rem_minmax(0,1fr)]">
				<Card className="min-w-0 gap-3 rounded-xl p-3 shadow-none @3xl:sticky @3xl:top-20">
					<div className="relative">
						<Search className="absolute left-3 top-3 size-4 text-muted-foreground" />
						<Input aria-label="Search all guides" placeholder="Search all guides" className="h-10 px-9"
							value={query} onChange={e => setQuery(e.target.value)}
							onKeyDown={e => {
								if (e.key === "Escape") setQuery("");
								if (e.key === "Enter" && results.length) open(results.find(g => g.title.toLowerCase().includes(query.trim().toLowerCase())) ?? results[0]);
							}} />
						{query && <Button size="icon" variant="ghost" className="absolute right-1 top-1 size-8" aria-label="Clear search" onClick={() => setQuery("")}><X /></Button>}
					</div>
					<nav aria-label="Page guides" className="max-h-60 space-y-4 overflow-y-auto pr-1 @3xl:max-h-[calc(100dvh-15rem)]">
						{!results.length && <p role="status" className="p-3 text-sm text-muted-foreground">No matches. Try a product, payment or page name.</p>}
						{groups.map(group => <div key={group}>
							<h2 className="mb-1 px-3 text-xs font-semibold text-muted-foreground">{group}</h2>
							{results.filter(g => g.group === group).map(g =>
								<button key={g.id} onClick={() => open(g)} aria-current={g === current ? "page" : undefined}
									className="block w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-muted aria-[current=page]:bg-primary/10 aria-[current=page]:font-semibold aria-[current=page]:text-primary">
									{g.title}
								</button>)}
						</div>)}
					</nav>
				</Card>
				<div id="guide-start" className="min-w-0 scroll-mt-20">
					<Article key={current.id} guide={current} />
					<nav aria-label="Adjacent guides" className="mt-4 flex justify-between gap-3 text-sm font-medium">
						{index > 0 && <button className="flex items-center gap-2 text-left hover:text-primary" onClick={() => open(guides[index-1])}><ArrowLeft className="size-4 shrink-0" />{guides[index-1].title}</button>}
						{index < guides.length-1 && <button className="ml-auto flex items-center gap-2 text-right hover:text-primary" onClick={() => open(guides[index+1])}>{guides[index+1].title}<ArrowRight className="size-4 shrink-0" /></button>}
					</nav>
				</div>
			</div>
		</div>
	);
}

function Article({ guide }: { guide: Guide }) {
	const {status, copy} = useGuideCopy();
	const [intro, ...parts] = guide.markdown.split("\n## ");
	const sections = parts.map(part => {
		const [heading, ...lines] = part.trim().split("\n");
		return {heading, lines: lines.filter(Boolean)};
	});

	return <Card className="gap-6 rounded-xl p-5 shadow-none @3xl:p-7">
		<div className="flex flex-wrap items-center justify-between gap-3">
			<Badge variant="secondary">{guide.group}</Badge>
			<div className="flex flex-wrap gap-2">
				{guide.href && <Button size="sm" variant="outline" nativeButton={false} render={<Link href={guide.href} />}>Open page <ArrowUpRight /></Button>}
				<Button size="sm" onClick={() => copy(guide.markdown)} aria-live="polite">{status === "copied" ? <><Check />Copied</> : <><Copy />Copy page for AI</>}</Button>
			</div>
		</div>
		{status === "manual" && <label className="text-sm">Copy this guide manually
			<textarea readOnly autoFocus onFocus={e => e.target.select()} value={guide.markdown} className="mt-2 h-40 w-full rounded-lg border p-3" />
		</label>}
		<div>
			<h2 className="text-2xl font-semibold tracking-tight">{guide.title}</h2>
			<p className="mt-2 max-w-prose leading-7 text-muted-foreground">{intro.split("\n").slice(1).join(" ").trim()}</p>
		</div>
		<nav aria-label="On this page" className="flex flex-wrap gap-x-5 gap-y-2 border-y py-3 text-sm">
			{sections.map(({heading},i) => <button key={heading} className="font-medium text-primary hover:underline"
				onClick={() => document.getElementById("section-"+i)?.scrollIntoView()}>{heading}</button>)}
		</nav>
		{sections.map(({heading, lines},i) => <section key={heading} id={"section-"+i}
			className={"scroll-mt-20 space-y-3 " + (heading === "Example" ? "rounded-xl bg-muted/60 p-4" : "")}>
			<h3 className="font-semibold">{heading}</h3>
			{lines[0]?.startsWith("1. ") ? <ol className="space-y-3">
				{lines.map((line,n) => <li key={line} className="flex gap-3 text-sm leading-6">
					<span className="grid size-6 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-semibold text-primary">{n+1}</span>
					<span className="max-w-prose">{line.replace(/^\d+\. /,"")}</span>
				</li>)}
			</ol> : lines.map(line => <p key={line} className="max-w-prose text-sm leading-6">{line}</p>)}
		</section>)}
	</Card>;
}
