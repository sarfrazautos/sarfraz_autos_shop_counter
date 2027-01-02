import type { OrderRecord } from "@/components/Orders/types";
import { groupLabel, summarizeGroups } from "@/lib/orders/group-discounts";
import type { PurchaseRecord } from "@/components/Purchases/types";
import {
	BRAND_NAME_WITH_BRANCH,
	BRAND_NAME_UPPER,
	BRANCH_LABEL,
	resolveBranchLabel,
} from "@/lib/branch-config";

export interface SaleReturnPdfRecord {
	returnNumber: string;
	returnType?: string;
	refundMode: string;
	customerName: string;
	branchName?: string;
	invoiceNumber?: string | null;
	returnDate: string;
	totalQuantity: number;
	totalAmount: number;
	reason?: string | null;
	items: {
		productName: string;
		sku: string;
		bikeModel: string;
		unitRate: number;
		quantity: number;
		lineTotal: number;
	}[];
}

function fmtMoney(val: number): string {
	const num = Number(val || 0);
	return `Rs. ${num.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
}

function fmtDate(d?: string | Date | null): string {
	if (!d) return new Date().toLocaleDateString("en-GB");
	const parsed = typeof d === "string" ? new Date(d) : d;
	if (Number.isNaN(parsed.getTime())) return String(d);
	return parsed.toLocaleDateString("en-GB", {
		day: "2-digit",
		month: "short",
		year: "numeric",
	});
}

function pdfSafeText(value?: string | null): string {
	if (!value) return "";
	return value
		.replace(/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]+/g, "")
		.replace(/[^\x20-\x7E\xA0-\xFF•—–]/g, "")
		.replace(/\s{2,}/g, " ")
		.trim();
}

function safeFilePart(value: string): string {
	return (value || "Document").replace(/[^a-zA-Z0-9_-]+/g, "_");
}

function drawFooter(
	doc: import("jspdf").jsPDF,
	noteText: string
) {
	const pageCount = doc.getNumberOfPages();
	for (let i = 1; i <= pageCount; i += 1) {
		doc.setPage(i);
		const pageHeight = doc.internal.pageSize.getHeight();
		doc.setDrawColor(226, 232, 240);
		doc.line(14, pageHeight - 15, 196, pageHeight - 15);
		doc.setFont("helvetica", "normal");
		doc.setFontSize(8);
		doc.setTextColor(100, 116, 139);
		doc.text(noteText, 14, pageHeight - 9.5);
		doc.text(`Page ${i} of ${pageCount}`, 196, pageHeight - 9.5, { align: "right" });
		doc.setTextColor(0, 0, 0);
	}
}

export async function downloadSaleInvoicePdf(
	order: OrderRecord,
	branchOverride?: { name?: string; address?: string | null; phone?: string | null }
) {
	const { default: jsPDF } = await import("jspdf");
	const { default: autoTable } = await import("jspdf-autotable");

	const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });

	const discountAmount =
		order.discountAmount ??
		Math.max(0, order.totalAmount + (order.shippingCharges || 0) - order.netBill);
	const grossSubtotal =
		order.subtotalAmount && order.subtotalAmount > 0
			? order.subtotalAmount
			: discountAmount > 0 && order.totalAmount <= order.netBill
			? order.netBill + discountAmount
			: order.totalAmount;
	const fixedItemsTotal = order.items.reduce((sum, it) => {
		const isFixed =
			Boolean((it as { isFixedRate?: boolean }).isFixedRate) ||
			Boolean(it.subLabel && /Fixed\s*Rate/i.test(it.subLabel));
		return isFixed ? sum + it.total : sum;
	}, 0);
	const discountableGross = Math.max(0, grossSubtotal - fixedItemsTotal);
	const discountRatio =
		discountableGross > 0 && discountAmount > 0
			? Math.min(1, discountAmount / discountableGross)
			: 0;

	const shippingCharges = Number(order.shippingCharges || 0);
	const openingBal = order.openingBalance ?? 0;
	const rawPaidOnOrder = (order.cashReceived || 0) + (order.onlineReceived || 0);
	const effectiveChange =
		order.changeReturned !== undefined
			? Number(order.changeReturned || 0)
			: Math.max(0, rawPaidOnOrder - order.netBill);
	const totalPaidOnOrder = Math.max(0, rawPaidOnOrder - effectiveChange);
	const isCodOrder = order.paymentMethod === "COD / Courier";
	const isCancelledOrder = order.status === "Cancelled";
	const cumulativeFinalBalance =
		isCodOrder || isCancelledOrder
			? openingBal
			: openingBal + order.netBill - totalPaidOnOrder;

	// Top Accent Bar
	doc.setFillColor(185, 28, 28);
	doc.rect(0, 0, 210, 3.5, "F");

	// Brand Header
	doc.setFont("helvetica", "bold");
	doc.setFontSize(18);
	doc.setTextColor(15, 23, 42);
	doc.text(BRAND_NAME_UPPER, 14, 15);

	doc.setFont("helvetica", "normal");
	doc.setFontSize(8.5);
	doc.setTextColor(71, 85, 105);
	const branchLine =
		BRANCH_LABEL || branchOverride?.name || order.branchName || order.branchShortName || order.godown || "Main Counter";
	const addressLine = branchOverride?.address || order.branchAddress || "Saddar Auto Market, Karachi";
	const phoneLine = branchOverride?.phone || order.branchPhone || "0333-1285556";
	doc.text(`${branchLine}  |  ${addressLine}`, 14, 20.5);
	doc.text(`Contact: ${phoneLine}`, 14, 25);

	// Right Document Badge & Meta
	doc.setFillColor(24, 24, 27);
	doc.roundedRect(148, 10, 48, 7.5, 1.5, 1.5, "F");
	doc.setFont("helvetica", "bold");
	doc.setFontSize(9.5);
	doc.setTextColor(255, 255, 255);
	doc.text("SALE INVOICE", 172, 15, { align: "center" });

	doc.setTextColor(15, 23, 42);
	doc.setFontSize(9.5);
	doc.text(`Invoice #: ${order.invoiceNumber}`, 196, 22, { align: "right" });
	doc.setFont("helvetica", "normal");
	doc.setFontSize(8.5);
	doc.setTextColor(71, 85, 105);
	doc.text(`Date: ${order.dateTimeFull || order.date}`, 196, 26.5, { align: "right" });

	// Party & Bill Info Card
	doc.setFillColor(248, 250, 252);
	doc.setDrawColor(226, 232, 240);
	doc.roundedRect(14, 30, 182, 21, 2, 2, "FD");

	doc.setFont("helvetica", "bold");
	doc.setFontSize(8);
	doc.setTextColor(100, 116, 139);
	doc.text("BILL TO / CUSTOMER", 18, 35.5);
	doc.text("BILLING & DISPATCH", 112, 35.5);

	doc.setFont("helvetica", "bold");
	doc.setFontSize(9.5);
	doc.setTextColor(15, 23, 42);
	doc.text(pdfSafeText(order.customerName) || "Walk-in Customer", 18, 41);

	doc.setFont("helvetica", "normal");
	doc.setFontSize(8.5);
	doc.setTextColor(51, 65, 85);
	const custSub = [pdfSafeText(order.customerCity), pdfSafeText(order.customerPhone)].filter(Boolean).join("  •  ");
	doc.text(custSub || "Counter Sale", 18, 46);

	doc.text(`Godown: ${order.godown || branchLine}`, 112, 41);
	doc.text(`Payment: ${order.paymentMethod || "Cash"} (${order.type})`, 112, 46);

	// Items Table Rows
	const bodyRows: (string | number)[][] = [];
	let rowNo = 0;
	let totalPieces = 0;

	for (const it of order.items) {
		const isFreeBonus = Boolean(it.isFreeBonus);
		if (isFreeBonus) {
			totalPieces += it.quantity;
			bodyRows.push([
				"+",
				`${pdfSafeText(it.name)} [FREE BONUS]`,
				it.quantity,
				"FREE",
				"FREE",
			]);
			continue;
		}

		rowNo += 1;
		const freeUnits = Number(it.freeQuantity || 0);
		totalPieces += it.quantity + freeUnits;

		const isFixed =
			Boolean((it as { isFixedRate?: boolean }).isFixedRate) ||
			Boolean(it.subLabel && /Fixed\s*Rate/i.test(it.subLabel));
		const cleanSub = (it.subLabel || "").replace(/\s*•?\s*Fixed\s*Rate/gi, "").trim();
		const tags = [
			it.groupLine?.code === "none" ? "" : it.groupLine?.code,
			cleanSub,
			it.isNetScheme ? "Net Scheme" : "",
			isFixed ? "Fixed" : "",
		]
			.filter(Boolean)
			.join(" • ");

		const finalRate = Number(it.rate) || 0;
		let effectiveRate = finalRate;
		if (freeUnits > 0 && it.quantity > 0) {
			effectiveRate = Number(((finalRate * it.quantity) / (it.quantity + freeUnits)).toFixed(2));
		}
		if (it.groupLine) {
			effectiveRate = Number(((it.groupLine.gross - it.groupLine.discount) / (it.quantity + freeUnits)).toFixed(2));
		} else if (discountRatio > 0 && !isFixed) {
			effectiveRate = Number((effectiveRate * (1 - discountRatio)).toFixed(2));
		}
		const rateText =
			effectiveRate < finalRate
				? `${finalRate.toLocaleString()} (Net ${effectiveRate.toLocaleString()})`
				: finalRate.toLocaleString();

		bodyRows.push([
			rowNo,
			tags ? `${pdfSafeText(it.name)}\n${pdfSafeText(tags)}` : pdfSafeText(it.name),
			it.quantity,
			rateText,
			fmtMoney(it.total),
		]);

		if (freeUnits > 0) {
			bodyRows.push([
				"+",
				`${pdfSafeText(it.name)} [FREE BONUS]`,
				freeUnits,
				"FREE",
				"FREE",
			]);
		}
	}

	autoTable(doc, {
		startY: 55,
		head: [["#", "Product Description", "Qty", "Rate (Rs.)", "Total (Rs.)"]],
		body: bodyRows,
		theme: "striped",
		styles: { fontSize: 8.5, cellPadding: 2.5, textColor: [30, 41, 59], valign: "middle" },
		headStyles: { fillColor: [24, 24, 27], textColor: 255, fontStyle: "bold", fontSize: 8.5 },
		columnStyles: {
			0: { halign: "center", cellWidth: 10 },
			2: { halign: "center", cellWidth: 16, fontStyle: "bold" },
			3: { halign: "right", cellWidth: 32 },
			4: { halign: "right", cellWidth: 28, fontStyle: "bold" },
		},
		didParseCell: (hookData) => {
			if (hookData.section === "body" && hookData.row.raw && Array.isArray(hookData.row.raw)) {
				if (hookData.row.raw[0] === "+") {
					hookData.cell.styles.fillColor = [236, 253, 245];
					hookData.cell.styles.textColor = [4, 120, 87];
					hookData.cell.styles.fontStyle = "bold";
				}
			}
		},
	});

	const groupRows = summarizeGroups(order.items.flatMap(item => item.groupLine ? [item.groupLine] : []));
	if (groupRows.length) autoTable(doc, {
		startY: (doc as unknown as {lastAutoTable:{finalY:number}}).lastAutoTable.finalY + 3,
		head: [["Group", "Gross", "Eligible", "Rate", "Discount", "Net"]],
		body: groupRows.map(g => [pdfSafeText(groupLabel(g)),g.gross.toFixed(2),g.eligible.toFixed(2),g.percent+"%",g.discount.toFixed(2),g.net.toFixed(2)]),
		styles: {fontSize: 8, halign:"right"},
		columnStyles: {0:{halign:"left"}},
		headStyles: {fillColor:[50,50,50]},
	});
	const afterTableY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || 120;
	let summaryY = afterTableY + 6;
	if (summaryY > 235) {
		doc.addPage();
		summaryY = 18;
	}

	// Left side: Qty & Remarks
	doc.setFont("helvetica", "bold");
	doc.setFontSize(8.5);
	doc.setTextColor(71, 85, 105);
	doc.text(`Total Delivered Pieces: ${totalPieces}`, 14, summaryY + 5);
	if (order.remarks) {
		doc.setFont("helvetica", "normal");
		const wrappedRemarks = doc.splitTextToSize(`Remarks: ${order.remarks}`, 95);
		doc.text(wrappedRemarks, 14, summaryY + 11);
	}

	// Right side: Summary Card
	const summaryLines: { label: string; value: string; bold?: boolean; color?: [number, number, number] }[] = [
		{ label: "Gross Items Subtotal", value: fmtMoney(grossSubtotal) },
	];
	if (discountAmount > 0) {
		summaryLines.push({
			label: "Counter Discount",
			value: `- ${fmtMoney(discountAmount)}`,
			color: [185, 28, 28],
		});
	}
	if (shippingCharges > 0) {
		summaryLines.push({
			label: "Delivery / Fitting",
			value: `+ ${fmtMoney(shippingCharges)}`,
		});
	}
	summaryLines.push({
		label: "Net Bill Total",
		value: fmtMoney(order.netBill),
		bold: true,
	});
	summaryLines.push({
		label: "Paid / Received",
		value: fmtMoney(totalPaidOnOrder),
		color: [4, 120, 87],
	});
	if (!isCancelledOrder && totalPaidOnOrder > order.netBill)
		summaryLines.push({ label: "Of which paid toward old dues", value: fmtMoney(totalPaidOnOrder - order.netBill) });
	if (!isCancelledOrder && effectiveChange > 0)
		summaryLines.push({ label: "Change returned", value: fmtMoney(effectiveChange) });
	if (openingBal !== 0) {
		summaryLines.push({
			label: "Previous Balance",
			value: fmtMoney(openingBal),
		});
	}
	summaryLines.push({
		label: "Final Balance Due",
		value: fmtMoney(cumulativeFinalBalance),
		bold: true,
		color: cumulativeFinalBalance > 0 ? [185, 28, 28] : [4, 120, 87],
	});

	const boxH = summaryLines.length * 6 + 6;
	doc.setFillColor(248, 250, 252);
	doc.setDrawColor(226, 232, 240);
	doc.roundedRect(118, summaryY, 78, boxH, 2, 2, "FD");

	let lineY = summaryY + 6.5;
	for (const line of summaryLines) {
		doc.setFont("helvetica", line.bold ? "bold" : "normal");
		doc.setFontSize(line.bold ? 9.5 : 8.5);
		doc.setTextColor(...(line.color || [30, 41, 59]));
		doc.text(line.label, 122, lineY);
		doc.text(line.value, 192, lineY, { align: "right" });
		lineY += 6;
	}

	drawFooter(
		doc,
		`Please report any shortage within 3 days. Return/Exchange requires original invoice. Thank you for choosing ${BRAND_NAME_WITH_BRANCH}!`
	);

	doc.save(`Sale-Invoice-${safeFilePart(order.invoiceNumber)}-${safeFilePart(order.customerName)}.pdf`);
}

export async function downloadPurchaseBillPdf(purchase: PurchaseRecord) {
	const { default: jsPDF } = await import("jspdf");
	const { default: autoTable } = await import("jspdf-autotable");

	const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });

	const subtotal =
		purchase.subtotalAmount && purchase.subtotalAmount > 0
			? purchase.subtotalAmount
			: purchase.items.reduce((s, it) => s + Number(it.lineTotal || 0), 0);
	const discount = Number(purchase.discountAmount || 0);

	// Top Accent Bar
	doc.setFillColor(30, 64, 175);
	doc.rect(0, 0, 210, 3.5, "F");

	// Header
	doc.setFont("helvetica", "bold");
	doc.setFontSize(18);
	doc.setTextColor(15, 23, 42);
	doc.text(BRAND_NAME_UPPER, 14, 15);

	doc.setFont("helvetica", "normal");
	doc.setFontSize(8.5);
	doc.setTextColor(71, 85, 105);
	doc.text(`Receiving Branch: ${resolveBranchLabel(purchase.branchName || purchase.branchShortName || purchase.branchId)}`, 14, 20.5);
	doc.text("Stock Purchase & Vendor Bill Record", 14, 25);

	// Right Badge
	doc.setFillColor(30, 64, 175);
	doc.roundedRect(146, 10, 50, 7.5, 1.5, 1.5, "F");
	doc.setFont("helvetica", "bold");
	doc.setFontSize(9.5);
	doc.setTextColor(255, 255, 255);
	doc.text("PURCHASE BILL", 171, 15, { align: "center" });

	doc.setTextColor(15, 23, 42);
	doc.setFontSize(9.5);
	doc.text(`Bill #: ${purchase.invoiceNumber}`, 196, 22, { align: "right" });
	doc.setFont("helvetica", "normal");
	doc.setFontSize(8.5);
	doc.setTextColor(71, 85, 105);
	doc.text(`Date: ${fmtDate(purchase.purchaseDate)}`, 196, 26.5, { align: "right" });

	// Vendor & Payment Card
	doc.setFillColor(248, 250, 252);
	doc.setDrawColor(226, 232, 240);
	doc.roundedRect(14, 30, 182, 20, 2, 2, "FD");

	doc.setFont("helvetica", "bold");
	doc.setFontSize(8);
	doc.setTextColor(100, 116, 139);
	doc.text("SUPPLIER / VENDOR", 18, 35.5);
	doc.text("PAYMENT STATUS", 120, 35.5);

	doc.setFont("helvetica", "bold");
	doc.setFontSize(9.5);
	doc.setTextColor(15, 23, 42);
	doc.text(purchase.vendorName, 18, 41.5);

	doc.setFont("helvetica", "normal");
	doc.setFontSize(8.5);
	doc.setTextColor(51, 65, 85);
	doc.text(`Total Items: ${purchase.items.length}`, 18, 46.5);
	doc.text(`Status: ${purchase.paymentStatus}`, 120, 41.5);
	doc.text(`Branch: ${purchase.branchShortName || purchase.branchId}`, 120, 46.5);

	const rows = (purchase.items || []).map((it, idx) => {
		const tags = [
			it.sku,
			it.bikeModel,
			it.isNetScheme ? "Net Scheme" : "",
			it.isFixedRate ? "Fixed" : "",
		]
			.filter(Boolean)
			.join(" • ");
		return [
			idx + 1,
			`${it.productName}\n${tags}`,
			it.quantity,
			it.freeQuantity > 0 ? `+${it.freeQuantity}` : "-",
			fmtMoney(it.purchaseRate),
			fmtMoney(it.lineTotal),
		];
	});

	autoTable(doc, {
		startY: 54,
		head: [["#", "Product Name & SKU", "Qty", "Free", "Cost Rate", "Line Total"]],
		body: rows,
		theme: "striped",
		styles: { fontSize: 8.5, cellPadding: 2.5, textColor: [30, 41, 59], valign: "middle" },
		headStyles: { fillColor: [24, 24, 27], textColor: 255, fontStyle: "bold", fontSize: 8.5 },
		columnStyles: {
			0: { halign: "center", cellWidth: 10 },
			1: { cellWidth: 88 },
			2: { halign: "center", cellWidth: 16, fontStyle: "bold" },
			3: { halign: "center", cellWidth: 16 },
			4: { halign: "right", cellWidth: 26 },
			5: { halign: "right", cellWidth: 26, fontStyle: "bold" },
		},
	});

	const afterTableY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || 120;
	let summaryY = afterTableY + 6;
	if (summaryY > 235) {
		doc.addPage();
		summaryY = 18;
	}

	if (purchase.remarks) {
		doc.setFont("helvetica", "normal");
		doc.setFontSize(8.5);
		doc.setTextColor(71, 85, 105);
		const wrapped = doc.splitTextToSize(`Remarks: ${purchase.remarks}`, 95);
		doc.text(wrapped, 14, summaryY + 5);
	}

	const summaryLines: { label: string; value: string; bold?: boolean; color?: [number, number, number] }[] = [
		{ label: "Subtotal", value: fmtMoney(subtotal) },
	];
	if (discount > 0) {
		summaryLines.push({
			label: "Bill Discount",
			value: `- ${fmtMoney(discount)}`,
			color: [185, 28, 28],
		});
	}
	summaryLines.push({
		label: "Net Payable Bill",
		value: fmtMoney(purchase.totalAmount),
		bold: true,
	});
	summaryLines.push({
		label: "Paid Amount",
		value: fmtMoney(purchase.paidAmount),
		color: [4, 120, 87],
	});
	summaryLines.push({
		label: "Balance Due",
		value: fmtMoney(purchase.balanceDue),
		bold: true,
		color: purchase.balanceDue > 0 ? [185, 28, 28] : [4, 120, 87],
	});

	const boxH = summaryLines.length * 6 + 6;
	doc.setFillColor(248, 250, 252);
	doc.setDrawColor(226, 232, 240);
	doc.roundedRect(118, summaryY, 78, boxH, 2, 2, "FD");

	let lineY = summaryY + 6.5;
	for (const line of summaryLines) {
		doc.setFont("helvetica", line.bold ? "bold" : "normal");
		doc.setFontSize(line.bold ? 9.5 : 8.5);
		doc.setTextColor(...(line.color || [30, 41, 59]));
		doc.text(line.label, 122, lineY);
		doc.text(line.value, 192, lineY, { align: "right" });
		lineY += 6;
	}

	drawFooter(doc, `${BRAND_NAME_WITH_BRANCH} — Computer-generated Purchase Bill Record.`);

	doc.save(`Purchase-Bill-${safeFilePart(purchase.invoiceNumber)}-${safeFilePart(purchase.vendorName)}.pdf`);
}

export async function downloadSaleReturnPdf(ret: SaleReturnPdfRecord) {
	const { default: jsPDF } = await import("jspdf");
	const { default: autoTable } = await import("jspdf-autotable");

	const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
	const isClaim = ret.returnType === "Claim";

	// Top Accent Bar
	doc.setFillColor(isClaim ? 217 : 185, isClaim ? 119 : 28, isClaim ? 6 : 28);
	doc.rect(0, 0, 210, 3.5, "F");

	// Header
	doc.setFont("helvetica", "bold");
	doc.setFontSize(18);
	doc.setTextColor(15, 23, 42);
	doc.text(BRAND_NAME_UPPER, 14, 15);

	doc.setFont("helvetica", "normal");
	doc.setFontSize(8.5);
	doc.setTextColor(71, 85, 105);
	doc.text(`Branch: ${resolveBranchLabel(ret.branchName)}`, 14, 20.5);
	doc.text(
		isClaim ? "Customer Damaged / Claim Return Receipt" : "Customer Sale Return Credit Note",
		14,
		25
	);

	// Right Badge
	doc.setFillColor(isClaim ? 180 : 24, isClaim ? 83 : 24, isClaim ? 9 : 27);
	doc.roundedRect(144, 10, 52, 7.5, 1.5, 1.5, "F");
	doc.setFont("helvetica", "bold");
	doc.setFontSize(9.5);
	doc.setTextColor(255, 255, 255);
	doc.text(isClaim ? "CLAIM RECEIPT" : "SALE RETURN", 170, 15, { align: "center" });

	doc.setTextColor(15, 23, 42);
	doc.setFontSize(9.5);
	doc.text(`Voucher #: ${ret.returnNumber}`, 196, 22, { align: "right" });
	doc.setFont("helvetica", "normal");
	doc.setFontSize(8.5);
	doc.setTextColor(71, 85, 105);
	doc.text(`Date: ${fmtDate(ret.returnDate)}`, 196, 26.5, { align: "right" });

	// Customer & Return Card
	doc.setFillColor(248, 250, 252);
	doc.setDrawColor(226, 232, 240);
	doc.roundedRect(14, 30, 182, 20, 2, 2, "FD");

	doc.setFont("helvetica", "bold");
	doc.setFontSize(8);
	doc.setTextColor(100, 116, 139);
	doc.text("CUSTOMER / PARTY", 18, 35.5);
	doc.text("RETURN & ADJUSTMENT", 118, 35.5);

	doc.setFont("helvetica", "bold");
	doc.setFontSize(9.5);
	doc.setTextColor(15, 23, 42);
	doc.text(ret.customerName, 18, 41.5);

	doc.setFont("helvetica", "normal");
	doc.setFontSize(8.5);
	doc.setTextColor(51, 65, 85);
	doc.text(
		ret.invoiceNumber ? `Linked Invoice: #${ret.invoiceNumber}` : "Direct Counter Return",
		18,
		46.5
	);
	doc.text(`Type: ${isClaim ? "Claim / Damaged" : "Good / Saleable"}`, 118, 41.5);
	doc.text(`Adjustment: ${ret.refundMode}`, 118, 46.5);

	const rows = (ret.items || []).map((it, idx) => [
		idx + 1,
		`${it.productName}\n${[it.sku, it.bikeModel].filter(Boolean).join(" • ")}`,
		it.quantity,
		fmtMoney(it.unitRate),
		fmtMoney(it.lineTotal),
	]);

	autoTable(doc, {
		startY: 54,
		head: [["#", "Returned Product & SKU", "Qty", "Unit Rate", "Line Total"]],
		body: rows,
		theme: "striped",
		styles: { fontSize: 8.5, cellPadding: 2.5, textColor: [30, 41, 59], valign: "middle" },
		headStyles: { fillColor: [24, 24, 27], textColor: 255, fontStyle: "bold", fontSize: 8.5 },
		columnStyles: {
			0: { halign: "center", cellWidth: 10 },
			1: { cellWidth: 96 },
			2: { halign: "center", cellWidth: 18, fontStyle: "bold" },
			3: { halign: "right", cellWidth: 28 },
			4: { halign: "right", cellWidth: 30, fontStyle: "bold" },
		},
	});

	const afterTableY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || 120;
	let summaryY = afterTableY + 6;
	if (summaryY > 240) {
		doc.addPage();
		summaryY = 18;
	}

	if (ret.reason) {
		doc.setFont("helvetica", "normal");
		doc.setFontSize(8.5);
		doc.setTextColor(71, 85, 105);
		const wrapped = doc.splitTextToSize(`Reason / Note: ${ret.reason}`, 95);
		doc.text(wrapped, 14, summaryY + 5);
	}

	doc.setFillColor(248, 250, 252);
	doc.setDrawColor(226, 232, 240);
	doc.roundedRect(118, summaryY, 78, 18, 2, 2, "FD");

	doc.setFont("helvetica", "normal");
	doc.setFontSize(8.5);
	doc.setTextColor(51, 65, 85);
	doc.text("Total Returned Qty", 122, summaryY + 6.5);
	doc.text(`${ret.totalQuantity} pcs`, 192, summaryY + 6.5, { align: "right" });

	doc.setFont("helvetica", "bold");
	doc.setFontSize(10);
	doc.setTextColor(185, 28, 28);
	doc.text("Net Return Credit", 122, summaryY + 13.5);
	doc.text(fmtMoney(ret.totalAmount), 192, summaryY + 13.5, { align: "right" });

	drawFooter(
		doc,
		isClaim
			? `${BRAND_NAME_WITH_BRANCH} — Claim item logged for company submission.`
			: `${BRAND_NAME_WITH_BRANCH} — Return processed and adjusted as per policy.`
	);

	doc.save(`Sale-Return-${safeFilePart(ret.returnNumber)}-${safeFilePart(ret.customerName)}.pdf`);
}
