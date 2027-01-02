"use client";

import { useState } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { TableCell, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Mail, Phone, Trash2, AlertTriangle } from "lucide-react";
import type { TeamMember } from "./types";

interface TeamCardProps {
	member: TeamMember;
	onDelete?: (id: string) => void;
}

export function TeamCard({ member, onDelete }: TeamCardProps) {
	const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

	const initials = member.name
		.split(" ")
		.map((part) => part[0])
		.slice(0, 2)
		.join("")
		.toUpperCase();


	const handleDelete = () => {
		onDelete?.(member.id);
		setDeleteDialogOpen(false);
	};

	const contact = (
		<div className="space-y-1">
			{member.email && <a href={"mailto:" + member.email} className="flex items-center gap-2 hover:text-primary hover:underline">
				<Mail className="size-3.5 shrink-0 text-muted-foreground" /><span className="wrap-anywhere">{member.email}</span>
			</a>}
			{member.phone && <a href={"tel:" + member.phone.replace(/\s+/g, "")} className="flex items-center gap-2 text-muted-foreground tabular-nums hover:text-primary hover:underline">
				<Phone className="size-3.5 shrink-0" />{member.phone}
			</a>}
			{!member.email && !member.phone && <span className="text-muted-foreground">No contact details</span>}
		</div>
	);

	return (
		<TableRow>
			<TableCell className="px-4 py-4 whitespace-normal">
				<div className="flex items-center gap-3">
					<Avatar size="lg" className="size-10 shrink-0">
						{member.avatarUrl && <AvatarImage src={member.avatarUrl} alt="" />}
						<AvatarFallback className="bg-primary/10 text-sm font-semibold text-primary">{initials}</AvatarFallback>
					</Avatar>
					<div className="min-w-0 wrap-anywhere">
						<div className="font-semibold">{member.name}</div>
						<div className="text-xs text-muted-foreground @3xl:hidden">
							{member.role}{member.joinedDate && <> &middot; Joined {member.joinedDate}</>}
						</div>
					</div>
				</div>
				<div className="mt-3 text-xs @xl:hidden">{contact}</div>
			</TableCell>
			<TableCell className="hidden px-4 @3xl:table-cell">
				<Badge variant="secondary" className="max-w-56 whitespace-normal wrap-anywhere">{member.role}</Badge>
			</TableCell>
			<TableCell className="hidden px-4 whitespace-normal @xl:table-cell">{contact}</TableCell>
			<TableCell className="hidden px-4 text-muted-foreground @3xl:table-cell">{member.joinedDate || "\u2014"}</TableCell>
			<TableCell className="px-4 text-right">
				<Button size="icon" variant="ghost" onClick={() => setDeleteDialogOpen(true)}
					aria-label={"Delete " + member.name} title="Delete team member"
					className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive">
					<Trash2 />
				</Button>
				<AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
					<AlertDialogContent>
						<AlertDialogHeader>
							<div className="flex size-10 items-center justify-center rounded-full bg-red-100 text-red-600 dark:bg-red-950/40 dark:text-red-400 mb-2">
								<AlertTriangle className="size-5" />
							</div>
							<AlertDialogTitle>Delete Staff Member</AlertDialogTitle>
							<AlertDialogDescription>
								Are you sure you want to delete <span className="font-semibold text-foreground">{member.name}</span> ({member.role})? This removes their login. Employees with attendance history cannot be deleted. Disable their login in Staff Access instead.
							</AlertDialogDescription>
						</AlertDialogHeader>
						<AlertDialogFooter>
							<AlertDialogCancel className="cursor-pointer">
								Cancel
							</AlertDialogCancel>
							<AlertDialogAction
								onClick={handleDelete}
								className="bg-red-600 hover:bg-red-700 text-white font-medium cursor-pointer"
							>
								Yes, Delete Staff Member
							</AlertDialogAction>
						</AlertDialogFooter>
					</AlertDialogContent>
				</AlertDialog>
			</TableCell>
		</TableRow>
	);
}
