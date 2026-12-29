import type { Metadata } from "next";
import "./globals.css";
import { Inter } from "next/font/google";
import { cn } from "@/lib/utils";
import { Toaster } from "@/components/ui/toast";
import { Toaster as SonnerToaster } from "@/components/ui/sonner";
import { QueryProvider } from "@/components/providers/query-provider";
import { BRAND_NAME, BRAND_NAME_WITH_BRANCH, BRANCH_LABEL } from "@/lib/branch-config";

const inter = Inter({ subsets: ["latin"], variable: "--font-sans" });

export const metadata: Metadata = {
	title: {
		default: `${BRAND_NAME_WITH_BRANCH} - Shop Counter & Inventory Management`,
		template: `%s | ${BRAND_NAME_WITH_BRANCH}`,
	},
	description:
		`Professional motorcycle spare parts inventory, POS counter billing, stock management, and thermal invoicing system for ${BRAND_NAME_WITH_BRANCH}.`,
	applicationName: BRANCH_LABEL ? `${BRAND_NAME} (${BRANCH_LABEL})` : `${BRAND_NAME} Counter`,
	keywords: [
		"Sarfraz Autos",
		"Motorcycle Spare Parts",
		"Shop Counter",
		"POS Billing",
		"Honda CD70",
		"Honda CG125",
		"Crown Parts",
		"Karachi Auto Market",
		"Thermal Invoicing",
	],
	authors: [{ name: "Sarfraz Autos" }],
	creator: "Sarfraz Autos",
	icons: {
		icon: [
			{ url: "/icon.png", type: "image/png" },
			{ url: "/logo.png", type: "image/png" },
		],
		shortcut: "/logo.png",
		apple: "/apple-icon.png",
	},
};

export default function RootLayout({ children }: LayoutProps<"/">) {
	return (
		<html lang="en" className={cn("h-full antialiased font-sans", inter.variable)}>
			<body className={cn("min-h-full flex flex-col font-sans", inter.className)}>
				<QueryProvider>
					{children}
				</QueryProvider>
				<Toaster />
				<SonnerToaster richColors position="top-right" />
			</body>
		</html>
	);
}
