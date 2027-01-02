"use client";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import { fetchRiders, addRider, deleteRider, type RiderItem } from "@/lib/api/riders/riders-api";
import {
    Bike,
    Store, MapPinned, Search, LocateFixed, Ellipsis, Link2Off,
    Copy,
    Check,
    Plus,
    ExternalLink,
    RefreshCw,
    Send,
    Navigation,
    Trash2,
    AlertTriangle,
    Loader2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from "@/components/ui/dialog";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "@/components/ui/toast";

import RiderMap from "./Map";
import type { MapViewProps } from "@/components/ui/map";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";

const statusLabels = { idle: "Available", en_route_delivery: "En route", offline: "Offline" };
const dots = { idle: "bg-emerald-600", en_route_delivery: "bg-amber-500", offline: "bg-slate-400" };

export function RiderDispatchPanel() {
    const queryClient = useQueryClient();
    const [copiedRiderId, setCopiedRiderId] = useState<string | null>(null);
    const [isAddOpen, setIsAddOpen] = useState(false);

    // Form state for adding new rider
    const [name, setName] = useState("");
    const [phone, setPhone] = useState("");
    const [vehicleNumber, setVehicleNumber] = useState("");

    const {
        data: ridersData,
        isLoading,
        isError,
        isRefetching,
        refetch,
    } = useQuery({
        queryKey: queryKeys.riders.all,
        queryFn: () => fetchRiders(),
        refetchInterval: 20_000, // poll every 20s to avoid keeping serverless DB awake continuously
    });

    const riders: RiderItem[] = ridersData?.data || [];

    const addRiderMutation = useMutation({
        mutationFn: addRider,
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: queryKeys.riders.all });
            setIsAddOpen(false);
            setName("");
            setPhone("");
            setVehicleNumber("");
            toast.add({
                title: "Rider Added",
                description: "New delivery rider registered into fleet.",
                type: "success",
            });
        },
        onError: (err) => {
            toast.add({
                title: "Failed to Add Rider",
                description: err.message || "An error occurred",
                type: "error",
            });
        },
    });

    const [riderToDelete, setRiderToDelete] = useState<RiderItem | null>(null);

    const deleteRiderMutation = useMutation({
        mutationFn: (riderId: string) => deleteRider(riderId),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: queryKeys.riders.all });
            setRiderToDelete(null);
            toast.add({
                title: "Rider Deleted",
                description: "Delivery rider removed from fleet.",
                type: "success",
            });
        },
        onError: (err) => {
            toast.add({
                title: "Failed to Delete Rider",
                description: err.message || "An error occurred",
                type: "error",
            });
        },
    });

    async function changeLink(rider: RiderItem, action: "replace" | "revoke") {
        if (!window.confirm(action === "replace" ? "Create a 24-hour link? This stops all previous links for this rider." : "Stop all tracking links for this rider?")) return;
        try {
            const res = await fetch("/api/riders/" + encodeURIComponent(rider.id) + "/link", {
                method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action })
            });
            if (!res.ok) throw new Error();
            if (action === "revoke") {
                toast.add({ title: "Tracking links stopped", type: "success" });
                return;
            }
            return window.location.origin + "/rider/" + encodeURIComponent(rider.id) + "#token=" + (await res.json()).token;
        } catch {
            toast.add({ title: "Could not update tracking link", type: "error" });
        }
    }

    const handleCopyLink = async (rider: RiderItem) => {
        const url = await changeLink(rider, "replace");
        if (!url) return;
        try { await navigator.clipboard.writeText(url); }
        catch { window.prompt("Copy this private link", url); return; }
        setCopiedRiderId(rider.id);
        setTimeout(() => setCopiedRiderId(null), 2500);

        toast.add({
            title: "Tracking Link Copied!",
            description: `Copied link for ${rider.name}. Share via WhatsApp or SMS.`,
            type: "success",
        });
    };

    const handleWhatsAppLink = async (rider: RiderItem) => {
        const link = await changeLink(rider, "replace");
        if (!link) return;
        const cleanPhone = rider.phone.replace(/[^0-9]/g, "");
        const formattedPhone = cleanPhone.startsWith("0")
            ? `92${cleanPhone.slice(1)}`
            : cleanPhone;

        const message = encodeURIComponent(
            `Assalam-o-Alaikum ${rider.name},\n\nPlease open your Sarfraz Autos Live Delivery Tracking link and tap "START LIVE TRACKING":\n👉 ${link}\n\nKeep this tab open while on delivery.`
        );

        window.location.assign(`https://wa.me/${formattedPhone}?text=${message}`);
    };

    const handleCreateRider = (e: React.FormEvent) => {
        e.preventDefault();
        if (!name.trim() || !phone.trim() || !vehicleNumber.trim()) {
            toast.add({
                title: "Missing Fields",
                description: "Name, phone, and vehicle number are required.",
                type: "error",
            });
            return;
        }

        addRiderMutation.mutate({
            name: name.trim(),
            phone: phone.trim(),
            vehicleNumber: vehicleNumber.trim().toUpperCase(),
            currentStatus: "idle",
        });
    };

    const [search, setSearch] = useState("");
    const [map, setMap] = useState<Parameters<NonNullable<MapViewProps["onReady"]>>[0] | null>(null);
    const term = search.trim().toLowerCase();
    const visible = riders.filter(r => [r.name, r.phone, r.vehicle].join(" ").toLowerCase().includes(term));

    return (
        <div className="@container flex min-w-0 w-full flex-col gap-5 pb-6">
            <header className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                    <div className="grid size-11 place-items-center rounded-xl bg-primary/10 text-primary">
                        <MapPinned className="size-6" />
                    </div>
                    <h1 className="text-2xl font-semibold tracking-tight">Map tracking</h1>
                </div>
                <div className="flex items-center gap-2">
                    <Button variant="outline" disabled={isLoading || isRefetching} onClick={() => refetch()}>
                        <RefreshCw className={isRefetching ? "animate-spin" : ""} /> Refresh
                    </Button>
                    <Dialog open={isAddOpen} onOpenChange={setIsAddOpen}>
                        <DialogTrigger
                            render={
                                <Button>
                                    <Plus className="size-3.5" />
                                    Add Rider
                                </Button>
                            }
                        />
                        <DialogContent className="sm:max-w-[425px]">
                            <form onSubmit={handleCreateRider}>
                                <DialogHeader>
                                    <DialogTitle>Add rider</DialogTitle>
                                    <DialogDescription>
                                        Enter contact and vehicle details.
                                    </DialogDescription>
                                </DialogHeader>
                                <div className="grid gap-3.5 py-4">
                                    <div className="grid gap-1.5">
                                        <Label htmlFor="rider-name">Rider Full Name *</Label>
                                        <Input
                                            id="rider-name"
                                            placeholder="e.g. Tariq Mehmood"
                                            value={name}
                                            onChange={(e) => setName(e.target.value)}
                                            required
                                        />
                                    </div>
                                    <div className="grid gap-1.5">
                                        <Label htmlFor="rider-phone">WhatsApp / Mobile Number *</Label>
                                        <Input
                                            id="rider-phone"
                                            placeholder="e.g. 0300-1234567"
                                            value={phone}
                                            onChange={(e) => setPhone(e.target.value)}
                                            required
                                        />
                                    </div>
                                    <div className="grid gap-1.5">
                                        <Label htmlFor="rider-vehicle">Motorcycle Registration / Plate *</Label>
                                        <Input
                                            id="rider-vehicle"
                                            placeholder="e.g. KHI-8891"
                                            value={vehicleNumber}
                                            onChange={(e) => setVehicleNumber(e.target.value)}
                                            required
                                        />
                                    </div>
                                </div>
                                <DialogFooter>
                                    <Button
                                        type="button"
                                        variant="outline"
                                        onClick={() => setIsAddOpen(false)}
                                    >
                                        Cancel
                                    </Button>
                                    <Button type="submit" disabled={addRiderMutation.isPending}>
                                        {addRiderMutation.isPending ? "Registering..." : "Save Rider"}
                                    </Button>
                                </DialogFooter>
                            </form>
                        </DialogContent>
                    </Dialog>
                </div>
            </header>
            {isError && <p role="alert" className="text-sm text-destructive">
                Could not refresh riders. {ridersData && "Showing the last available data."} Try refreshing again.
            </p>}
            <div className="grid grid-cols-1 gap-4 @5xl:grid-cols-[minmax(0,1fr)_360px] @5xl:h-[clamp(510px,calc(100dvh-12rem),900px)]">
                <Card className="h-[55dvh] min-h-96 gap-0 overflow-hidden py-0 @5xl:h-full">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-4 py-3 text-xs font-medium">
                        <span className="flex items-center gap-2"><Store className="size-4 text-primary" /> Shop</span>
                        {Object.entries(statusLabels).map(([key, label]) => (
                            <span key={key} className="flex items-center gap-2">
                                <span className={"size-2 rounded-full " + dots[key as RiderItem["status"]]} />
                                {label} <strong className="tabular-nums">{ridersData ? riders.filter(r => r.status === key).length : "-"}</strong>
                            </span>
                        ))}
                    </div>
                    <div id="rider-map" className="flex min-h-0 flex-1 flex-col">
                        <RiderMap riders={riders} onReady={setMap} />
                    </div>
                </Card>
                <Card className="min-h-0 gap-0 overflow-hidden py-0">
                    <div className="space-y-3 border-b p-4">
                        <div className="flex items-center gap-2">
                            <Bike className="size-5 text-muted-foreground" />
                            <h2 className="font-semibold">Riders</h2>
                            {ridersData && <Badge variant="secondary">{visible.length}</Badge>}
                            <span className="ml-auto text-xs text-muted-foreground">Refreshes every 20s</span>
                        </div>
                        <div className="relative">
                            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                            <Input type="search" aria-label="Search riders" className="pl-9" placeholder="Name, phone or vehicle" value={search} onChange={e => setSearch(e.target.value)} />
                        </div>
                    </div>
                    <div className="min-h-0 divide-y @5xl:overflow-y-auto">
                        {isLoading ? (
                            <div role="status" className="flex justify-center gap-2 p-8 text-sm"><Loader2 className="size-4 animate-spin" /> Loading riders</div>
                        ) : !visible.length && ridersData ? (
                            <p className="p-8 text-center text-sm text-muted-foreground">{term ? "No matching riders" : "No riders added yet"}</p>
                        ) : visible.map(r => (
                            <article key={r.id} className="space-y-3 p-4 text-sm [overflow-wrap:anywhere]">
                                <div className="flex items-start justify-between gap-2">
                                    <div className="space-y-1">
                                        <h3 className="font-semibold">{r.name}</h3>
                                        <p className="text-xs text-muted-foreground">{r.phone} &middot; {r.vehicle}</p>
                                    </div>
                                    <Badge variant="outline" className="gap-1.5">
                                        <span className={"size-2 rounded-full " + dots[r.status]} />
                                        {statusLabels[r.status]}
                                    </Badge>
                                </div>
                                <div className="flex items-center justify-between gap-1">
                                    <span className="text-xs text-muted-foreground">Last update {r.lastPing}</span>
                                    <Button size="sm" variant="ghost" disabled={!map} onClick={() => {
                                        map?.jumpTo({ center: [r.lng, r.lat], zoom: 15 });
                                        document.getElementById("rider-map")?.scrollIntoView({ block: "nearest" });
                                    }}>
                                        <LocateFixed /> Show on map
                                    </Button>
                                </div>
                                {r.destinationName && (
                                    <div className="bg-primary/5 border border-primary/15 rounded-md p-2 text-xs flex items-center justify-between">
                                        <div className="flex items-center gap-1.5">
                                            <Navigation className="size-3.5 text-primary shrink-0" />
                                            <div>
                                                <p className="font-medium text-foreground">
                                                    {r.destinationName}
                                                </p>
                                                <p className="text-[10px] text-muted-foreground">
                                                    {r.destinationCity} {r.activeInvoiceNumber ? `• ${r.activeInvoiceNumber}` : ""}
                                                </p>
                                            </div>
                                        </div>
                                    </div>
                                )}
                                <div className="flex flex-wrap gap-2">
                                    <Button className="flex-1" size="sm" variant="outline" onClick={() => handleCopyLink(r)}>
                                        {copiedRiderId === r.id ? <><Check /> Copied</> : <><Copy /> Copy link</>}
                                    </Button>
                                    <Button className="flex-1" size="sm" variant="outline" onClick={() => handleWhatsAppLink(r)}>
                                        <Send /> WhatsApp
                                    </Button>
                                    <DropdownMenu>
                                        <DropdownMenuTrigger render={<Button size="icon-sm" variant="outline" aria-label={"Actions for " + r.name} />}>
                                            <Ellipsis />
                                        </DropdownMenuTrigger>
                                        <DropdownMenuContent align="end">
                                            <DropdownMenuItem render={<a href={"/rider/" + r.id} target="_blank" rel="noreferrer" />}>
                                                <ExternalLink /> Open rider app
                                            </DropdownMenuItem>
                                            <DropdownMenuItem onClick={() => changeLink(r, "revoke")}><Link2Off /> Stop tracking links</DropdownMenuItem>
                                            <DropdownMenuSeparator />
                                            <DropdownMenuItem variant="destructive" onClick={() => setRiderToDelete(r)}><Trash2 /> Delete rider</DropdownMenuItem>
                                        </DropdownMenuContent>
                                    </DropdownMenu>
                                </div>
                            </article>
                        ))}
                    </div>
                </Card>
            </div>
            <AlertDialog
                open={!!riderToDelete}
                onOpenChange={(open) => !open && setRiderToDelete(null)}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <div className="flex size-10 items-center justify-center rounded-full bg-destructive/10 text-destructive mb-2">
                            <AlertTriangle className="size-5" />
                        </div>
                        <AlertDialogTitle>Are you sure you want to delete this rider?</AlertDialogTitle>
                        <AlertDialogDescription>
                            This will remove <span className="font-semibold text-foreground">{riderToDelete?.name}</span> ({riderToDelete?.vehicle || "Rider"}) from the delivery fleet.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel onClick={() => setRiderToDelete(null)} className="cursor-pointer">
                            Cancel
                        </AlertDialogCancel>
                        <AlertDialogAction
                            onClick={() => {
                                if (riderToDelete) {
                                    deleteRiderMutation.mutate(riderToDelete.id);
                                }
                            }}
                            className="bg-red-600 hover:bg-red-700 text-white font-medium cursor-pointer"
                        >
                            {deleteRiderMutation.isPending ? (
                                <>
                                    <Loader2 className="size-3.5 animate-spin mr-1.5" />
                                    Deleting...
                                </>
                            ) : (
                                "Yes, Delete Rider"
                            )}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}
