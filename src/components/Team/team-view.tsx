"use client";

import { BRANCH_DISPLAY_NAME } from "@/lib/branch-config";
import { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import { fetchTeamMembers, createTeamMember, deleteTeamMember } from "@/lib/api/team/team-api";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Spinner } from "@/components/ui/spinner";
import { Search, RotateCcw, Users } from "lucide-react";
import { type TeamMember } from "./types";
import { TeamStats } from "./team-stats";
import { TeamCard } from "./team-card";
import { AddMemberSheet } from "./add-member-sheet";

export function TeamView() {
	const queryClient = useQueryClient();

	const selectedBranch = "all";
	const [role, setRole] = useState("");
	const [searchQuery, setSearchQuery] = useState("");

	const { data: teamData, isLoading, isError, refetch } = useQuery({
		queryKey: queryKeys.team.list(selectedBranch),
		queryFn: () => fetchTeamMembers(selectedBranch),
		staleTime: 1000 * 60 * 5,
	});

	const members = useMemo<TeamMember[]>(() => (teamData?.data ?? []).map(m => ({
		...m,
		branchId: "main",
		branch: BRANCH_DISPLAY_NAME,
		status: m.status as TeamMember["status"],
		avatarUrl: m.avatarUrl || undefined,
		joinedDate: m.joinedDate ? new Date(m.joinedDate).toLocaleDateString("en-GB", { month: "short", year: "numeric" }) : "",
	})), [teamData]);

	const roles = [...new Set(members.map(m => m.role).filter(Boolean))].sort((a, b) => a.localeCompare(b));

	const addMutation = useMutation({
		mutationFn: (payload: any) => createTeamMember(payload),
		onError: (error) => window.alert(error.message),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: queryKeys.team.all });
			queryClient.invalidateQueries({ queryKey: queryKeys.attendance.all });
		},
	});

	const deleteMut = useMutation({
		mutationFn: (id: string) => deleteTeamMember(id),
		onError: (error) => window.alert(error.message),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: queryKeys.team.all });
			queryClient.invalidateQueries({ queryKey: queryKeys.attendance.all });
		},
	});

	const handleAddMember = (newMember: TeamMember) => {
		addMutation.mutate({
			name: newMember.name,
			role: newMember.role,
			email: newMember.email,
			phone: newMember.phone,
			branchId: newMember.branchId,
			status: newMember.status,
			avatarUrl: newMember.avatarUrl,
		});
	};

	const handleDeleteMember = (id: string) => {
		deleteMut.mutate(id);
	};

	const query = searchQuery.trim().toLowerCase();
	const filteredMembers = members.filter(member =>
		(!role || member.role === role) && (!query ||
			[member.name, member.role, member.email, member.phone, member.branch]
				.some(value => value?.toLowerCase().includes(query)))
	);

	return (
		<div className="@container flex w-full min-w-0 flex-col gap-5 pb-8">
			<header className="flex flex-wrap items-center justify-between gap-3">
				<div className="flex items-center gap-3">
					<div className="grid size-11 place-items-center rounded-xl bg-primary/10 text-primary"><Users className="size-6" /></div>
					<div>
						<h1 className="text-2xl font-semibold tracking-tight">Team</h1>
						<TeamStats total={teamData?.data.length} shown={filteredMembers.length} />
					</div>
				</div>
				<AddMemberSheet onAddMember={handleAddMember} />
			</header>
			<Card className="min-w-0 gap-0 py-0">
				<div className="flex flex-wrap items-center gap-3 border-b p-4">
					<div className="relative min-w-0 flex-[2_1_18rem]">
						<Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
						<Input type="search" aria-label="Search team" placeholder="Search by name, role, email or phone"
							value={searchQuery} onChange={e => setSearchQuery(e.target.value)} className="h-9 pl-9" />
					</div>
					<Select value={role} onValueChange={v => setRole(v ?? "")}>
						<SelectTrigger aria-label="Filter by role" className="h-9! min-w-0 flex-1 basis-44">
							<SelectValue>{role || "All roles"}</SelectValue>
						</SelectTrigger>
						<SelectContent>
							<SelectItem value="">All roles</SelectItem>
							{roles.map(value => <SelectItem key={value} value={value}>{value}</SelectItem>)}
						</SelectContent>
					</Select>
					<Button variant="ghost" disabled={!searchQuery && !role} onClick={() => { setSearchQuery(""); setRole(""); }}>
						<RotateCcw />Reset
					</Button>
				</div>
				{isLoading ? (
					<div role="status" className="flex justify-center gap-2 py-16 text-sm text-muted-foreground"><Spinner />Loading team...</div>
				) : isError ? (
					<div role="alert" className="flex flex-col items-center gap-3 py-16">
						Could not load team members.
						<Button variant="outline" onClick={() => refetch()}>Try again</Button>
					</div>
				) : filteredMembers.length ? (
					<Table>
						<TableHeader>
							<TableRow className="bg-muted/40 hover:bg-muted/40 [&>th]:h-11 [&>th]:px-4 [&>th]:text-muted-foreground">
								<TableHead>Member</TableHead>
								<TableHead className="hidden @3xl:table-cell">Role</TableHead>
								<TableHead className="hidden @xl:table-cell">Contact</TableHead>
								<TableHead className="hidden @3xl:table-cell">Joined</TableHead>
								<TableHead className="w-16 text-right">Actions</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{filteredMembers.map(member => <TeamCard key={member.id} member={member} onDelete={handleDeleteMember} />)}
						</TableBody>
					</Table>
				) : (
					<div role="status" className="py-16 text-center text-sm text-muted-foreground">
						<Users className="mx-auto mb-3 size-7" />
						{members.length ? "No members match these filters." : "No team members yet."}
					</div>
				)}
			</Card>
		</div>
	);
}
