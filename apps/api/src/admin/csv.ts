import type { Response } from "express";

/** Quotes a CSV cell; a leading = + - @ is prefixed so spreadsheets don't run it as a formula. */
function cell(value: string): string {
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function toCsv(rows: string[][]): string {
  return rows.map((row) => row.map(cell).join(",")).join("\r\n") + "\r\n";
}

/** Sends a CSV download ("Export", "Download report"). */
export function csv(response: Response, filename: string, rows: string[][]): void {
  response.setHeader("Content-Type", "text/csv; charset=utf-8");
  response.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  response.send("﻿" + toCsv(rows));
}
