import { describe, expect, it } from 'vitest'
import { sanitizeSpreadsheetCell } from '@/lib/export'
import { buildPdfFilename } from '@/pdf/pdf-actions'
import type { DocumentRecord } from '@/lib/domain-types'

describe('Security & export hygiene', () => {
  it('neutralizes CSV/Excel formula injection payloads', () => {
    expect(sanitizeSpreadsheetCell('=CMD|"/c calc"!A0')).toBe("'=CMD|\"/c calc\"!A0")
    expect(sanitizeSpreadsheetCell('+SUM(A1:A2)')).toBe("'+SUM(A1:A2)")
    expect(sanitizeSpreadsheetCell('-1+2')).toBe("'-1+2")
    expect(sanitizeSpreadsheetCell('@evil')).toBe("'@evil")
    expect(sanitizeSpreadsheetCell(1250.5)).toBe(1250.5)
    expect(sanitizeSpreadsheetCell('Hikvision 2MP')).toBe('Hikvision 2MP')
  })

  it('builds safe PDF filenames matching INV-26-27-0001_CustomerName.pdf', () => {
    const doc = {
      doc_no: 'INV/26-27/0001',
      doc_type: 'invoice',
      customer_snapshot: { name: 'Sharma ../../Electronics & Co.' },
    } as unknown as DocumentRecord
    expect(buildPdfFilename(doc)).toBe('INV-26-27-0001_SharmaElectronicsCo.pdf')
  })
})
