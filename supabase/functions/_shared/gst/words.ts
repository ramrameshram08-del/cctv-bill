import Decimal from 'decimal.js'

const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
]

const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']

function twoDigits(n: number): string {
  if (n < 20) return ONES[n] ?? ''
  const t = Math.floor(n / 10)
  const o = n % 10
  return `${TENS[t] ?? ''}${o ? ' ' + (ONES[o] ?? '') : ''}`.trim()
}

function threeDigits(n: number): string {
  const h = Math.floor(n / 100)
  const r = n % 100
  const parts: string[] = []
  if (h) parts.push(`${ONES[h] ?? ''} Hundred`)
  if (r) parts.push(twoDigits(r))
  return parts.join(' ').trim()
}

/** Converts non-negative integer to Indian numbering words (Thousand, Lakh, Crore). */
export function integerToIndianWords(raw: bigint): string {
  if (raw === 0n) return 'Zero'
  const parts: string[] = []
  let n = raw

  const crore = Number(n / 10000000n)
  n %= 10000000n
  const lakh = Number(n / 100000n)
  n %= 100000n
  const thousand = Number(n / 1000n)
  n %= 1000n
  const rest = Number(n)

  if (crore > 0) parts.push(`${integerToIndianWords(BigInt(crore))} Crore`)
  if (lakh > 0) parts.push(`${twoDigits(lakh)} Lakh`)
  if (thousand > 0) parts.push(`${twoDigits(thousand)} Thousand`)
  if (rest > 0) parts.push(threeDigits(rest))

  return parts.join(' ').replace(/\s+/g, ' ').trim()
}

/** Formats rupee amount in Indian words, e.g. "Rupees Thirteen Thousand Five Hundred Seventy Only". */
export function amountInWordsINR(amount: string | Decimal): string {
  const dec = new Decimal(amount || 0).abs().toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
  const fixed = dec.toFixed(2)
  const [intStr = '0', paiseStr = '00'] = fixed.split('.')
  const rupees = BigInt(intStr)
  const paise = Number(paiseStr)

  const rupeeWords = integerToIndianWords(rupees)
  if (paise > 0) {
    return `Rupees ${rupeeWords} and ${twoDigits(paise)} Paise Only`
  }
  return `Rupees ${rupeeWords} Only`
}
