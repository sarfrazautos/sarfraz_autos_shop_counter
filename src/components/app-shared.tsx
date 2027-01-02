import type { ReactNode } from "react";
import {
	LayoutGrid,
	Package,
	PackageSearch,
	PlusCircle,
	FileSpreadsheet,
	BadgeDollarSign,
	BadgePercent,
	ShoppingBag,
	Store,
	Users,
	MapPin,
	CalendarCheck,
	History,
	Activity,
	HardDriveDownload,
	HelpCircle,
	Bell,
	BookOpen,
	Clock,
	ShoppingCart,
	Building2,
	TrendingUp,
	Landmark,
	Scale,
	Truck,
	ArrowLeftRight,
	Wallet,
	Receipt,
	RotateCcw,
	ShieldCheck,
} from "lucide-react";
import type { AdminSessionUser } from "@/lib/session";

export type SidebarNavItem = {
	title: string;
	path?: string;
	icon?: ReactNode;
	subItems?: SidebarNavItem[];
};

export type SidebarNavGroup = {
	label?: string;
	items: SidebarNavItem[];
};

export const navGroups: SidebarNavGroup[] = [
	{
		items: [
			{
				title: "Overview",
				path: "/dashboard",
				icon: <LayoutGrid className="size-4" />,
			},
		],
	},
	{
		label: "Inventory",
		items: [
			{
				title: "Products",
				icon: <Package className="size-4" />,
				subItems: [
					{
						title: "All Products",
						path: "/dashboard/products",
						icon: <PackageSearch className="size-4" />,
					},
					{
						title: "Add Product",
						path: "/dashboard/products/add",
						icon: <PlusCircle className="size-4" />,
					},
					{
						title: "Import from Excel",
						path: "/dashboard/products/upload",
						icon: <FileSpreadsheet className="size-4" />,
					},
					{
						title: "Product Groups",
						path: "/dashboard/product-groups",
						icon: <Package className="size-4" />,
					},
					{
						title: "Price Updater",
						path: "/dashboard/products/price-updater",
						icon: <BadgeDollarSign className="size-4" />,
					},
				],
			},
			{
				title: "Trade Schemes",
				path: "/dashboard/trade-schemes",
				icon: <BadgePercent className="size-4" />,
			},
			{
				title: "Branch Transfers",
				path: "/dashboard/branch-transfers",
				icon: <ArrowLeftRight className="size-4" />,
			},
		],
	},
	{
		label: "Sales & Khata",
		items: [
			{
				title: "Counter POS",
				path: "/dashboard/counter",
				icon: <Store className="size-4" />,
			},
			{
				title: "Orders & Sales",
				path: "/dashboard/orders",
				icon: <ShoppingBag className="size-4" />,
			},
			{
				title: "Sale Returns",
				path: "/dashboard/sale-returns",
				icon: <RotateCcw className="size-4" />,
			},
			{
				title: "Top Selling Items",
				path: "/dashboard/reports/top-selling",
				icon: <TrendingUp className="size-4" />,
			},
			{
				title: "Customer Ledgers",
				path: "/dashboard/ledger",
				icon: <BookOpen className="size-4" />,
			},
			{
				title: "Bank Accounts",
				path: "/dashboard/bank-accounts",
				icon: <Landmark className="size-4" />,
			},
			{
				title: "Day-End Cash Register",
				path: "/dashboard/cash-register",
				icon: <Wallet className="size-4" />,
			},
			{
				title: "Cash Receive & Pay",
				path: "/dashboard/cash-receiving",
				icon: <Receipt className="size-4" />,
			},
			{
				title: "Couriers & COD Ledger",
				path: "/dashboard/couriers",
				icon: <Truck className="size-4" />,
			},
			{
				title: "Aging Reports",
				path: "/dashboard/reports/aging",
				icon: <Clock className="size-4" />,
			},
			{
				title: "Profit & Loss",
				path: "/dashboard/reports/profit",
				icon: <TrendingUp className="size-4" />,
			},
			{
				title: "Deleted Records & History",
				path: "/dashboard/history",
				icon: <Clock className="size-4" />,
			},
			{
				title: "Balance Sheet",
				path: "/dashboard/reports/balance-sheet",
				icon: <Scale className="size-4" />,
			},
		],
	},
	{
		label: "Purchases & Vendors",
		items: [
			{
				title: "Purchase Bills",
				path: "/dashboard/purchases",
				icon: <ShoppingCart className="size-4" />,
			},
			{
				title: "New Purchase",
				path: "/dashboard/purchases/new",
				icon: <FileSpreadsheet className="size-4" />,
			},
			{
				title: "Vendors",
				path: "/dashboard/vendors",
				icon: <Building2 className="size-4" />,
			},
		],
	},
	{
		label: "Operations",
		items: [
			{
				title: "Team",
				path: "/dashboard/team",
				icon: <Users className="size-4" />,
			},
			{
				title: "Staff Access",
				path: "/dashboard/access",
				icon: <ShieldCheck className="size-4" />,
			},
			{
				title: "Map Tracking",
				path: "/dashboard/map",
				icon: <MapPin className="size-4" />,
			},
			{
				title: "Attendance",
				icon: <CalendarCheck className="size-4" />,
				subItems: [
					{
						title: "Daily Attendance",
						path: "/dashboard/attendance",
						icon: <CalendarCheck className="size-4" />,
					},
					{
						title: "Attendance History",
						path: "/dashboard/attendance/history",
						icon: <History className="size-4" />,
					},
				],
			},
		],
	},
	{
		label: "Maintenance",
		items: [
			{
				title: "Backup & Export",
				path: "/dashboard/backup",
				icon: <HardDriveDownload className="size-4" />,
			},
			{
				title: "System Health",
				path: "/dashboard/system-health",
				icon: <Activity className="size-4" />,
			},
		],
	},
];

export const footerNavLinks: SidebarNavItem[] = [
	{
		title: "Help Center",
		path: "/dashboard/help",
		icon: <HelpCircle className="size-4" />,
	},
];

export const navLinks: SidebarNavItem[] = [
	...navGroups.flatMap((group) =>
		group.items.flatMap((item) =>
			item.subItems?.length ? [item, ...item.subItems] : [item]
		)
	),
	...footerNavLinks,
	{
		title: "Notifications",
		path: "/dashboard/notifications",
		icon: <Bell className="size-4" />,
	},
];

export function filterNavGroupsForSession(session?: AdminSessionUser | null): SidebarNavGroup[] {
	if (session?.userType === "admin") {
		return navGroups;
	}
	const allowedPaths = new Set(
		(session?.allowedPages || []).map((key) => `/dashboard/${key}`)
	);

	return navGroups
		.map((group) => {
			const filteredItems = group.items
				.map((item) => {
					if (item.path === "/dashboard/reports/profit" || item.path === "/dashboard/history" || item.path === "/dashboard/backup") return null;
					if (item.path && allowedPaths.has(item.path)) {
						return item;
					}
					if (item.subItems?.length) {
						const sub = item.subItems.filter((s) => s.path && allowedPaths.has(s.path));
						if (sub.length > 0) {
							return { ...item, subItems: sub };
						}
					}
					return null;
				})
				.filter((item): item is SidebarNavItem => item !== null);

			return { ...group, items: filteredItems };
		})
		.filter((group) => group.items.length > 0);
}
