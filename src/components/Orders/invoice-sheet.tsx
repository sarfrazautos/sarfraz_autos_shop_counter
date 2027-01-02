"use client";

import { groupText, summarizeGroups } from "@/lib/orders/group-discounts";
import { InvoiceProfit } from "@/components/Reports/profit";
import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import {
	Sheet,
	SheetContent,
	SheetFooter,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import {
	Printer,
	X,
	MessageCircle,
	CheckCircle,
	Languages,
	Scissors,
	FileDown,
} from "lucide-react";
import type { OrderRecord, OrderItem } from "./types";
import { escapeHtml } from "@/lib/security/html-escape";
import { downloadSaleInvoicePdf } from "@/lib/bill-pdf";
import { BRANCH_LABEL, BRAND_HEADER_WITH_BRANCH, BRAND_NAME_WITH_BRANCH } from "@/lib/branch-config";

interface InvoiceSheetProps {
	order: OrderRecord | null;
	isOpen: boolean;
	onClose: () => void;
}

type InvoiceLanguage = "en" | "ur";

export interface FormattedBillRow {
	qty: number;
	name: string;
	subLabel?: string;
	originalRate?: number;
	discountedRate?: number;
	rateDisplay: string;
	totalDisplay: string;
	isFree: boolean;
}

export function expandBillRows(
	items: OrderItem[],
	discountRatio: number = 0
): {
	rows: FormattedBillRow[];
	totalDeliveredPieces: number;
	totalFreePieces: number;
} {
	const rows: FormattedBillRow[] = [];
	let totalDeliveredPieces = 0;
	let totalFreePieces = 0;

	for (const it of items) {
		let freeUnits = it.freeQuantity || 0;
		if (!freeUnits && it.subLabel) {
			const m = it.subLabel.match(/(?:\+|🎁\s*\+)(\d+)\s*Free/i);
			if (m) freeUnits = parseInt(m[1], 10);
		}

		totalDeliveredPieces += it.quantity + freeUnits;
		totalFreePieces += freeUnits;

		// Clean sublabel of free bonus / fixed rate tags to avoid repetitive text
		const isFixedRateItem = Boolean((it as any).isFixedRate) || Boolean(it.subLabel && /Fixed\s*Rate/i.test(it.subLabel));
		const cleanSubLabel = it.subLabel
			? it.subLabel
					.replace(/\[🎁\s*\+\d+\s*Free[^\]]*\]/gi, "")
					.replace(/\[🔒\s*Fixed\s*Rate\]/gi, "")
					.trim()
			: "";

		const finalRate = Number(it.rate) || 0;
		let effectiveRate = finalRate;
		if (freeUnits > 0 && it.quantity > 0) {
			effectiveRate = Number(((finalRate * it.quantity) / (it.quantity + freeUnits)).toFixed(2));
		}
		if (it.groupLine) {
			effectiveRate = Number(((it.groupLine.gross - it.groupLine.discount) / (it.quantity + freeUnits)).toFixed(2));
		} else if (discountRatio > 0 && !isFixedRateItem) {
			effectiveRate = Number((effectiveRate * (1 - discountRatio)).toFixed(2));
		}

		let rateStr = finalRate.toLocaleString();
		let netRateForDisplay: number | undefined = undefined;
		if (effectiveRate < finalRate) {
			netRateForDisplay = effectiveRate;
			rateStr = `${finalRate.toLocaleString()} (${effectiveRate.toLocaleString()})`;
		}

		// 1. Purchased item line
		rows.push({
			qty: it.quantity,
			name: it.groupLine && it.groupLine.code !== "none" ? `[${it.groupLine.code}] ${it.name}` : it.name,
			subLabel: cleanSubLabel,
			originalRate: finalRate,
			discountedRate: netRateForDisplay,
			rateDisplay: rateStr,
			totalDisplay: it.total.toLocaleString(),
			isFree: false,
		});

		// 2. Dedicated FREE bonus item line directly below (as requested by client)
		if (freeUnits > 0) {
			rows.push({
				qty: freeUnits,
				name: it.name,
				subLabel: "",
				rateDisplay: "FREE",
				totalDisplay: "FREE",
				isFree: true,
			});
		}
	}

	return { rows, totalDeliveredPieces, totalFreePieces };
}

/**
 * Intelligent pagination for thermal receipt paper rolls.
 * When an invoice has many items, it splits items into manageable chunks
 * (Page 1 has header info, so ~10 items; subsequent continuation slips ~12 items).
 * The printer's auto-cutter triggers between slips, matching legacy counter POS.
 */
export function chunkBillRows(
	rows: FormattedBillRow[],
	isSplitEnabled: boolean,
	firstLimit = 10,
	otherLimit = 12
): FormattedBillRow[][] {
	if (!isSplitEnabled || rows.length <= firstLimit + 2) {
		return [rows];
	}
	const pages: FormattedBillRow[][] = [];
	pages.push(rows.slice(0, firstLimit));
	let offset = firstLimit;
	while (offset < rows.length) {
		pages.push(rows.slice(offset, offset + otherLimit));
		offset += otherLimit;
	}
	return pages;
}

interface BranchInfo {
	id: string;
	name: string;
	shortName: string;
	address: string;
	phone: string | null;
}

export function InvoiceSheet({ order, isOpen, onClose }: InvoiceSheetProps) {
	const printAreaRef = useRef<HTMLDivElement>(null);
	const [whatsappSent, setWhatsappSent] = useState(false);
	const [language, setLanguage] = useState<InvoiceLanguage>("ur"); // Default to Urdu for local market
	const [splitMode, setSplitMode] = useState<"auto" | "single">("auto"); // Auto-split long receipts with cutter
	const [branchesList, setBranchesList] = useState<BranchInfo[]>([]);

	useEffect(() => {
		if (!isOpen || branchesList.length > 0) return;
		fetch("/api/branches")
			.then((res) => res.json())
			.then((data) => {
				if (data.success && Array.isArray(data.data)) {
					setBranchesList(data.data);
				}
			})
			.catch(() => {});
	}, [isOpen, branchesList.length]);

	if (!order) return null;

	const discountAmount =
		order.discountAmount ??
		Math.max(
			0,
			order.totalAmount + (order.shippingCharges || 0) - order.netBill
		);
	const grossSubtotal =
		order.subtotalAmount && order.subtotalAmount > 0
			? order.subtotalAmount
			: discountAmount > 0 && order.totalAmount <= order.netBill
			? order.netBill + discountAmount
			: order.totalAmount;
	const fixedItemsTotal = order.items.reduce((sum, it) => {
		const isFixed = Boolean((it as any).isFixedRate) || Boolean(it.subLabel && /Fixed\s*Rate/i.test(it.subLabel));
		return isFixed ? sum + it.total : sum;
	}, 0);
	const discountableGross = Math.max(0, grossSubtotal - fixedItemsTotal);
	const discountRatio =
		discountableGross > 0 && discountAmount > 0
			? Math.min(1, discountAmount / discountableGross)
			: 0;
	const { rows: billRows, totalDeliveredPieces } = expandBillRows(order.items, discountRatio);
	const groupRows = summarizeGroups(order.items.flatMap(item => item.groupLine ? [item.groupLine] : []));
	const openingBal = order.openingBalance ?? 0;
	const shippingCharges = Number(order.shippingCharges || 0);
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

	const appliedToDues = isCancelledOrder || isCodOrder ? 0 : Math.max(0, Number((totalPaidOnOrder - order.netBill).toFixed(2)));
	const paymentDetails = [
		{ amount: appliedToDues, en: "Of which paid toward old dues", ur: "سابقہ بقایا کی ادائیگی" },
		{ amount: isCancelledOrder ? 0 : effectiveChange, en: "Change returned", ur: "واپس کی گئی رقم" },
	].filter(line => line.amount > 0);

	// Calculate pagination pages
	const pages = chunkBillRows(billRows, splitMode === "auto", 10, 12);
	const totalPages = pages.length;

	const getPageLabel = (pIdx: number) => {
		if (totalPages <= 1) {
			return language === "ur" ? "صفحہ 1 از 1" : "Page 1 of 1";
		}
		return language === "ur"
			? `صفحہ ${pIdx + 1} از ${totalPages}`
			: `Page ${pIdx + 1} of ${totalPages}`;
	};

	const getContinuationLabel = (pIdx: number) => {
		return language === "ur"
			? `✂️ (جاری ہے صفحہ ${pIdx + 2} پر — پرنٹر یہاں سے کٹ کرے گا)`
			: `✂️ (Continued on Page ${pIdx + 2} of ${totalPages} — Auto-Cut)`;
	};

	const getContinuationHeader = (pIdx: number) => {
		return language === "ur"
			? `(بقایا پرچہ — صفحہ ${pIdx + 1} از ${totalPages})`
			: `(Continuation Slip — Page ${pIdx + 1} of ${totalPages})`;
	};

	// Resolve active branch dynamically from fetched DB branches (no hardcoded branch names/addresses)
	const matchedBranch =
		branchesList.find((b) => order.branchId && b.id === order.branchId) ||
		branchesList.find(
			(b) =>
				(order.branchShortName && b.shortName.toLowerCase() === order.branchShortName.toLowerCase()) ||
				(order.branchName && b.name.toLowerCase() === order.branchName.toLowerCase())
		) ||
		branchesList.find((b) => {
			const g = (order.godown || "").toLowerCase();
			if (!g) return false;
			return g.includes(b.shortName.toLowerCase()) || b.shortName.toLowerCase().includes(g) || g.includes(b.id.toLowerCase());
		});

	const dynamicBranchName =
		BRANCH_LABEL ||
		matchedBranch?.shortName ||
		matchedBranch?.name ||
		order.branchShortName ||
		order.branchName ||
		order.godown ||
		"";
	const dynamicAddress = matchedBranch?.address || order.branchAddress || "";
	const dynamicPhone = matchedBranch?.phone || order.branchPhone || "";

	// Translation dictionaries
	const t = {
		en: {
			shopName: "SARFRAZ AUTOS",
			branchLine: dynamicBranchName,
			address: dynamicAddress,
			cityPhone: dynamicPhone,
			pageText: getPageLabel(0),
			customerLabel: "CUSTOMER / PARTY",
			invNo: "Inv #",
			date: "Dated",
			remarks: "Remarks:",
			godown: "Godown:",
			paymentMethod: "Payment:",
			tableTotal: "Total",
			tableRate: "Rate",
			tableItem: "Item Description",
			tableQty: "Qty",
			grossTotal: "Gross Total",
			itemsCount: "Items",
			totalQty: "Qty",
			discLabel: ":Disc",
			shippingLabel: ":Delivery / Fitting",
			netLabel: ":Net Bill",
			cashLabel: ":Cash Received/Adj",
			openingLabel: ":Opening Bal",
			finalLabel: ":Final Bal",
			warrantyNotice: "Warranty: 7 Days Check Warranty Only.",
			termsNote1: "Please report shortage or defect within 3 days,",
			termsNote2: "and original invoice is mandatory for return or exchange.",
			thankYou: `Thank you for choosing ${BRAND_NAME_WITH_BRANCH}!`,
			ownerLabel: "OWNER",
		},
		ur: {
			shopName: "سرفراز آٹوز",
			branchLine: dynamicBranchName,
			address: dynamicAddress,
			cityPhone: dynamicPhone,
			pageText: getPageLabel(0),
			customerLabel: "گاہک / پارٹی کا نام",
			invNo: "بل نمبر",
			date: "تاریخ",
			remarks: "ریمارکس:",
			godown: "گودام:",
			paymentMethod: "ادائیگی:",
			tableTotal: "ٹوٹل",
			tableRate: "ریٹ",
			tableItem: "تفصیل آئٹم",
			tableQty: "تعداد",
			grossTotal: "مال کی رقم",
			itemsCount: "آئٹمز",
			totalQty: "تعداد",
			discLabel: ":ڈسکاؤنٹ",
			shippingLabel: ":کرایہ / فٹنگ",
			netLabel: ":صافی بل",
			cashLabel: ":نقد وصولی / جمع",
			openingLabel: ":سابقہ بقایا کھاتہ",
			finalLabel: ":کل بقایا واجب الادا",
			warrantyNotice: "چیک وارنٹی: 7 دن (تبدیلی کی مدت)",
			termsNote1: "اگر مال کی کمی ہو تو 3 دن میں اطلاع دیں،",
			termsNote2: "اور تبدیلی کے لیے اصل بل ضروری ہے۔",
			thankYou: "سرفراز آٹوز پر تشریف لانے کا شکریہ!",
			ownerLabel: "OWNER",
		},
	}[language];

	const translatePayment = (method: string) => {
		if (language === "en") {
			return method === "Credit / Khata" || method.includes("Credit")
				? "On Credit"
				: method;
		}
		if (method.includes("Cash")) return "نقد کاؤنٹر";
		if (method.includes("Online")) return "آن لائن بینک";
		if (method.includes("Credit")) return "On Credit";
		return method;
	};

	const translateGodown = (godown: string) => {
		return matchedBranch?.shortName || matchedBranch?.name || godown;
	};

	// Dedicated Isolated Iframe Print for Thermal Receipt (Guarantees exact 80mm cut & solid box borders)
	const handlePrint = () => {
		const isUrdu = language === "ur";

		const printContent = `
<!DOCTYPE html>
<html lang="${isUrdu ? "ur" : "en"}" dir="${isUrdu ? "rtl" : "ltr"}">
<head>
  <meta charset="utf-8">
  <title>Invoice #${escapeHtml(order.invoiceNumber)} - Sarfraz Autos</title>
  <style>
    @page {
      size: 80mm auto;
      margin: 0mm;
    }
    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    html, body {
      width: 100%;
      max-width: 80mm;
      margin: 0 auto;
      padding: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Noto Sans Arabic", Tahoma, Arial, sans-serif;
      font-size: 12px;
      line-height: 1.25;
      color: #000;
      background: #fff;
    }
    .receipt-page {
      width: 66mm;
      max-width: 66mm;
      margin: 0 auto;
      padding: 1.5mm 2mm 3.5mm 2mm;
      page-break-after: always;
      break-after: page;
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .receipt-page:last-child {
      page-break-after: auto;
      break-after: auto;
    }
    .text-center { text-align: center; }
    .text-right { text-align: right; }
    .text-left { text-align: left; }
    .bold { font-weight: bold; }
    .font-mono { font-family: "Courier New", Courier, monospace; }
    .num-cell {
      white-space: nowrap;
      direction: ltr;
      unicode-bidi: isolate;
    }

    /* Boxed Grid Table exactly matching client legacy receipt */
    table.receipt-grid {
      width: 100%;
      border-collapse: collapse;
      border: 1.5px solid #000;
      margin-top: 4px;
    }
    table.receipt-grid th {
      border: 1px solid #000;
      padding: 4px 2.5px;
      font-size: 11px;
      font-weight: 900;
      text-align: center;
      white-space: nowrap;
      background: #f0f0f0;
      color: #000;
    }
    table.receipt-grid td {
      border: 1px solid #000;
      padding: 3.5px 2.5px;
      font-size: 12px;
      vertical-align: middle;
      color: #000;
    }

    /* Summary Grid directly attached to bottom of table */
    table.summary-grid {
      width: 100%;
      border-collapse: collapse;
      border: 1.5px solid #000;
      border-top: none;
      font-size: 12px;
    }
    table.summary-grid td {
      border: 1px solid #000;
      padding: 3px 3px;
    }

    .row {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      flex-wrap: wrap;
      gap: 2px;
      padding: 1.5px 0;
    }
    .header-title {
      font-size: 16px;
      font-weight: 900;
      letter-spacing: 0.5px;
      text-transform: uppercase;
      color: #000;
    }
    .header-sub {
      font-size: 10.5px;
      font-weight: 800;
      color: #000;
      line-height: 1.25;
    }
    .customer-line {
      text-align: center;
      font-size: 15px;
      font-weight: 900;
      text-decoration: underline;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      margin: 4px 0 3px 0;
      color: #000;
    }
    .meta-box {
      font-size: 11px;
      line-height: 1.35;
      font-weight: 700;
      border-top: 1px solid #000;
      padding-top: 2px;
      color: #000;
    }
    .terms-box {
      margin-top: 6px;
      padding-top: 4px;
      text-align: center;
      font-size: 10.5px;
      font-weight: bold;
      line-height: 1.35;
      border-top: 1px solid #000;
      color: #000;
    }
  </style>
</head>
<body>
${pages
	.map(
		(pageRows, pIdx) => `
  <div class="receipt-page">
    ${
			pIdx === 0
				? `
    <!-- Header Page 1 -->
    <div class="text-center">
      <div class="header-title">${escapeHtml(t.shopName)}</div>
      ${t.branchLine ? `<div class="header-sub" style="font-size: 11.5px; font-weight: 900; margin-top: 1px;">${escapeHtml(t.branchLine)}</div>` : ""}
      ${t.address ? `<div class="header-sub">${escapeHtml(t.address)}</div>` : ""}
      ${t.cityPhone ? `<div class="header-sub">${escapeHtml(t.cityPhone)}</div>` : ""}
      <div style="font-size: 9.5px; font-weight: bold; text-align: right; margin-top: 1px; color: #111;">
        ${getPageLabel(pIdx)}
      </div>
    </div>

    <!-- Customer Party Name (Centered & Underlined) -->
    <div class="customer-line">
      ${escapeHtml(order.customerName)}
    </div>

    <!-- Meta Info -->
    <div class="meta-box">
      <div class="row">
        <span><strong>${t.invNo}</strong> ${escapeHtml(order.invoiceNumber)}</span>
        <span><strong>${t.date}</strong> ${escapeHtml(order.date)}</span>
      </div>
      ${order.remarks ? `<div class="row" style="font-size: 9.5px; font-weight: 600;"><span><strong>${t.remarks}</strong> ${escapeHtml(order.remarks)}</span></div>` : ""}
      <div class="row">
        <span><strong>${t.godown}</strong> <u>${escapeHtml(translateGodown(order.godown))}</u></span>
      </div>
      <div class="row" style="border-bottom: 1.5px solid #000; padding-bottom: 2px; margin-top: 1px;">
        <span style="font-size: 10px; font-weight: bold;">${escapeHtml(order.dateTimeFull)} ${t.ownerLabel}</span>
        <span style="font-size: 10.5px; font-weight: 900;">${escapeHtml(translatePayment(order.paymentMethod))}${order.paymentProofUrl ? (isUrdu ? " (سلپ)" : " (Slip)") : ""}</span>
      </div>
    </div>
    `
				: `
    <!-- Continuation Header for Page ${pIdx + 1} -->
    <div class="text-center" style="border-bottom: 1.5px solid #000; padding-bottom: 3px; margin-bottom: 3px;">
      <div class="header-title" style="font-size: 14px;">${t.shopName}</div>
      <div class="row" style="font-size: 10.5px; font-weight: bold;">
        <span><strong>${t.invNo}</strong> ${escapeHtml(order.invoiceNumber)}</span>
        <span style="font-size: 11.5px; text-decoration: underline;">${escapeHtml(order.customerName)}</span>
        <span>${getPageLabel(pIdx)}</span>
      </div>
      <div style="font-size: 9.5px; color: #333; font-weight: bold; text-align: center; margin-top: 1px;">
        ${getContinuationHeader(pIdx)}
      </div>
    </div>
    `
		}

    <!-- Boxed Items Table for this page (3-Column Legacy Layout: Total | Rate + Item | Qty) -->
    <table class="receipt-grid">
      <thead>
        <tr>
          <th style="text-align: right;">${t.tableTotal}</th>
          <th style="width: 100%; text-align: ${isUrdu ? "right" : "left"};">${t.tableRate} / ${t.tableItem}</th>
          <th style="text-align: center;">${t.tableQty}</th>
        </tr>
      </thead>
      <tbody>
        ${pageRows
					.map(
						(row) => `
          <tr style="${row.isFree ? "background-color: #fafafa; font-weight: bold;" : ""}">
            <td class="num-cell" style="text-align: right; font-family: 'Courier New', Courier, monospace; font-weight: 900; font-size: 12px;">
              ${row.totalDisplay}
            </td>
            <td style="text-align: ${isUrdu ? "right" : "left"};">
              <div class="num-cell" style="font-family: 'Courier New', Courier, monospace; font-size: 11px; font-weight: 800; color: #222; margin-bottom: 1.5px;">
                ${escapeHtml(row.rateDisplay)}
              </div>
              <div style="font-weight: 900; font-size: 12.5px; line-height: 1.2; color: #000;">${escapeHtml(row.name)}</div>
            </td>
            <td class="num-cell" style="text-align: center; font-family: 'Courier New', Courier, monospace; font-weight: 900; font-size: 12.5px;">
              ${row.qty}
            </td>
          </tr>
        `
					)
					.join("")}
      </tbody>
    </table>

    ${
			pIdx < totalPages - 1
				? `
    <!-- Mid-Slip Auto-Cut Notice -->
    <div style="text-align: center; font-size: 10px; font-weight: 900; border: 1.5px dashed #000; padding: 4px 2px; margin-top: 6px; background: #fafafa;">
      ${getContinuationLabel(pIdx)}
    </div>
    `
				: `
    <!-- Boxed Bottom Summary (Only on Final Slip) -->
    <table class="summary-grid">
      <tr>
        <td class="num-cell" style="text-align: right; font-family: 'Courier New', monospace; font-weight: 900; font-size: 12.5px;">
          ${grossSubtotal.toLocaleString()}
        </td>
        <td style="width: 100%; text-align: center; font-weight: 900; font-size: 12px;">
          ${t.itemsCount}: ${billRows.length}
        </td>
        <td class="num-cell" style="text-align: center; font-family: 'Courier New', monospace; font-weight: 900; font-size: 12.5px;">
          ${totalDeliveredPieces}
        </td>
      </tr>

      ${groupRows.map(g => `<tr><td colspan="3" dir="ltr" style="font-size:10px;overflow-wrap:anywhere">${escapeHtml(groupText(g))}</td></tr>`).join("")}
      ${
				discountAmount > 0
					? `
      <tr>
        <td class="num-cell" style="text-align: right; font-family: 'Courier New', monospace; font-weight: 900; font-size: 12px;">
          -${discountAmount.toLocaleString()}
        </td>
        <td colspan="2" style="text-align: ${isUrdu ? "right" : "left"}; font-size: 11.5px; font-weight: 900;">
          ${t.discLabel} ${!groupRows.length && grossSubtotal > 0 ? `(${Math.round((discountAmount / grossSubtotal) * 100)}%)` : ""}
        </td>
      </tr>
      `
					: ""
			}

      ${
				shippingCharges > 0
					? `
      <tr>
        <td class="num-cell" style="text-align: right; font-family: 'Courier New', monospace; font-weight: 900; font-size: 12px;">
          +${shippingCharges.toLocaleString()}
        </td>
        <td colspan="2" style="text-align: ${isUrdu ? "right" : "left"}; font-size: 11.5px; font-weight: 900;">
          ${t.shippingLabel}
        </td>
      </tr>
      `
					: ""
			}

      <tr>
        <td class="num-cell" style="text-align: right; font-family: 'Courier New', monospace; font-weight: 900; font-size: 13px;">
          ${order.netBill.toLocaleString()}
        </td>
        <td colspan="2" style="text-align: ${isUrdu ? "right" : "left"}; font-weight: 900; font-size: 13px;">
          <strong>${t.netLabel}</strong>
        </td>
      </tr>

      <tr>
        <td class="num-cell" style="text-align: right; font-family: 'Courier New', monospace; font-weight: 900; font-size: 12.5px;">
          ${totalPaidOnOrder.toLocaleString()}
        </td>
        <td colspan="2" style="text-align: ${isUrdu ? "right" : "left"}; font-size: 12px; font-weight: 800;">
          <strong>${t.cashLabel}</strong>
        </td>
      </tr>

      ${paymentDetails.map(line => `<tr><td class="num-cell" style="text-align:right">${line.amount.toLocaleString()}</td><td colspan="2">${isUrdu ? line.ur : line.en}</td></tr>`).join("")}
      ${
				openingBal !== 0
					? `
      <tr>
        <td class="num-cell" style="text-align: right; font-family: 'Courier New', monospace; font-weight: 900; font-size: 12.5px;">
          ${openingBal.toLocaleString()}
        </td>
        <td colspan="2" style="text-align: ${isUrdu ? "right" : "left"}; font-size: 12px; font-weight: 800;">
          <strong>${t.openingLabel}</strong>
        </td>
      </tr>
      `
					: ""
			}

      <tr style="background: #f2f2f2;">
        <td class="num-cell" style="border: 2px solid #000; text-align: right; font-family: 'Courier New', monospace; font-weight: 900; font-size: 13.5px;">
          ${cumulativeFinalBalance.toLocaleString()}
        </td>
        <td colspan="2" style="border: 2px solid #000; text-align: ${isUrdu ? "right" : "left"}; font-weight: 900; font-size: 13.5px;">
          <strong>${t.finalLabel}</strong>
        </td>
      </tr>
    </table>

    <!-- Urdu Policy Footer -->
    <div class="terms-box">
      <div>${t.termsNote1} ${t.termsNote2}</div>
      <div style="margin-top: 2px; font-weight: normal; font-size: 9px; color: #444;">
        ${t.warrantyNotice} • ${t.thankYou}
      </div>
    </div>
    `
		}
  </div>
`
	)
	.join("")}
</body>
</html>
		`;

		let printIframe = document.getElementById("thermal-print-iframe") as HTMLIFrameElement;
		if (!printIframe) {
			printIframe = document.createElement("iframe");
			printIframe.id = "thermal-print-iframe";
			printIframe.style.position = "fixed";
			printIframe.style.right = "0";
			printIframe.style.bottom = "0";
			printIframe.style.width = "0";
			printIframe.style.height = "0";
			printIframe.style.border = "none";
			document.body.appendChild(printIframe);
		}

		const iframeDoc = printIframe.contentWindow?.document || printIframe.contentDocument;
		if (iframeDoc) {
			iframeDoc.open();
			iframeDoc.write(printContent);
			iframeDoc.close();

			setTimeout(() => {
				printIframe.contentWindow?.focus();
				printIframe.contentWindow?.print();
			}, 250);
		} else {
			window.print();
		}
	};

	const handleWhatsAppShare = () => {
		let rawPhone = (order.customerPhone || "").replace(/[^0-9]/g, "");
		if (rawPhone.startsWith("0")) {
			rawPhone = "92" + rawPhone.slice(1);
		} else if (!rawPhone.startsWith("92") && rawPhone.length === 10) {
			rawPhone = "92" + rawPhone;
		}

		const isUrdu = language === "ur";
		const itemsSummary = billRows
			.map((r) =>
				r.isFree
					? `  🎁 *[FREE BONUS]*: +${r.qty}x ${r.name} = FREE`
					: `• *${r.name}* (${r.qty}x @ Rs.${r.rateDisplay}) = Rs.${r.totalDisplay}`
			)
			 .concat(groupRows.map(groupText)).join("\n");

		const message = isUrdu
			? `*سرفراز آٹوز — سیلز انوائس*\n` +
				`━━━━━━━━━━━━━━━━━━━━\n` +
				`*بل نمبر:* ${order.invoiceNumber}\n` +
				`*گاہک / پارٹی:* ${order.customerName} (${order.customerCity})\n` +
				`*تاریخ:* ${order.date}\n` +
				`*گودام:* ${translateGodown(order.godown)}\n` +
				`*ادائیگی:* ${translatePayment(order.paymentMethod)}\n\n` +
				`*تفصیل بل و سامان (کل تعداد: ${totalDeliveredPieces}):*\n${itemsSummary}\n\n` +
				`━━━━━━━━━━━━━━━━━━━━\n` +
				`*مال کی رقم:* روپے ${order.totalAmount.toLocaleString()}\n` +
				(discountAmount > 0 ? `*ڈسکاؤنٹ رعایت:* -روپے ${discountAmount.toLocaleString()}\n` : "") +
				(shippingCharges > 0 ? `*کرایہ / فٹنگ:* +روپے ${shippingCharges.toLocaleString()}\n` : "") +
				`*کل صافی بل:* روپے ${order.netBill.toLocaleString()}\n` +
				`*نقد وصولی:* روپے ${totalPaidOnOrder.toLocaleString()}\n` +
				paymentDetails.map(line => `*${line.ur}:* روپے ${line.amount.toLocaleString()}\n`).join("") +
				(openingBal !== 0 ? `*سابقہ بقایا:* روپے ${openingBal.toLocaleString()}\n` : "") +
				`*کل بقایا واجب الادا:* روپے ${cumulativeFinalBalance.toLocaleString()}\n` +
				`━━━━━━━━━━━━━━━━━━━━\n` +
				`اگر مال کی کمی ہو تو 3 دن میں اطلاع دیں، اور تبدیلی کے لیے اصل بل ضروری ہے۔\n` +
				`_سرفراز آٹوز پر تشریف لانے کا شکریہ!_`
			: `*${BRAND_HEADER_WITH_BRANCH} — INVOICE*\n` +
				`━━━━━━━━━━━━━━━━━━━━\n` +
				`*Invoice #:* ${order.invoiceNumber}\n` +
				`*Customer:* ${order.customerName} (${order.customerCity})\n` +
				`*Date:* ${order.date}\n` +
				(BRANCH_LABEL ? `*Branch:* ${BRANCH_LABEL}\n` : "") +
				`*Godown:* ${translateGodown(order.godown)}\n` +
				`*Payment:* ${translatePayment(order.paymentMethod)}\n\n` +
				`*Items (Total Qty: ${totalDeliveredPieces}):*\n${itemsSummary}\n\n` +
				`━━━━━━━━━━━━━━━━━━━━\n` +
				`*Gross Total:* Rs. ${order.totalAmount.toLocaleString()}\n` +
				(discountAmount > 0 ? `*Discount Relief:* -Rs. ${discountAmount.toLocaleString()}\n` : "") +
				(shippingCharges > 0 ? `*Delivery / Fitting:* +Rs. ${shippingCharges.toLocaleString()}\n` : "") +
				`*Net Bill:* Rs. ${order.netBill.toLocaleString()}\n` +
				`*Cash Received:* Rs. ${totalPaidOnOrder.toLocaleString()}\n` +
				paymentDetails.map(line => `*${line.en}:* Rs. ${line.amount.toLocaleString()}\n`).join("") +
				(openingBal !== 0 ? `*Opening Balance:* Rs. ${openingBal.toLocaleString()}\n` : "") +
				`*Final Balance Due:* Rs. ${cumulativeFinalBalance.toLocaleString()}\n` +
				`━━━━━━━━━━━━━━━━━━━━\n` +
				`Please report shortage within 3 days. Return/Exchange requires invoice.\n` +
				`_Thank you for choosing ${BRAND_NAME_WITH_BRANCH}!_`;

		const waUrl = rawPhone
			? `https://wa.me/${rawPhone}?text=${encodeURIComponent(message)}`
			: `https://wa.me/?text=${encodeURIComponent(message)}`;

		window.open(waUrl, "_blank", "noopener,noreferrer");
		setWhatsappSent(true);
		setTimeout(() => setWhatsappSent(false), 4000);
	};

	return (
		<Sheet open={isOpen} onOpenChange={(open) => !open && onClose()}>
			<SheetContent
				side="right"
				showCloseButton={false}
				className="w-full sm:max-w-lg md:max-w-xl p-0 flex flex-col bg-background overflow-hidden border-l"
			>
				{/* Top Actions & Language Bar */}
				<div className="flex flex-col gap-2.5 px-4 sm:px-5 py-3 border-b bg-muted/20 print:hidden">
					{/* Row 1: Title & Main Action Buttons */}
					<div className="flex items-center justify-between gap-2">
						<span className="font-heading font-bold text-sm text-foreground truncate">
							Invoice #{order.invoiceNumber}
						</span>

						<div className="flex items-center gap-1.5 shrink-0">
							<Button
								size="sm"
								variant="outline"
								onClick={handleWhatsAppShare}
								className="h-8 px-2.5 gap-1.5 border-emerald-600/30 text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/30 hover:bg-emerald-100 cursor-pointer shadow-2xs text-xs whitespace-nowrap"
							>
								{whatsappSent ? (
									<>
										<CheckCircle className="size-3.5 text-emerald-600" />
										Sent!
									</>
								) : (
									<>
										<MessageCircle className="size-3.5 text-emerald-600" />
										WhatsApp
									</>
								)}
							</Button>

							<Button
								size="sm"
								variant="outline"
								onClick={() =>
									downloadSaleInvoicePdf(
										order,
										matchedBranch
											? {
													name: matchedBranch.name || matchedBranch.shortName,
													address: matchedBranch.address,
													phone: matchedBranch.phone,
											  }
											: undefined
									)
								}
								className="h-8 px-2.5 gap-1.5 border-rose-500/30 text-rose-700 dark:text-rose-400 bg-rose-50/70 dark:bg-rose-950/30 hover:bg-rose-100 cursor-pointer shadow-2xs text-xs font-semibold whitespace-nowrap"
								title="Download PDF Invoice"
							>
								<FileDown className="size-3.5 text-rose-600" />
								PDF
							</Button>

							<Button
								size="sm"
								onClick={handlePrint}
								className="h-8 px-3 gap-1.5 bg-primary text-primary-foreground hover:bg-primary/90 cursor-pointer shadow-2xs text-xs font-semibold whitespace-nowrap"
							>
								<Printer className="size-3.5" />
								Print Thermal Slip
							</Button>

							<Button
								size="icon-xs"
								variant="ghost"
								onClick={onClose}
								className="size-7 text-muted-foreground hover:text-foreground cursor-pointer shrink-0"
							>
								<X className="size-4" />
								<span className="sr-only">Close</span>
							</Button>
						</div>
					</div>

					{/* Row 2: Compact 2-Tab Switchers (Language & Slip Cut) */}
					<div className="flex items-center justify-between gap-2 pt-1.5 border-t border-border/40">
						<div className="inline-flex rounded-lg border bg-muted/50 p-0.5 shrink-0">
							<button
								type="button"
								onClick={() => setLanguage("en")}
								className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-all cursor-pointer whitespace-nowrap ${
									language === "en"
										? "bg-background text-foreground shadow-2xs font-bold"
										: "text-muted-foreground hover:text-foreground"
								}`}
							>
								English
							</button>
							<button
								type="button"
								onClick={() => setLanguage("ur")}
								className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-all cursor-pointer flex items-center gap-1 whitespace-nowrap ${
									language === "ur"
										? "bg-background text-primary shadow-2xs font-bold"
										: "text-muted-foreground hover:text-foreground"
								}`}
							>
								🇵🇰 اردو
							</button>
						</div>

						<div className="inline-flex rounded-lg border bg-muted/50 p-0.5 shrink-0">
							<button
								type="button"
								onClick={() => setSplitMode("auto")}
								title="Automatically split into manageable slips with printer auto-cut"
								className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-all cursor-pointer flex items-center gap-1 whitespace-nowrap ${
									splitMode === "auto"
										? "bg-background text-foreground shadow-2xs font-bold"
										: "text-muted-foreground hover:text-foreground"
								}`}
							>
								<span>Auto-Cut Split</span>
								{totalPages > 1 && (
									<span className="text-[9px] bg-primary/10 text-primary px-1 rounded font-mono font-bold">
										{totalPages} Slips
									</span>
								)}
							</button>
							<button
								type="button"
								onClick={() => setSplitMode("single")}
								title="Print as a single continuous long paper roll"
								className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-all cursor-pointer whitespace-nowrap ${
									splitMode === "single"
										? "bg-background text-foreground shadow-2xs font-bold"
										: "text-muted-foreground hover:text-foreground"
								}`}
							>
								Single Strip
							</button>
						</div>
					</div>
				</div>

				{/* Scrollable Receipt Body (On-screen preview matching legacy box receipt) */}
				<div className="flex-1 overflow-y-auto p-4 sm:p-5 bg-muted/15 flex flex-col items-center print:p-0 print:m-0 print:bg-white">
					{isOpen && order.status === "Completed" && <InvoiceProfit invoice={order.invoiceNumber} />}
					<div ref={printAreaRef} className="w-full max-w-[340px] flex flex-col items-center">
						{pages.map((pageRows, pIdx) => (
							<div key={pIdx} className="w-full">
								{pIdx > 0 && (
									<div className="my-3 py-1.5 border-y-2 border-dashed border-neutral-400 bg-neutral-100/90 rounded text-center text-[10.5px] font-bold text-neutral-700 flex items-center justify-center gap-1.5 select-none shadow-2xs">
										<Scissors className="size-3 text-neutral-600" />
										<span>
											{language === "ur"
												? `پرنٹر یہاں سے کٹ کرے گا (اگلا پرچہ نیچے ہے)`
												: `Printer Cuts Here (Next Slip Starts Below)`}
										</span>
										<Scissors className="size-3 text-neutral-600" />
									</div>
								)}

								{/* 80mm Optimized Thermal Slip Container */}
								<div
									dir={language === "ur" ? "rtl" : "ltr"}
									className="w-full bg-white text-black p-3.5 sm:p-4 rounded-lg shadow-sm border border-neutral-300 font-sans text-xs leading-snug print:w-full print:max-w-none print:m-0 print:p-2 print:border-none print:shadow-none"
									style={{ height: "fit-content" }}
								>
									{pIdx === 0 ? (
										<>
											{/* Company Header */}
											<div className="text-center space-y-0.5 pb-1">
												<Image
													src="/logo.png"
													alt="Sarfraz Autos Logo"
													width={36}
													height={36}
													className="mx-auto mb-1 object-contain"
												/>
												<h1 className="font-black text-base tracking-wide text-black uppercase">
													{t.shopName}
												</h1>
												{t.branchLine && (
													<p className="text-[11px] font-black text-black leading-tight">
														{t.branchLine}
													</p>
												)}
												{t.address && (
													<p className="text-[10.5px] font-bold text-neutral-800 leading-tight">
														{t.address}
													</p>
												)}
												{t.cityPhone && (
													<p className="text-[10.5px] font-bold text-neutral-700">
														{t.cityPhone}
													</p>
												)}
												<div className="flex items-center justify-end text-[9px] text-neutral-600 pt-0.5 font-bold">
													<span>{getPageLabel(pIdx)}</span>
												</div>
											</div>

											{/* Customer Party Name */}
											<div className="text-center py-1 my-1 border-t border-black">
												<p className="font-black text-sm uppercase tracking-wide underline">
													{order.customerName}
												</p>
											</div>

											{/* Invoice Meta Rows */}
											<div className="border-t border-black pt-1 space-y-0.5 text-[11px]">
												<div className="flex justify-between items-baseline">
													<span><strong>{t.invNo}</strong> <span className="font-mono">{order.invoiceNumber}</span></span>
													<span><strong>{t.date}</strong> {order.date}</span>
												</div>
												<div className="flex justify-between items-baseline text-neutral-900">
													<span><strong>{t.godown}</strong> <u>{translateGodown(order.godown)}</u></span>
												</div>
												<div className="flex justify-between items-baseline border-b-2 border-black pb-1 pt-0.5 font-semibold text-[9.5px]">
													<span>{order.dateTimeFull} {t.ownerLabel}</span>
													<span className="font-bold">
														{translatePayment(order.paymentMethod)}
														{order.paymentProofUrl ? (language === "ur" ? " (سلپ منسلک)" : " (Slip Attached)") : ""}
													</span>
												</div>
											</div>
										</>
									) : (
										/* Continuation Slip Header */
										<div className="text-center pb-1.5 mb-1.5 border-b-2 border-black space-y-0.5">
											<div className="font-black text-sm uppercase text-black">
												{t.shopName}
											</div>
											<div className="flex justify-between items-baseline text-[10.5px] font-bold">
												<span><strong>{t.invNo}</strong> <span className="font-mono">{order.invoiceNumber}</span></span>
												<span className="underline">{order.customerName}</span>
												<span>{getPageLabel(pIdx)}</span>
											</div>
											<div className="text-[9.5px] font-bold text-neutral-700 text-center pt-0.5">
												{getContinuationHeader(pIdx)}
											</div>
										</div>
									)}

									{/* Boxed Grid Table for Items (3-Column Legacy Layout) */}
									<table className="w-full border-collapse border border-black mt-2 text-xs">
										<thead>
											<tr className="bg-neutral-100 font-bold border-b border-black text-[11.5px]">
												<th className="border border-black p-1 text-right w-[22%] whitespace-nowrap">{t.tableTotal}</th>
												<th className={`border border-black p-1 ${language === "ur" ? "text-right" : "text-left"}`}>
													{t.tableRate} / {t.tableItem}
												</th>
												<th className="border border-black p-1 text-center w-[14%] whitespace-nowrap">{t.tableQty}</th>
											</tr>
										</thead>
										<tbody>
											{pageRows.map((row, idx) => (
												<tr
													key={idx}
													className={row.isFree ? "bg-neutral-50 font-bold" : ""}
												>
													<td className="border border-black p-1 text-right font-mono font-bold text-[12.5px] whitespace-nowrap">
														{row.totalDisplay}
													</td>
													<td className={`border border-black p-1 ${language === "ur" ? "text-right" : "text-left"}`}>
														<div dir="ltr" className="font-mono text-[11px] font-bold text-neutral-700 mb-0.5 flex items-center gap-1.5 flex-wrap">
															{row.isFree ? (
																<span>{row.rateDisplay}</span>
															) : row.discountedRate !== undefined && row.discountedRate < (row.originalRate || 0) ? (
																<>
																	<span className="font-black text-black">{row.originalRate?.toLocaleString()}</span>
																	<span className="text-[10px] font-extrabold text-emerald-800 bg-emerald-100/90 px-1 rounded border border-emerald-300">
																		({row.discountedRate.toLocaleString()})
																	</span>
																</>
															) : (
																<span className="font-black text-black">{row.rateDisplay}</span>
															)}
														</div>
														<div className="font-black text-[12.5px] leading-tight text-black">{row.name}</div>
													</td>
													<td className="border border-black p-1 text-center font-mono font-black text-[13px] whitespace-nowrap">
														{row.qty}
													</td>
												</tr>
											))}
										</tbody>
									</table>

									{/* If NOT the final page: show continuation footer bar */}
									{pIdx < totalPages - 1 ? (
										<div className="mt-2.5 pt-1.5 border-t border-dashed border-black text-center font-black text-[10px] text-neutral-800">
											{getContinuationLabel(pIdx)}
										</div>
									) : (
										<>
											{/* Boxed Bottom Summary Section */}
											<table className="w-full border-collapse border-2 border-t-0 border-black text-xs">
												<tbody>
													{/* Total Amount & Total Quantity */}
													<tr className="border-b border-black font-bold">
														<td className="border border-black p-1 text-right font-mono w-[22%] font-black text-[13px]">
															{grossSubtotal.toLocaleString()}
														</td>
														<td className="border border-black p-1 text-center font-bold text-xs">
															{t.itemsCount}: {billRows.length}
														</td>
														<td className="border border-black p-1 text-center font-mono w-[12%] font-black text-sm">
															{totalDeliveredPieces}
														</td>
													</tr>

													{groupRows.map(g => <tr key={g.code}><td colSpan={3} dir="ltr" className="border border-black p-1 text-xs break-all">{groupText(g)}</td></tr>)}
													{discountAmount > 0 && (
														<tr className="border-b border-black">
															<td className="border border-black p-1 text-right font-mono font-bold text-xs">
																-{discountAmount.toLocaleString()}
															</td>
															<td colSpan={2} className={`border border-black p-1 ${language === "ur" ? "text-right" : "text-left"} text-[10.5px] font-bold`}>
																<strong>{t.discLabel}</strong> {!groupRows.length && discountableGross > 0 ? `(${Math.round((discountAmount / discountableGross) * 100)}%)` : ""}
															</td>
														</tr>
													)}

													{/* Delivery / Fitting Charges if present */}
													{shippingCharges > 0 && (
														<tr className="border-b border-black">
															<td className="border border-black p-1 text-right font-mono font-bold text-xs">
																+{shippingCharges.toLocaleString()}
															</td>
															<td colSpan={2} className={`border border-black p-1 ${language === "ur" ? "text-right" : "text-left"} text-[10.5px] font-bold`}>
																<strong>{t.shippingLabel}</strong>
															</td>
														</tr>
													)}

													{/* Net Bill */}
													<tr className="border-b border-black font-bold">
														<td className="border border-black p-1 text-right font-mono text-sm font-black">
															{order.netBill.toLocaleString()}
														</td>
														<td colSpan={2} className={`border border-black p-1 ${language === "ur" ? "text-right" : "text-left"} font-black text-[13px]`}>
															<strong>{t.netLabel}</strong>
														</td>
													</tr>

													{/* Cash Received */}
													<tr className="border-b border-black">
														<td className="border border-black p-1 text-right font-mono font-bold text-xs">
															{totalPaidOnOrder.toLocaleString()}
														</td>
														<td colSpan={2} className={`border border-black p-1 ${language === "ur" ? "text-right" : "text-left"} text-[11px] font-bold`}>
															<strong>{t.cashLabel}</strong>
														</td>
													</tr>

													{paymentDetails.map(line => <tr key={line.en}>
														<td className="border border-black p-1 text-right font-mono">{line.amount.toLocaleString()}</td>
														<td colSpan={2} className="border border-black p-1 text-[10px]">{language === "ur" ? line.ur : line.en}</td>
													</tr>)}
													{/* Opening Balance if applicable */}
													{openingBal !== 0 && (
														<tr className="border-b border-black">
															<td className="border border-black p-1 text-right font-mono font-bold">
																{openingBal.toLocaleString()}
															</td>
															<td colSpan={2} className={`border border-black p-1 ${language === "ur" ? "text-right" : "text-left"} text-[10px]`}>
																<strong>{t.openingLabel}</strong>
															</td>
														</tr>
													)}

													{/* Highlighted Final Balance Box (Double thick border as in video) */}
													<tr className="bg-neutral-100 border-t-2 border-black">
														<td className="border-2 border-black p-1.5 text-right font-mono font-black text-[15px]">
															{cumulativeFinalBalance.toLocaleString()}
														</td>
														<td colSpan={2} className={`border-2 border-black p-1.5 ${language === "ur" ? "text-right" : "text-left"} font-black text-[13.5px]`}>
															<strong>{t.finalLabel}</strong>
														</td>
													</tr>
												</tbody>
											</table>

											{/* Urdu Disclaimer & Policy Footer */}
											<div className="mt-3 pt-1.5 border-t border-black text-center font-bold text-[10.5px] text-neutral-900 leading-snug">
												<p>{t.termsNote1} {t.termsNote2}</p>
												<p className="text-[9.5px] font-normal text-neutral-700 mt-1">
													{t.warrantyNotice} • {t.thankYou}
												</p>
											</div>
										</>
									)}
								</div>
							</div>
						))}
					</div>
				</div>

				{/* Bottom Footer inside Sheet */}
				<SheetFooter className="px-4 py-2.5 border-t bg-muted/20 flex flex-row items-center justify-between print:hidden">
					<span className="text-[11px] text-muted-foreground truncate">
						Thermal slip formatted in legacy boxed grid structure.
					</span>
					<div className="flex items-center gap-2 shrink-0">
						<Button size="sm" onClick={handlePrint} className="cursor-pointer gap-1.5 h-8 text-xs font-semibold">
							<Printer className="size-3.5" />
							Print Slip
						</Button>
						<Button variant="outline" size="sm" onClick={onClose} className="cursor-pointer h-8 text-xs">
							Close
						</Button>
					</div>
				</SheetFooter>
			</SheetContent>
		</Sheet>
	);
}
