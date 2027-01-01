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
	Lock,
} from "lucide-react";
import { correctionFetch } from "@/lib/api/correction";
import { Checkbox } from "@/components/ui/checkbox";
import { SCHEME_OVERRIDE } from "@/lib/scheme-permission";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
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

const schemeLabel = "Allow Manual Scheme Override";

function SchemePermission({ pages, onChange }: { pages: string[]; onChange: (pages: string[]) => void }) {
	const enabled = pages.includes("counter");
	return (
		<label className={`flex items-start gap-2.5 rounded-lg border p-3 ${enabled ? "cursor-pointer bg-muted/20" : "opacity-60"}`}>
			<Checkbox
				className="mt-0.5"
				disabled={!enabled}
				checked={enabled && pages.includes(SCHEME_OVERRIDE)}
				onCheckedChange={checked => onChange(checked
					? [...pages, SCHEME_OVERRIDE]
					: pages.filter(key => key !== SCHEME_OVERRIDE))}
			/>
			<span className="space-y-1">
				<span className="block text-xs font-semibold">{schemeLabel}</span>
				<span className="block text-xs text-muted-foreground">
					{enabled ? "Change free pieces on a single bill. Prices and official offers stay unchanged." : "Select Shop Counter to enable this permission."}
				</span>
			</span>
		</label>
	);
}

const PAGE_OPTIONS = [
	{
		key: "counter",
		label: "Shop Counter",
		description: "Create counter bills & invoices",
	},
	{
		key: "orders",
		label: "Orders & Sales",
		description: "View & print branch orders (Edit/Delete hidden)",
	},
	{
		key: "sale-returns",
		label: "Sale Returns",
		description: "Process customer returns & stock credit",
	},
	{
		key: "trade-schemes",
		label: "Trade Schemes",
		description: "View, create & edit promotional trade schemes",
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
		try {
			const res = await fetch("/api/staff-access");
			const data = await res.json();
			if (res.ok && data.success) {
				setAccounts(data.accounts || []);
				setTeamMembers(data.teamMembers || []);
				setBranches(data.branches || []);
			} else {
				toast.add({
					title: "Access Error",
					description: data.error || "Unable to load staff access records.",
					type: "error",
				});
			}
		} catch {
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
			setter(current.filter(k => k !== key && !(key === "counter" && k === SCHEME_OVERRIDE)));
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

	return (
		<div className="space-y-6 max-w-6xl mx-auto">
			<div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
				<div>
					<h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
						<ShieldCheck className="size-6 text-primary" />
						Staff Access &amp; Role Control
					</h1>
					<p className="text-sm text-muted-foreground mt-0.5">
						Create branch-locked logins for employees. Only Admin-created active accounts can log in.
					</p>
				</div>
				<div className="flex items-center gap-2">
					<Badge variant="outline" className="gap-1.5 py-1 px-2.5 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20">
						<Lock className="size-3.5" />
						Active Logins: {accounts.filter((a) => a.isActive).length}
					</Badge>
				</div>
			</div>

			{/* Create New Staff Login Card */}
			<Card>
				<CardHeader>
					<CardTitle className="text-base flex items-center gap-2">
						<UserPlus className="size-4 text-primary" />
						Generate Employee Login Credentials
					</CardTitle>
					<CardDescription>
						Select an employee and choose which pages they can open.
					</CardDescription>
				</CardHeader>
				<CardContent>
					<form onSubmit={handleCreateAccount} className="space-y-4">
						<div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
							<div className="space-y-1.5">
								<label className="text-xs font-semibold text-foreground">Select Employee</label>
								<select
									value={selectedMemberId}
									onChange={(e) => handleMemberSelect(e.target.value)}
									className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
									required
								>
									<option value="">-- Choose Employee --</option>
									{availableMembers.map((m) => (
										<option key={m.id} value={m.id}>
											{m.name} ({m.role})
										</option>
									))}
								</select>
							</div>

							<div className="space-y-1.5">
								<label className="text-xs font-semibold text-foreground">Login Email</label>
								<Input
									type="email"
									placeholder="staff@shop.com"
									value={email}
									onChange={(e) => setEmail(e.target.value)}
									required
								/>
							</div>

							<div className="space-y-1.5">
								<label className="text-xs font-semibold text-foreground">Password (min 6 chars)</label>
								<div className="flex gap-1.5">
									<div className="relative flex-1">
										<Input
											type={showPassword ? "text" : "password"}
											placeholder="Enter password"
											value={password}
											onChange={(e) => setPassword(e.target.value)}
											required
											minLength={6}
											className="pr-8"
										/>
										<button
											type="button"
											onClick={() => setShowPassword(!showPassword)}
											className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
										>
											{showPassword ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
										</button>
									</div>
									<Button
										type="button"
										variant="outline"
										size="icon"
										title="Generate Strong Password"
										onClick={() => {
											setPassword(generateStrongPassword());
											setShowPassword(true);
										}}
										className="shrink-0 cursor-pointer"
									>
										<RefreshCw className="size-3.5" />
									</Button>
								</div>
							</div>

						</div>

						<div className="space-y-2">
							<label className="text-xs font-semibold text-foreground">Allowed Pages</label>
							<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
								{PAGE_OPTIONS.map((page) => {
									const checked = allowedPages.includes(page.key);
									return (
										<label
											key={page.key}
											className={`flex items-start gap-2.5 p-3 rounded-lg border cursor-pointer transition-colors ${
												checked
													? "border-primary bg-primary/5"
													: "border-border bg-card hover:bg-muted/40"
											}`}
										>
											<input
												type="checkbox"
												checked={checked}
												onChange={() => togglePage(page.key, allowedPages, setAllowedPages)}
												className="mt-0.5 accent-primary"
											/>
											<div>
												<div className="text-xs font-bold text-foreground">{page.label}</div>
												<div className="text-[11px] text-muted-foreground">{page.description}</div>
											</div>
										</label>
									);
								})}
							</div>
							<SchemePermission pages={allowedPages} onChange={setAllowedPages} />
						</div>

						<div className="flex justify-end">
							<Button type="submit" disabled={isSubmitting || availableMembers.length === 0} className="gap-1.5 cursor-pointer">
								{isSubmitting ? <Loader2 className="size-4 animate-spin" /> : <KeyRound className="size-4" />}
								Create Staff Access
							</Button>
						</div>
					</form>
				</CardContent>
			</Card>

			{/* Existing Staff Accounts Table */}
			<Card>
				<CardHeader>
					<CardTitle className="text-base">Authorized Staff Accounts</CardTitle>
					<CardDescription>
						Employees listed here can log in at /auth. Edit permissions, reset passwords, or disable access anytime.
					</CardDescription>
				</CardHeader>
				<CardContent>
					{isLoading ? (
						<div className="py-10 text-center text-sm text-muted-foreground">
							<Loader2 className="size-5 animate-spin mx-auto mb-2 text-primary" />
							Loading staff access accounts...
						</div>
					) : accounts.length === 0 ? (
						<div className="py-10 text-center text-sm text-muted-foreground">
							No staff login accounts created yet. Use the form above to grant access to an employee.
						</div>
					) : (
						<div className="rounded-lg border overflow-x-auto">
							<table className="w-full text-xs text-left">
								<thead className="bg-muted/50 text-muted-foreground font-semibold border-b">
									<tr>
										<th className="py-2.5 px-3">Employee</th>
										<th className="py-2.5 px-3">Login Email</th>
										<th className="py-2.5 px-3">Locked Branch</th>
										<th className="py-2.5 px-3">Allowed Pages</th>
										<th className="py-2.5 px-3">Status</th>
										<th className="py-2.5 px-3 text-right">Actions</th>
									</tr>
								</thead>
								<tbody className="divide-y">
									{accounts.map((acc) => (
										<tr key={acc.id} className="hover:bg-muted/20">
											<td className="py-2.5 px-3">
												<div className="font-semibold text-foreground">{acc.memberName}</div>
												<div className="text-[11px] text-muted-foreground">{acc.memberRole}</div>
											</td>
											<td className="py-2.5 px-3 font-mono text-foreground">{acc.email}</td>
											<td className="py-2.5 px-3">
												<Badge variant="outline" className="gap-1">
													<Building2 className="size-3" />
													{acc.branchShortName || acc.branchName}
												</Badge>
											</td>
											<td className="py-2.5 px-3">
												<div className="flex flex-wrap gap-1">
													{(acc.allowedPages || []).map((p) => (
														<Badge key={p} variant="secondary" className="text-[10px]">
															{p === SCHEME_OVERRIDE ? schemeLabel : PAGE_OPTIONS.find((o) => o.key === p)?.label || p}
														</Badge>
													))}
												</div>
											</td>
											<td className="py-2.5 px-3">
												{acc.isActive ? (
													<Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/20 gap-1">
														<CheckCircle2 className="size-3" />
														Active
													</Badge>
												) : (
													<Badge variant="destructive" className="gap-1">
														<Ban className="size-3" />
														Disabled
													</Badge>
												)}
											</td>
											<td className="py-2.5 px-3 text-right">
												<div className="flex items-center justify-end gap-1.5">
													<Button
														size="sm"
														variant="outline"
														onClick={() => handleToggleActive(acc)}
														className="h-7 text-[11px] cursor-pointer"
													>
														{acc.isActive ? "Disable" : "Enable"}
													</Button>
													<Button
														size="icon"
														variant="outline"
														onClick={() => openEditDialog(acc)}
														className="size-7 cursor-pointer"
														title="Edit Access"
													>
														<Pencil className="size-3.5" />
													</Button>
													<Button
														size="icon"
														variant="ghost"
														onClick={() => handleDeleteAccess(acc)}
														className="size-7 text-muted-foreground hover:text-destructive cursor-pointer"
														title="Delete Access"
													>
														<Trash2 className="size-3.5" />
													</Button>
												</div>
											</td>
										</tr>
									))}
								</tbody>
							</table>
						</div>
					)}
				</CardContent>
			</Card>

			{/* Edit Staff Access Dialog */}
			<Dialog open={!!editingAccount} onOpenChange={(open) => !open && setEditingAccount(null)}>
				<DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
					<DialogHeader>
						<DialogTitle>Edit Staff Access — {editingAccount?.memberName}</DialogTitle>
						<DialogDescription>
							Update login details or permissions.
						</DialogDescription>
					</DialogHeader>
					<div className="space-y-4 py-2">
						<div className="space-y-1.5">
							<label className="text-xs font-semibold">Login Email</label>
							<Input
								type="email"
								value={editEmail}
								onChange={(e) => setEditEmail(e.target.value)}
							/>
						</div>
						<div className="space-y-1.5">
							<label className="text-xs font-semibold">New Password (leave blank to keep current)</label>
							<Input
								type="password"
								placeholder="Enter new password (min 8 chars)"
								value={editPassword}
								onChange={(e) => setEditPassword(e.target.value)}
							/>
						</div>
						<div className="space-y-2">
							<label className="text-xs font-semibold">Allowed Pages</label>
							<div className="space-y-2">
								{PAGE_OPTIONS.map((page) => {
									const checked = editAllowedPages.includes(page.key);
									return (
										<label key={page.key} className="flex items-center gap-2 text-xs cursor-pointer">
											<input
												type="checkbox"
												checked={checked}
												onChange={() => togglePage(page.key, editAllowedPages, setEditAllowedPages)}
												className="accent-primary"
											/>
											<span className="font-semibold">{page.label}</span>
											<span className="text-muted-foreground">— {page.description}</span>
										</label>
									);
								})}
							</div>
							<SchemePermission pages={editAllowedPages} onChange={setEditAllowedPages} />
						</div>
					</div>
					<DialogFooter>
						<Button variant="outline" onClick={() => setEditingAccount(null)} className="cursor-pointer">
							Cancel
						</Button>
						<Button onClick={handleSaveEdit} disabled={isSavingEdit} className="cursor-pointer">
							{isSavingEdit && <Loader2 className="size-4 animate-spin mr-1.5" />}
							Save Changes
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</div>
	);
}
