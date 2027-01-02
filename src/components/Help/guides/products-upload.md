<!-- Inventory | products/upload -->
# Import from Excel

Update a price list or create catalog items. Use Import stock from Excel for a delivery with quantities.

## Assign a price list to a group

1. Under Import settings choose Product group. For example, choose A for a Crown list. Keep current groups leaves existing assignments alone.
2. Select New for new items or All existing for matching products. Leave Also update existing prices and offers off to change only the group on existing products.
3. Check the selected count across filters and confirm. Check the group filter in All Products. Earlier saved invoices keep their original group details.

## Steps and controls

1. Choose XLSX, XLS or CSV with ITEM CODE, MODEL, NAME and CP. CP is the price column. Choose which price to update.
2. Check Match retail prices to wholesale and Update trade schemes before selecting rows. A scheme is a buy-and-get-free offer.
3. Use New, Price changes, Same price or Scheme changes to filter. Select rows or use a selection shortcut. Switching filters keeps selections. Clear selection to start again.
4. Download skipped products, correct the original values using the sheet, row and reason, then upload again. Keep the first valid occurrence of each code.
5. Review the selected count across all filters. Apply changes opens a summary. Cancel to revise or Confirm and apply to save.

## Prepare the file

1. Keep ITEM CODE as text to preserve leading zeros. MODEL identifies the bike. NAME describes the part.
2. CP needs a positive number with up to two decimal places. Blank, negative, zero and extra decimal prices need correction.
3. QTY 10 and FOC 1 describe buy ten and get one free. They are not stock receipts. Use Import stock from Excel for a delivery.

## Select and confirm

1. New means an unmatched code. Price changes compares the chosen field. Same price can still include a new promotion. Scheme changes includes new or changed offers.
2. Nothing starts selected. A tab filters the view. A row checkbox selects one code. The header checkbox selects filtered rows. Selection shortcuts can replace the selection across filters.
3. Apply changes stays disabled until selection. Cancel keeps the preview. Confirm and apply saves selected rows. One product can count towards both price and scheme changes.

## Correct skipped entries

1. Read the original sheet, row, code, product and reason. Blank spreadsheet lines count towards the row number.
2. Download skipped products creates a correction file. Keep the headers and fix only the incorrect values. Check duplicate codes across sheets before re-uploading.
3. A sheet missing its headers must be repaired in the original file. Replacing a file resets the preview and selection.

## What changes elsewhere

Price changes appear in All Products and future sales. A scheme can also count as a price change on the same product. Price uploads do not receive stock or settle a vendor bill.

## Example

If one price is blank, valid rows still reach preview. Correct the skipped row to 125.50. A sheet missing its headers must be fixed in the original workbook.

## Access

Use the Import from Excel page if it appears in your menu. Ask an admin for access if it is missing.
