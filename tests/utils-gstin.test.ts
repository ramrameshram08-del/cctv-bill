import { describe, expect, it } from 'vitest'
import { computeGstinCheckDigit, validateGstin } from '@/lib/gstin'
import { formatDateIN, formatDocSequencePreview, formatINR, getFyCode } from '@/lib/utils'

describe('formatINR', () => {
  it('formats Indian digit grouping accurately', () => {
    expect(formatINR('123456')).toBe('₹1,23,456.00')
    expect(formatINR('12345678.9')).toBe('₹1,23,45,678.90')
    expect(formatINR('999.995')).toBe('₹1,000.00')
    expect(formatINR('-0.01')).toBe('−₹0.01')
    expect(formatINR('0')).toBe('₹0.00')
  })
})

describe('formatDateIN and getFyCode', () => {
  it('formats dates as DD/MM/YYYY', () => {
    expect(formatDateIN('2026-12-25')).toBe('25/12/2026')
    expect(formatDateIN('2027-04-01')).toBe('01/04/2027')
  })

  it('rolls over Indian FY on 1 April', () => {
    expect(getFyCode('2027-03-31')).toBe('26-27')
    expect(getFyCode('2027-04-01')).toBe('27-28')
    expect(getFyCode('2026-12-25')).toBe('26-27')
  })

  it('formats document sequence previews within Rule 46 16-char limit', () => {
    expect(formatDocSequencePreview('INV', '/', '26-27', 4, 1)).toBe('INV/26-27/0001')
    expect('INV/26-27/0001'.length).toBe(14)
  })
})

describe('validateGstin', () => {
  it('accepts blank (optional) GSTIN', () => {
    expect(validateGstin('')).toEqual({ valid: true, stateCode: null, error: null })
  })

  it('validates format and mod-36 check digit', () => {
    const base = '27AABCU9603R1Z'
    const digit = computeGstinCheckDigit(base)
    const validGstin = base + digit
    expect(validateGstin(validGstin)).toEqual({ valid: true, stateCode: '27', error: null })
    expect(validateGstin(validGstin.toLowerCase()).valid).toBe(true)

    const wrongDigit = digit === '5' ? '6' : '5'
    const bad = validateGstin(base + wrongDigit)
    expect(bad.valid).toBe(false)
    expect(bad.error).toMatch(/check digit/i)
  })

  it('rejects malformed GSTINs', () => {
    expect(validateGstin('27ABCDE').valid).toBe(false)
    expect(validateGstin('XXAABCU9603R1Z5').valid).toBe(false)
  })
})
