const GSTIN_CHARSET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/

export interface GstinCheckResult {
  valid: boolean
  stateCode: string | null
  error: string | null
}

/**
 * Validates Indian GSTIN format and official mod-36 check digit.
 * Empty string is treated as valid (optional field); caller checks requiredness.
 */
export function validateGstin(raw: string): GstinCheckResult {
  const value = raw.trim().toUpperCase()
  if (!value) {
    return { valid: true, stateCode: null, error: null }
  }
  if (value.length !== 15) {
    return { valid: false, stateCode: null, error: 'GSTIN must be 15 characters.' }
  }
  if (!GSTIN_REGEX.test(value)) {
    return { valid: false, stateCode: null, error: 'GSTIN format looks invalid (check digits/letters).' }
  }
  const stateCode = value.slice(0, 2)
  const expected = computeGstinCheckDigit(value.slice(0, 14))
  if (value[14] !== expected) {
    return {
      valid: false,
      stateCode,
      error: `GSTIN check digit mismatch (expected "${expected}" as last character).`,
    }
  }
  return { valid: true, stateCode, error: null }
}

export function computeGstinCheckDigit(first14: string): string {
  let sum = 0
  for (let i = 0; i < 14; i++) {
    const ch = first14[i] ?? ''
    const code = GSTIN_CHARSET.indexOf(ch)
    if (code < 0) return ''
    const factor = i % 2 === 0 ? 1 : 2
    const product = code * factor
    sum += Math.floor(product / 36) + (product % 36)
  }
  const check = (36 - (sum % 36)) % 36
  return GSTIN_CHARSET[check] ?? ''
}
