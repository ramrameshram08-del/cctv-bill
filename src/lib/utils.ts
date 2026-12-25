import { clsx, type ClassValue } from 'clsx'
import Decimal from 'decimal.js'
import { twMerge } from 'tailwind-merge'

Decimal.set({ rounding: Decimal.ROUND_HALF_UP, precision: 28 })

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/**
 * Formats a decimal string/number/Decimal using Indian digit grouping (e.g. ₹1,23,456.00).
 * Uses decimal.js rounding (never JS floating point arithmetic).
 */
export function formatINR(value: string | number | Decimal | null | undefined, showSymbol = true): string {
  const safe = value === null || value === undefined || value === '' ? '0' : String(value)
  let dec: Decimal
  try {
    dec = new Decimal(safe).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
  } catch {
    dec = new Decimal(0)
  }
  const negative = dec.isNegative()
  const abs = dec.abs().toFixed(2)
  const [intPart = '0', fracPart = '00'] = abs.split('.')
  let grouped = intPart
  if (intPart.length > 3) {
    const last3 = intPart.slice(-3)
    const rest = intPart.slice(0, -3)
    grouped = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last3
  }
  const prefix = `${negative ? '−' : ''}${showSymbol ? '₹' : ''}`
  return `${prefix}${grouped}.${fracPart}`
}

/** Formats ISO date/timestamp as DD/MM/YYYY */
export function formatDateIN(value: string | Date | null | undefined): string {
  if (!value) return '—'
  const date = typeof value === 'string' ? new Date(value.length === 10 ? `${value}T00:00:00` : value) : value
  if (Number.isNaN(date.getTime())) return '—'
  const dd = String(date.getDate()).padStart(2, '0')
  const mm = String(date.getMonth() + 1).padStart(2, '0')
  const yyyy = date.getFullYear()
  return `${dd}/${mm}/${yyyy}`
}

/** Formats bytes concisely (KB/MB/GB) */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
  const val = bytes / Math.pow(1024, idx)
  return `${val >= 100 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`
}

/** Indian financial year code (1 April - 31 March), e.g. 2026-12-25 -> "26-27" */
export function getFyCode(dateInput: Date | string = new Date()): string {
  const date = typeof dateInput === 'string' ? new Date(dateInput.length === 10 ? `${dateInput}T00:00:00` : dateInput) : dateInput
  const year = date.getFullYear()
  const month = date.getMonth() + 1
  const startYear = month >= 4 ? year : year - 1
  const endYear = startYear + 1
  return `${String(startYear % 100).padStart(2, '0')}-${String(endYear % 100).padStart(2, '0')}`
}

export function formatDocSequencePreview(prefix: string, separator: string, fyCode: string, padWidth: number, nextNo: number): string {
  const num = String(nextNo).padStart(padWidth, '0')
  return `${prefix}${separator}${fyCode}${separator}${num}`
}
