import { AppShell } from "@/components/app-shell";
import { ExcelProductUploadView } from "@/components/Products/excel-product-upload";
import type { Metadata } from "next";

export const metadata: Metadata = {
	title: "Excel Product Upload | Sarfraz Autos POS",
	description: "Upload Excel or CSV price lists to detect new products, compare price changes, and sync inventory.",
};

export default function ExcelProductUploadPage() {
	return (
		<AppShell pathname="/dashboard/products/upload">
			<ExcelProductUploadView />
		</AppShell>
	);
}
