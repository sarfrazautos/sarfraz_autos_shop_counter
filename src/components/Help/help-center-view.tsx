"use client";

import { BRANCH_DISPLAY_NAME } from "@/lib/branch-config";
import { useState } from "react";
import Link from "next/link";
import {
	Activity, Check, ChevronDown, CircleHelp, Copy, Headphones, MessageCircle,
	Package, PhoneCall, Printer, Search, Tags, Lightbulb, TriangleAlert,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";

const DEVELOPER_PHONE = "03152666263";
const DEVELOPER_PHONE_FORMATTED = "0315-2666263";
const DEVELOPER_WHATSAPP_LINK =
	"https://wa.me/923152666263?text=Salam%20Developer%2C%20I%20am%20contacting%20from%20Sarfraz%20Autos%20Shop%20Counter%20regarding%3A";

const topics = [
	{
		icon: Printer,
		question: "How do I print a receipt or invoice?",
		answer: "In Orders & Sales, open the invoice and select Print. Choose your printer and match the paper size to the receipt or A4 invoice.",
	},
	{
		icon: Tags,
		question: "How do I update multiple prices?",
		answer: "In Price Updater, filter the products and enter the increase or decrease in rupees or percent. Select Preview changes, check the selected products, then choose Apply prices.",
	},
	{
		icon: Package,
		question: "How do branch transfers affect stock?",
		answer: "Sending a transfer reduces stock at this shop. Stock at the receiving shop increases when staff import the transfer file there.",
	},
	{
		icon: TriangleAlert,
		question: "What if I see an error or missing data?",
		answer: "Note the page, time and last action. If a payment or sale seems missing, check the records before trying again. Send support a screenshot or short video with private details hidden.",
	},
	{
		icon: Lightbulb,
		question: "How do I request a feature or report?",
		answer: "Message support with the task you want to complete, the page you use and an example of the result you need.",
	},
];

export function HelpCenterView() {
	const [search, setSearch] = useState("");
	const [open, setOpen] = useState<string | null>(topics[0].question);
	const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
	const query = search.trim().toLowerCase();
	const matches = topics.filter(({ question, answer }) =>
		(question + " " + answer).toLowerCase().includes(query)
	);

	async function copyNumber() {
		try {
			await navigator.clipboard.writeText(DEVELOPER_PHONE);
			setCopyState("copied");
		} catch {
			setCopyState("failed");
		}
	}

	return (
		<div className="@container flex w-full min-w-0 flex-col gap-5 pb-6">
			<header className="flex flex-wrap items-center justify-between gap-3">
				<div className="flex items-center gap-3">
					<div className="grid size-11 place-items-center rounded-xl bg-primary/10 text-primary">
						<CircleHelp className="size-6" />
					</div>
					<h1 className="text-2xl font-semibold tracking-tight">Help center</h1>
				</div>
				<Button variant="outline" render={<Link href="/dashboard/system-health" />}>
					<Activity /> System health
				</Button>
			</header>

			<div className="grid grid-cols-1 items-start gap-5 @4xl:grid-cols-[minmax(0,1fr)_320px]">
				<Card className="min-w-0 gap-0 rounded-xl py-0 shadow-none">
					<div className="space-y-4 border-b p-5">
						<h2 className="text-base font-semibold">Common questions</h2>
						<div className="relative">
							<Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
							<Input type="search" aria-label="Search questions and answers" placeholder="Search invoices, prices, stock..." className="h-10 pl-9"
								value={search} onChange={event => setSearch(event.target.value)} />
						</div>
					</div>
					<div className="divide-y">
						{matches.map(({ icon: Icon, question, answer }) => (
							<Collapsible key={question} open={open === question}
								onOpenChange={expanded => setOpen(expanded ? question : null)}>
								<CollapsibleTrigger className="group flex w-full cursor-pointer items-center gap-3 px-5 py-4 text-left text-sm font-medium hover:bg-muted/40 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
									<span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
										<Icon className="size-4" />
									</span>
									{question}
									<ChevronDown className="ml-auto size-4 shrink-0 text-muted-foreground transition-transform group-aria-expanded:rotate-180" />
								</CollapsibleTrigger>
								<CollapsibleContent className="max-w-3xl px-5 pb-5 text-sm leading-6 text-muted-foreground @sm:pl-16">
									{answer}
								</CollapsibleContent>
							</Collapsible>
						))}
						{!matches.length && (
							<div className="space-y-3 p-8 text-center">
								<p role="status" className="text-sm text-muted-foreground">No matching questions</p>
								<Button variant="outline" size="sm" onClick={() => setSearch("")}>Clear search</Button>
							</div>
						)}
					</div>
				</Card>
				<aside className="grid min-w-0 gap-5">
					<Card className="gap-4 rounded-xl p-5 shadow-none">
						<h2 className="flex items-center gap-2 text-base font-semibold"><Headphones className="size-5 text-primary" /> Contact support</h2>
						<div className="flex items-center justify-between rounded-lg bg-muted/60 px-3 py-2">
							<span className="select-all font-medium tabular-nums">{DEVELOPER_PHONE_FORMATTED}</span>
							<Button variant="ghost" size="icon-sm" aria-label="Copy support number" onClick={copyNumber}>
								{copyState === "copied" ? <Check /> : <Copy />}
							</Button>
						</div>
						{copyState !== "idle" && (
							<p role="status" className="text-xs text-muted-foreground">
								{copyState === "copied" ? "Number copied" : "Select the number to copy it manually."}
							</p>
						)}
						<div className="flex flex-wrap gap-2">
							<Button className="flex-1" render={<a href={DEVELOPER_WHATSAPP_LINK} target="_blank" rel="noreferrer" />}>
								<MessageCircle /> WhatsApp
							</Button>
							<Button variant="outline" className="flex-1" render={<a href={"tel:" + DEVELOPER_PHONE} />}>
								<PhoneCall /> Call
							</Button>
						</div>
					</Card>
					<Card className="gap-3 rounded-xl p-5 shadow-none">
						<h2 className="text-base font-semibold">Shop details</h2>
						<dl className="divide-y text-sm">
							{[["Branch", BRANCH_DISPLAY_NAME], ["Receipts", "80 mm thermal or A4"], ["Parts warranty", "7-day checking"]].map(([label, value]) => (
								<div key={label} className="flex flex-wrap justify-between gap-2 py-3 last:pb-0">
									<dt className="text-muted-foreground">{label}</dt>
									<dd className="font-medium">{value}</dd>
								</div>
							))}
						</dl>
					</Card>
				</aside>
			</div>
		</div>
	);
}
