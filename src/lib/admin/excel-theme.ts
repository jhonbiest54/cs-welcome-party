import "server-only";
import type ExcelJS from "exceljs";

/**
 * Converts a 1-based column index (1 -> A, 27 -> AA) to an Excel column letter.
 */
export function colLetter(colIndex: number): string {
  let n = colIndex;
  let s = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s || "A";
}

export interface SheetThemeOptions {
  reportTitle: string;
  subtitle: string;
  autoFilter?: boolean;
  /** Optional footer summary config applied before styling */
  totalsRow?: {
    labelCol: number;
    label: string;
    /** Map of 1-based column index to Excel formula generator (receives firstDataRow, lastDataRow) or static value */
    formulas?: Record<
      number,
      | ((firstDataRow: number, lastDataRow: number, col: string) => string)
      | string
      | number
    >;
  };
}

/**
 * Applies the AWKUM CS Party orange header block, frozen header row,
 * alternating warm stripes, number formats, and optional live totals row.
 * Call this AFTER defining `ws.columns` and adding all data rows (starting at row 1/2).
 */
export function applyOrangeSheetTheme(
  ws: ExcelJS.Worksheet,
  opts: SheetThemeOptions
): void {
  const colCount = Math.max(ws.columnCount, 2);
  const originalDataCount = Math.max(0, ws.rowCount - 1);

  // Insert 2 banner rows above the table header (header moves from row 1 -> row 3)
  ws.spliceRows(1, 0, [opts.reportTitle], [opts.subtitle]);

  const HEADER_ROW_NUM = 3;
  const FIRST_DATA_ROW = 4;
  const LAST_DATA_ROW =
    originalDataCount > 0 ? FIRST_DATA_ROW + originalDataCount - 1 : FIRST_DATA_ROW - 1;

  // Row 1: Primary Burnt-Orange Title Block
  const titleRow = ws.getRow(1);
  titleRow.height = 30;
  ws.mergeCells(1, 1, 1, colCount);
  const titleCell = titleRow.getCell(1);
  titleCell.value = opts.reportTitle;
  titleCell.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FFEA580C" },
  };
  titleCell.font = { bold: true, size: 13, color: { argb: "FFFFFFFF" } };
  titleCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };

  // Row 2: Warm Soft-Orange Metadata Subtitle Block
  const subRow = ws.getRow(2);
  subRow.height = 22;
  ws.mergeCells(2, 1, 2, colCount);
  const subCell = subRow.getCell(1);
  subCell.value = opts.subtitle;
  subCell.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FFFFF7ED" },
  };
  subCell.font = { bold: true, size: 10, color: { argb: "FF9A3412" } };
  subCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  subCell.border = {
    bottom: { style: "thin", color: { argb: "FFFDBA74" } },
  };

  // Row 3: Table Column Headers (Vivid Orange Theme)
  const headerRow = ws.getRow(HEADER_ROW_NUM);
  headerRow.height = 26;
  headerRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
    if (colNumber > colCount) return;
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFC2410C" },
    };
    cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10.5 };
    cell.alignment = { vertical: "middle", horizontal: "left" };
    cell.border = {
      bottom: { style: "medium", color: { argb: "FF7C2D12" } },
      top: { style: "thin", color: { argb: "FFF97316" } },
    };
  });

  // Freeze banner + table header rows
  ws.views = [{ state: "frozen", ySplit: HEADER_ROW_NUM }];
  if (opts.autoFilter !== false) {
    ws.autoFilter = {
      from: { row: HEADER_ROW_NUM, column: 1 },
      to: { row: HEADER_ROW_NUM, column: colCount },
    };
  }

  // Style data rows (4..LAST_DATA_ROW)
  for (let r = FIRST_DATA_ROW; r <= LAST_DATA_ROW; r++) {
    const row = ws.getRow(r);
    row.height = 22;
    const isEven = (r - FIRST_DATA_ROW) % 2 === 1;
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      if (colNumber > colCount) return;
      if (isEven) {
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FFFFFBF7" },
        };
      }
      cell.border = {
        bottom: { style: "thin", color: { argb: "FFE7DFD4" } },
      };
      cell.alignment = { vertical: "middle", wrapText: true };
      const isFormula =
        typeof cell.value === "object" &&
        cell.value !== null &&
        "formula" in cell.value;
      if ((typeof cell.value === "number" || isFormula) && cell.numFmt !== "@") {
        const colHeader = String(headerRow.getCell(colNumber).value ?? "");
        if (colHeader.includes("PKR") || colHeader === "Amount") {
          cell.numFmt = '#,##0 "PKR"';
        }
      }
    });
  }

  // Optional live Excel formula Totals / Summary footer row
  if (opts.totalsRow && originalDataCount > 0) {
    const totalRowNum = LAST_DATA_ROW + 1;
    const totalRow = ws.getRow(totalRowNum);
    totalRow.height = 24;

    const labelCell = totalRow.getCell(opts.totalsRow.labelCol);
    labelCell.value = opts.totalsRow.label;

    if (opts.totalsRow.formulas) {
      for (const [colStr, spec] of Object.entries(opts.totalsRow.formulas)) {
        const cIdx = Number(colStr);
        if (!Number.isFinite(cIdx) || cIdx < 1 || cIdx > colCount) continue;
        const targetCell = totalRow.getCell(cIdx);
        const letter = colLetter(cIdx);
        if (typeof spec === "function") {
          targetCell.value = {
            formula: spec(FIRST_DATA_ROW, LAST_DATA_ROW, letter),
          };
        } else {
          targetCell.value = spec;
        }
        const colHeader = String(headerRow.getCell(cIdx).value ?? "");
        if (colHeader.includes("PKR") || colHeader === "Amount") {
          targetCell.numFmt = '#,##0 "PKR"';
        }
      }
    }

    totalRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      if (colNumber > colCount) return;
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FFFFEDD5" },
      };
      cell.font = { bold: true, color: { argb: "FF7C2D12" }, size: 10.5 };
      cell.alignment = { vertical: "middle" };
      cell.border = {
        top: { style: "thin", color: { argb: "FFF97316" } },
        bottom: { style: "double", color: { argb: "FFEA580C" } },
      };
    });
  }
}
