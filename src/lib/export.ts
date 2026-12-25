import Papa from 'papaparse'

/** Neutralize spreadsheet formula injection (CWE-1236) in exported cells. */
export function sanitizeSpreadsheetCell(value: unknown): string | number {
  if (value === null || value === undefined) return ''
  if (typeof value === 'number') return Number.isFinite(value) ? value : ''
  const s = String(value)
  if (/^[=+\-@\t\r]/.test(s)) return `'${s}`
  return s
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function exportCsv(filename: string, headers: string[], rows: unknown[][]): void {
  const safeRows = rows.map((r) => r.map(sanitizeSpreadsheetCell))
  const csv = Papa.unparse({ fields: headers, data: safeRows })
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' })
  triggerDownload(blob, filename.endsWith('.csv') ? filename : `${filename}.csv`)
}

export interface ExcelSheetData {
  name: string
  headers: string[]
  rows: unknown[][]
}

/** Lazy-loads ExcelJS (MIT) so the initial app bundle stays fast. */
export async function exportExcel(filename: string, sheets: ExcelSheetData[]): Promise<void> {
  const { default: ExcelJS } = await import('exceljs')
  const wb = new ExcelJS.Workbook()
  wb.created = new Date()

  for (const sheet of sheets) {
    const safeName = sheet.name.replace(/[\\/*?:[\]]/g, '').slice(0, 31) || 'Sheet'
    const ws = wb.addWorksheet(safeName)
    ws.addRow(sheet.headers)
    const headerRow = ws.getRow(1)
    headerRow.font = { bold: true }
    for (const r of sheet.rows) {
      ws.addRow(r.map(sanitizeSpreadsheetCell))
    }
    ws.columns.forEach((col) => {
      col.width = 18
    })
  }

  const buffer = await wb.xlsx.writeBuffer()
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  triggerDownload(blob, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`)
}

/** Parses uploaded .csv or .xlsx into array of header-keyed string records. */
export async function parseImportFile(file: File): Promise<Record<string, string>[]> {
  const lower = file.name.toLowerCase()
  if (lower.endsWith('.csv')) {
    const text = await file.text()
    const parsed = Papa.parse<Record<string, string>>(text, {
      header: true,
      skipEmptyLines: true,
      transformHeader: (h) => h.trim().toLowerCase(),
    })
    return parsed.data
  }
  if (lower.endsWith('.xlsx')) {
    const { default: ExcelJS } = await import('exceljs')
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(await file.arrayBuffer())
    const ws = wb.worksheets[0]
    if (!ws) return []
    const headers: string[] = []
    const records: Record<string, string>[] = []
    ws.eachRow((row, rowNo) => {
      if (rowNo === 1) {
        row.eachCell((cell, col) => {
          headers[col] = String(cell.value ?? '').trim().toLowerCase()
        })
        return
      }
      const rec: Record<string, string> = {}
      let hasData = false
      for (let col = 1; col < headers.length; col++) {
        const key = headers[col]
        if (!key) continue
        const val = row.getCell(col).text?.trim() ?? ''
        rec[key] = val
        if (val) hasData = true
      }
      if (hasData) records.push(rec)
    })
    return records
  }
  throw new Error('Upload a .csv or .xlsx file.')
}
