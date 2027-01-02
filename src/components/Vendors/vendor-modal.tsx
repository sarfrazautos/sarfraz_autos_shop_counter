"use client";

import React, { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Building2, Loader2 } from "lucide-react";
import type { VendorProfile } from "./types";

interface VendorModalProps {
	isOpen: boolean;
	onClose: () => void;
	onSave: (vendorData: Partial<VendorProfile>) => Promise<void>;
	vendorToEdit?: VendorProfile | null;
}

export function VendorModal({ isOpen, onClose, onSave, vendorToEdit }: VendorModalProps) {
	const [name, setName] = useState("");
	const [contactPerson, setContactPerson] = useState("");
	const [phone, setPhone] = useState("");
	const [email, setEmail] = useState("");
	const [city, setCity] = useState("Karachi");
	const [address, setAddress] = useState("");
	const [openingBalance, setOpeningBalance] = useState<number>(0);
	const [isSubmitting, setIsSubmitting] = useState(false);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		if (vendorToEdit) {
			setName(vendorToEdit.name || "");
			setContactPerson(vendorToEdit.contactPerson || "");
			setPhone(vendorToEdit.phone || "");
			setEmail(vendorToEdit.email || "");
			setCity(vendorToEdit.city || "Karachi");
			setAddress(vendorToEdit.address || "");
			setOpeningBalance(vendorToEdit.openingBalance || 0);
		} else {
			setName("");
			setContactPerson("");
			setPhone("");
			setEmail("");
			setCity("Karachi");
			setAddress("");
			setOpeningBalance(0);
		}
		setError(null);
	}, [vendorToEdit, isOpen]);

	if (!isOpen) return null;

	const handleSubmit = async (e: React.FormEvent) => {
		e.preventDefault();
		if (!name.trim()) {
			setError("Vendor name is required");
			return;
		}
		if (!phone.trim()) {
			setError("Vendor phone number is required");
			return;
		}

		setIsSubmitting(true);
		setError(null);

		try {
			await onSave({
				name: name.trim(),
				contactPerson: contactPerson.trim() || undefined,
				phone: phone.trim(),
				email: email.trim() || undefined,
				city: city.trim() || "Karachi",
				address: address.trim() || undefined,
				openingBalance: openingBalance || 0,
			});
			onClose();
		} catch (err: any) {
			setError(err.message || "Failed to save vendor");
		} finally {
			setIsSubmitting(false);
		}
	};

	return (
		<Dialog open={isOpen} onOpenChange={open => { if (!open && !isSubmitting) onClose(); }}>
			<DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
				<DialogHeader>
					<DialogTitle className="flex items-center gap-2">
						<Building2 className="size-5 text-primary" />{vendorToEdit ? "Edit vendor" : "Add vendor"}
					</DialogTitle>
				</DialogHeader>
				<form onSubmit={handleSubmit} className="space-y-5">
					{error && (
						<div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs">
							{error}
						</div>
					)}

					<div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
						{/* Vendor Name */}
						<div className="sm:col-span-2 space-y-1.5">
							<Label htmlFor="vendor-name">Vendor name *</Label>
							<Input
								placeholder="e.g. Crown Lifan Pakistan Ltd"
								id="vendor-name" value={name}
								onChange={(e) => setName(e.target.value)}
								className="h-9"
								required
							/>
						</div>

						{/* Contact Person */}
						<div className="space-y-1.5">
							<Label htmlFor="vendor-contactPerson">Contact person</Label>
							<Input
								placeholder="e.g. Tariq Manager"
								id="vendor-contactPerson" value={contactPerson}
								onChange={(e) => setContactPerson(e.target.value)}
								className="h-9"
							/>
						</div>

						{/* Phone */}
						<div className="space-y-1.5">
							<Label htmlFor="vendor-phone">Phone number *</Label>
							<Input
								placeholder="e.g. 0321-1234567"
								id="vendor-phone" value={phone}
								onChange={(e) => setPhone(e.target.value)}
								className="h-9"
								required
							/>
						</div>

						{/* Email */}
						<div className="space-y-1.5">
							<Label htmlFor="vendor-email">Email</Label>
							<Input
								type="email"
								placeholder="vendor@example.com"
								id="vendor-email" value={email}
								onChange={(e) => setEmail(e.target.value)}
								className="h-9"
							/>
						</div>

						{/* City */}
						<div className="space-y-1.5">
							<Label htmlFor="vendor-city">City</Label>
							<Input
								placeholder="e.g. Karachi / Lahore"
								id="vendor-city" value={city}
								onChange={(e) => setCity(e.target.value)}
								className="h-9"
							/>
						</div>

						{/* Full Address */}
						<div className="sm:col-span-2 space-y-1.5">
							<Label htmlFor="vendor-address">Address</Label>
							<Input
								placeholder="Plot #, Street, Industrial Area..."
								id="vendor-address" value={address}
								onChange={(e) => setAddress(e.target.value)}
								className="h-9"
							/>
						</div>

						{/* Opening Balance (Only for new vendors) */}
						{!vendorToEdit && (
							<div className="sm:col-span-2 space-y-1.5">
								<Label htmlFor="vendor-openingBalance">Opening balance owed (Rs.)</Label>
								<Input
									type="number"
									placeholder="0"
									id="vendor-openingBalance" value={openingBalance || ""}
									onChange={(e) => setOpeningBalance(parseFloat(e.target.value) || 0)}
									className="h-9 font-mono"
								/>

							</div>
						)}
					</div>

					<DialogFooter>
						<Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>Cancel</Button>
						<Button type="submit" disabled={isSubmitting}>
							{isSubmitting && <Loader2 className="animate-spin" />}
							{vendorToEdit ? "Save changes" : "Add vendor"}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
