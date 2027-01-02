"use client";

import { useState, useEffect, useCallback } from "react";
import {
	ShieldCheck,
	UserPlus,
	KeyRound,
	Eye,
	EyeOff,
	Building2,
	Trash2,
	Pencil,
	CheckCircle2,
	Ban,
	RefreshCw,
	Loader2,
	Search,
	RotateCcw,
} from "lucide-react";
import { correctionFetch } from "@/lib/api/correction";
import { Checkbox } from "@/components/ui/checkbox";
import { SCHEME_OVERRIDE, GROUP_OVERRIDE, VIEW_POINTS, isCounterOption } from "@/lib/scheme-permission";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription, SheetFooter } from "@/components/ui/sheet";
import { Table, TableHeader, TableBody, TableRow, TableCell, TableHead } from "@/components/ui/table";
import { toast } from "@/components/ui/toast";

interface StaffAccountRow {
	id: string;
	teamMemberId: string;
	email: string;
	role: string;
	branchId: string;
	allowedPages: string[];
	isActive: boolean;
	lastLoginAt: string | null;
	createdAt: string;
	memberName: string;
	memberRole: string;
	memberPhone: string;
	branchName: string;
	branchShortName: string;
}

interface TeamMemberOption {
	id: string;
	name: string;
	role: string;
	email: string;
	phone: string;
	branchId: string;
	status: string;
}

interface BranchOption {
	id: string;
	name: string;
	shortName: string;
}

const extras = [
	{key:SCHEME_OVERRIDE,label:"Allow Manual Scheme Override",note:"Change free pieces on a single bill. Prices and official offers stay unchanged."},
	{key:GROUP_OVERRIDE,label:"Change group discounts",note:"Edit or turn off group percentages for one bill. Saved rates stay unchanged."},
	{key:VIEW_POINTS,label:"View reward points",note:"See the selected customer’s points by group at the counter."},
];

function CounterPermissions({ pages, onChange }: { pages: string[]; onChange: (pages: string[]) => void }) {
	const enabled = pages.includes("counter");
	return extras.map(({key,label,note}) => (
		<label key={key} className={`flex items-start gap-2.5 rounded-lg border p-3 ${enabled ? "cursor-pointer bg-muted/20" : "opacity-60"}`}>
			<Checkbox
				className="mt-0.5"
				disabled={!enabled}
				checked={enabled && pages.includes(key)}
				onCheckedChange={checked => onChange(checked
					? [...pages, key]
					: pages.filter(option => option !== key))}
			/>
			<span className="space-y-1">
				<span className="block text-sm font-medium">{label}</span>
				<span className="block text-xs text-muted-foreground">
					{enabled ? note : "Select Shop Counter to enable this permission."}
				</span>
			</span>
		</label>
	));
}

const PAGE_OPTIONS = [
	{
		key: "counter",
		label: "Shop Counter",
		description: "Create bills and invoices",
	},
	{
		key: "orders",
		label: "Orders & Sales",
		description: "View and print orders only",
	},
	{
		key: "sale-returns",
		label: "Sale Returns",
		description: "Process returns and stock credits",
	},
	{
		key: "trade-schemes",
		label: "Trade Schemes",
		description: "View, create and edit offers",
	},
] as const;

function generateStrongPassword(): string {
	const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
	const lower = "abcdefghjkmnpqrstuvwxyz";
	const digits = "23456789";
	const symbols = "@#$%!";
	const all = upper + lower + digits + symbols;
	const rand = new Uint32Array(12);
	crypto.getRandomValues(rand);
	const required = [
		upper[rand[0] % upper.length],
		lower[rand[1] % lower.length],
		digits[rand[2] % digits.length],
		symbols[rand[3] % symbols.length],
	];
	const rest = Array.from({ length: 8 }, (_, i) => all[rand[i + 4] % all.length]);
	const chars = [...required, ...rest];
	for (let i = chars.length - 1; i > 0; i--) {
		const j = rand[i] % (i + 1);
		[chars[i], chars[j]] = [chars[j], chars[i]];
	}
	return chars.join("");
}

export function StaffAccessView() {
	const [creating, setCreating] = useState(false);
	const [search, setSearch] = useState("");
	const [status, setStatus] = useState("all");
	const [loadFailed, setLoadFailed] = useState(false);
	const [accounts, setAccounts] = useState<StaffAccountRow[]>([]);
	const [teamMembers, setTeamMembers] = useState<TeamMemberOption[]>([]);
	const [branches, setBranches] = useState<BranchOption[]>([]);
	const [isLoading, setIsLoading] = useState(true);
	const [isSubmitting, setIsSubmitting] = useState(false);

	// Create form state
	const [selectedMemberId, setSelectedMemberId] = useState("");
	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [showPassword, setShowPassword] = useState(false);
	const [branchId, setBranchId] = useState("main");
	const [allowedPages, setAllowedPages] = useState<string[]>([
		"counter",
		"orders",
		"sale-returns",
	]);

	// Edit dialog state
	const [editingAccount, setEditingAccount] = useState<StaffAccountRow | null>(null);
	const [editEmail, setEditEmail] = useState("");
	const [editPassword, setEditPassword] = useState("");
	const [editBranchId, setEditBranchId] = useState("");
	const [editAllowedPages, setEditAllowedPages] = useState<string[]>([]);
	const [isSavingEdit, setIsSavingEdit] = useState(false);

	const loadData = useCallback(async () => {
		setIsLoading(true);
		setLoadFailed(false);
		try {
			const res = await fetch("/api/staff-access");
			const data = await res.json();
			if (res.ok && data.success) {
				setAccounts(data.accounts || []);
				setTeamMembers(data.teamMembers || []);
				setBranches(data.branches || []);
			} else {
				setLoadFailed(true);
				toast.add({
					title: "Access Error",
					description: data.error || "Unable to load staff access records.",
					type: "error",
				});
			}
		} catch {
			setLoadFailed(true);
			toast.add({
				title: "Network Error",
				description: "Failed to load staff access data.",
				type: "error",
			});
		} finally {
			setIsLoading(false);
		}
	}, []);

	useEffect(() => {
		const timer = setTimeout(() => {
			void loadData();
		}, 0);
		return () => clearTimeout(timer);
	}, [loadData]);

	const assignedMemberIds = new Set(accounts.map((a) => a.teamMemberId));
	const availableMembers = teamMembers.filter((m) => !assignedMemberIds.has(m.id));

	const handleMemberSelect = (memberId: string) => {
		setSelectedMemberId(memberId);
		const member = teamMembers.find((m) => m.id === memberId);
		if (member) {
			setEmail(member.email || "");
			setBranchId(member.branchId || "main");
		}
	};

	const togglePage = (key: string, current: string[], setter: (val: string[]) => void) => {
		if (current.includes(key)) {
			setter(current.filter(k => k !== key && !(key === "counter" && isCounterOption(k))));
		} else {
			setter([...current, key]);
		}
	};

	const handleCreateAccount = async (e: React.FormEvent) => {
		e.preventDefault();
		if (!selectedMemberId) {
			toast.add({ title: "Select Employee", description: "Choose an employee first.", type: "error" });
			return;
		}
		if (allowedPages.length === 0) {
			toast.add({ title: "Select Pages", description: "Select at least one allowed page.", type: "error" });
			return;
		}

		setIsSubmitting(true);
		try {
			const res = await fetch("/api/staff-access", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					teamMemberId: selectedMemberId,
					email,
					password,
					branchId,
					allowedPages,
					isActive: true,
				}),
			});
			const data = await res.json();
			if (!res.ok || !data.success) {
				toast.add({
					title: "Creation Failed",
					description: data.error || "Could not create staff login.",
					type: "error",
				});
				return;
			}

			toast.add({
				title: "Staff Access Created",
				description: `Login credentials created for ${email}.`,
				type: "success",
			});
			setCreating(false);
			setShowPassword(false);
			setSelectedMemberId("");
			setEmail("");
			setPassword("");
			setAllowedPages(["counter", "orders", "sale-returns"]);
			loadData();
		} catch {
			toast.add({ title: "Error", description: "Failed to save staff access.", type: "error" });
		} finally {
			setIsSubmitting(false);
		}
	};

	const handleToggleActive = async (acc: StaffAccountRow) => {
		try {
			const res = await fetch("/api/staff-access", {
				method: "PATCH",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					id: acc.id,
					isActive: !acc.isActive,
				}),
			});
			const data = await res.json();
			if (res.ok && data.success) {
				toast.add({
					title: acc.isActive ? "Access Disabled" : "Access Enabled",
					description: `${acc.memberName} can ${acc.isActive ? "no longer" : "now"} log in.`,
					type: "success",
				});
				loadData();
			} else {
				toast.add({ title: "Update Failed", description: data.error || "Could not update status.", type: "error" });
			}
		} catch {
			toast.add({ title: "Error", description: "Network error updating status.", type: "error" });
		}
	};

	const openEditDialog = (acc: StaffAccountRow) => {
		setEditingAccount(acc);
		setEditEmail(acc.email);
		setEditPassword("");
		setEditBranchId(acc.branchId);
		setEditAllowedPages(Array.isArray(acc.allowedPages) ? acc.allowedPages : []);
	};

	const handleSaveEdit = async () => {
		if (!editingAccount) return;
		if (editAllowedPages.length === 0) {
			toast.add({ title: "Select Pages", description: "At least one page must be allowed.", type: "error" });
			return;
		}
		setIsSavingEdit(true);
		try {
			const res = await fetch("/api/staff-access", {
				method: "PATCH",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					id: editingAccount.id,
					email: editEmail,
					password: editPassword.trim() || "",
					branchId: editBranchId,
					allowedPages: editAllowedPages,
				}),
			});
			const data = await res.json();
			if (res.ok && data.success) {
				toast.add({
					title: "Access Updated",
					description: `Permissions updated for ${editingAccount.memberName}.`,
					type: "success",
				});
				setEditingAccount(null);
				setEditPassword("");
				setShowPassword(false);
				loadData();
			} else {
				toast.add({ title: "Update Failed", description: data.error || "Failed to update.", type: "error" });
			}
		} catch {
			toast.add({ title: "Error", description: "Failed to save changes.", type: "error" });
		} finally {
			setIsSavingEdit(false);
		}
	};

	const handleDeleteAccess = async (acc: StaffAccountRow) => {
		if (!confirm(`Revoke and delete login access for ${acc.memberName}?`)) return;
		try {
			const res = await correctionFetch(`/api/staff-access?id=${encodeURIComponent(acc.id)}`, {
				method: "DELETE",
			});
			const data = await res.json();
			if (res.ok && data.success) {
				toast.add({
					title: "Access Removed",
					description: `${acc.memberName}'s login has been deleted.`,
					type: "success",
				});
				loadData();
			} else {
				toast.add({ title: "Delete Failed", description: data.error || "Could not remove.", type: "error" });
			}
		} catch {
			toast.add({ title: "Error", description: "Network error deleting account.", type: "error" });
		}
	};

	const query = search.trim().toLowerCase();
	const visibleAccounts = accounts.filter(account =>
		(status === "all" || account.isActive === (status === "active")) &&
		(!query || [account.memberName, account.email, account.memberRole].some(value => value?.toLowerCase().includes(query)))
	);
	const employee = availableMembers.find(member => member.id === selectedMemberId);
	const editing = !!editingAccount;
	const busy = isSubmitting || isSavingEdit;
	const pages = editing ? editAllowedPages : allowedPages;
	const setPages = editing ? setEditAllowedPages : setAllowedPages;
	const branch = branches.find(item => item.id === branchId);
	const closePanel = () => {
		if (busy) return;
		setEditingAccount(null);
		setCreating(false);
		setSelectedMemberId("");
		setEmail("");
		setPassword("");
		setEditPassword("");
		setShowPassword(false);
		setAllowedPages(["counter", "orders", "sale-returns"]);
	};

	return (
		<div className="@container flex w-full min-w-0 flex-col gap-5 pb-8">
			<header className="flex flex-wrap items-center justify-between gap-3">
				<div className="flex items-center gap-3">
					<div className="grid size-11 place-items-center rounded-xl bg-primary/10 text-primary"><ShieldCheck className="size-6" /></div>
					<div>
						<h1 className="text-2xl font-semibold tracking-tight">Staff access</h1>
						{!isLoading && !loadFailed && (
							<p className="text-sm text-muted-foreground">{accounts.filter(a => a.isActive).length} active &middot; {accounts.length} total</p>
						)}
					</div>
				</div>
				<Button disabled={isLoading || loadFailed} onClick={() => setCreating(true)}><UserPlus />Create login</Button>
			</header>
			<Card className="min-w-0 gap-0 py-0">
				<div className="flex flex-wrap items-center gap-3 border-b p-4">
					<div className="relative min-w-0 flex-[2_1_18rem]">
						<Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
						<Input type="search" aria-label="Search staff accounts" placeholder="Search by name, role or email"
							value={search} onChange={e => setSearch(e.target.value)} className="h-9 pl-9" />
					</div>
					<Select value={status} onValueChange={v => { if (v) setStatus(v); }}>
						<SelectTrigger aria-label="Access status" className="h-9! min-w-0 flex-1 basis-44">
							<SelectValue>{status === "all" ? "All statuses" : status === "active" ? "Active" : "Disabled"}</SelectValue>
						</SelectTrigger>
						<SelectContent>
							<SelectItem value="all">All statuses</SelectItem>
							<SelectItem value="active">Active</SelectItem>
							<SelectItem value="disabled">Disabled</SelectItem>
						</SelectContent>
					</Select>
					<Button variant="ghost" disabled={!search && status === "all"} onClick={() => { setSearch(""); setStatus("all"); }}>
						<RotateCcw />Reset
					</Button>
				</div>
				{isLoading ? (
					<div role="status" className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
						<Loader2 className="size-4 animate-spin" />Loading staff accounts...
					</div>
				) : loadFailed ? (
					<div role="alert" className="flex flex-col items-center gap-3 py-16">
						Could not load staff accounts.
						<Button variant="outline" onClick={loadData}>Try again</Button>
					</div>
				) : !visibleAccounts.length ? (
					<div role="status" className="py-16 text-center text-sm text-muted-foreground">
						<KeyRound className="mx-auto mb-3 size-7" />
						{accounts.length ? "No accounts match these filters." : "No staff logins yet."}
					</div>
				) : (
					<Table className="min-w-[760px]">
						<TableHeader>
							<TableRow className="bg-muted/40 hover:bg-muted/40 [&>th]:h-11 [&>th]:px-4 [&>th]:text-muted-foreground">
								<TableHead>Member</TableHead>
								<TableHead>Login email</TableHead>
								<TableHead>Permissions</TableHead>
								<TableHead>Status</TableHead>
								<TableHead className="text-right">Actions</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{visibleAccounts.map(acc => (
								<TableRow key={acc.id}>
									<TableCell className="min-w-44 px-4 py-4 whitespace-normal">
										<div className="flex items-center gap-3">
											<Avatar size="lg" className="size-10 shrink-0">
												<AvatarFallback className="bg-primary/10 text-sm font-semibold text-primary">
													{acc.memberName.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase()}
												</AvatarFallback>
											</Avatar>
											<div className="wrap-anywhere">
												<div className="font-semibold">{acc.memberName}</div>
												<div className="text-xs text-muted-foreground">{acc.memberRole}</div>
											</div>
										</div>
									</TableCell>
									<TableCell className="min-w-36 px-4 whitespace-normal wrap-anywhere">
										{acc.email}
										<div className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
											<Building2 className="size-3" />{acc.branchShortName || acc.branchName || acc.branchId}
										</div>
									</TableCell>
									<TableCell className="px-4 py-3">
										<div className="flex max-w-96 min-w-36 flex-wrap gap-1.5">
											{(acc.allowedPages || []).map(key => (
												<Badge key={key} variant="secondary" className="whitespace-normal">
													{extras.find(p => p.key === key)?.label || PAGE_OPTIONS.find(p => p.key === key)?.label || key}
												</Badge>
											))}
										</div>
									</TableCell>
									<TableCell className="px-4">
										{acc.isActive
											? <Badge className="bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"><CheckCircle2 />Active</Badge>
											: <Badge variant="secondary"><Ban />Disabled</Badge>}
									</TableCell>
									<TableCell className="px-4">
										<div className="flex items-center justify-end gap-1">
											<Button size="sm" variant="outline" onClick={() => handleToggleActive(acc)}>{acc.isActive ? "Disable" : "Enable"}</Button>
											<Button size="icon" variant="ghost" title="Edit access" aria-label={"Edit access for " + acc.memberName} onClick={() => openEditDialog(acc)}><Pencil /></Button>
											<Button size="icon" variant="ghost" title="Delete access" aria-label={"Delete access for " + acc.memberName}
												className="text-muted-foreground hover:text-destructive" onClick={() => handleDeleteAccess(acc)}><Trash2 /></Button>
										</div>
									</TableCell>
								</TableRow>
							))}
						</TableBody>
					</Table>
				)}
			</Card>
			<Sheet open={creating || editing} onOpenChange={open => { if (!open) closePanel(); }}>
				<SheetContent side="right" className="w-full gap-0 overflow-y-auto sm:max-w-lg">
					<SheetHeader className="border-b p-5">
						<SheetTitle className="pr-6 text-xl font-semibold tracking-tight">{editing ? "Edit access" : "Create login"}</SheetTitle>
						<SheetDescription>{editingAccount ? editingAccount.memberName + " / " + (editingAccount.branchShortName || editingAccount.branchName || editingAccount.branchId) : "Choose a team member and their permissions."}</SheetDescription>
					</SheetHeader>
					{creating && !availableMembers.length ? (
						<p className="p-5 text-sm text-muted-foreground">{teamMembers.length ? "Every team member already has a login." : "Add a member on the Team page first."}</p>
					) : (
						<form className="flex flex-1 flex-col" onSubmit={e => {
							e.preventDefault();
							if (busy) return;
							if (editing) void handleSaveEdit();
							else void handleCreateAccount(e);
						}}>
							<div className="space-y-4 p-5">
								{!editing && (
									<div className="space-y-2">
										<label htmlFor="staff-member" className="block text-sm font-medium">Team member</label>
										<Select value={selectedMemberId || null} onValueChange={id => { if (id) handleMemberSelect(id); }}>
											<SelectTrigger id="staff-member" className="h-9! w-full">
												<SelectValue placeholder="Choose a member">{employee?.name}</SelectValue>
											</SelectTrigger>
											<SelectContent>
												{availableMembers.map(m => <SelectItem key={m.id} value={m.id}>{m.name} ({m.role})</SelectItem>)}
											</SelectContent>
										</Select>
										{employee && <p className="text-xs text-muted-foreground">Login restricted to {branch?.shortName || branch?.name || branchId}</p>}
									</div>
								)}
								<div className="space-y-2">
									<label htmlFor="staff-email" className="block text-sm font-medium">Login email</label>
									<Input id="staff-email" type="email" autoComplete="off" required value={editing ? editEmail : email}
										onChange={e => editing ? setEditEmail(e.target.value) : setEmail(e.target.value)} />
								</div>
								<div className="space-y-2">
									<label htmlFor="staff-password" className="block text-sm font-medium">{editing ? "New password" : "Password"}</label>
									<div className="flex gap-2">
										<div className="relative flex-1">
											<Input id="staff-password" type={showPassword ? "text" : "password"} autoComplete="new-password"
												placeholder="At least 8 characters" className="h-9 pr-10" required={!editing} minLength={8} maxLength={128}
												value={editing ? editPassword : password} onChange={e => editing ? setEditPassword(e.target.value) : setPassword(e.target.value)} />
											<Button type="button" variant="ghost" size="icon" className="absolute top-1/2 right-1 size-7 -translate-y-1/2"
												aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword(!showPassword)}>
												{showPassword ? <EyeOff /> : <Eye />}
											</Button>
										</div>
										{!editing && <Button type="button" variant="outline" className="h-9" onClick={() => {
											setPassword(generateStrongPassword());
											setShowPassword(true);
										}}><RefreshCw />Generate</Button>}
									</div>
									{editing && <p className="text-xs text-muted-foreground">Leave blank to keep the current password.</p>}
								</div>
								<fieldset className="space-y-2">
									<legend className="mb-2 text-sm font-medium">Allowed pages</legend>
									<div className="divide-y rounded-xl border">
										{PAGE_OPTIONS.map(page => (
											<label key={page.key} className="flex cursor-pointer items-start gap-3 p-3 hover:bg-muted/30">
												<Checkbox className="mt-0.5" checked={pages.includes(page.key)} onCheckedChange={() => togglePage(page.key, pages, setPages)} />
												<span>
													<span className="block text-sm font-medium">{page.label}</span>
													<span className="block text-xs text-muted-foreground">{page.description}</span>
												</span>
											</label>
										))}
									</div>
									<CounterPermissions pages={pages} onChange={setPages} />
								</fieldset>
							</div>
							<SheetFooter className="mt-auto flex-row justify-end border-t p-5">
								<Button type="button" variant="outline" disabled={busy} onClick={closePanel}>Cancel</Button>
								<Button type="submit" disabled={busy || (!editing && !employee) || !pages.length}>
									{busy && <Loader2 className="animate-spin" />}{editing ? "Save changes" : "Create login"}
								</Button>
							</SheetFooter>
						</form>
					)}
				</SheetContent>
			</Sheet>
		</div>
	);
}
