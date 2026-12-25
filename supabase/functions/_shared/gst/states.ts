// Pure TypeScript GST domain helpers — zero Node/DOM dependencies.
// Shared identically between browser preview (@gst/*) and Supabase Edge Functions (Deno).

export const UTGST_STATE_CODES = new Set(['04', '26', '31', '35', '38', '97'])

export const STANDARD_GST_SLABS = [0, 5, 18, 40] as const

export const GST_STATE_NAMES: Record<string, string> = {
  '01': 'Jammu and Kashmir',
  '02': 'Himachal Pradesh',
  '03': 'Punjab',
  '04': 'Chandigarh',
  '05': 'Uttarakhand',
  '06': 'Haryana',
  '07': 'Delhi',
  '08': 'Rajasthan',
  '09': 'Uttar Pradesh',
  '10': 'Bihar',
  '11': 'Sikkim',
  '12': 'Arunachal Pradesh',
  '13': 'Nagaland',
  '14': 'Manipur',
  '15': 'Mizoram',
  '16': 'Tripura',
  '17': 'Meghalaya',
  '18': 'Assam',
  '19': 'West Bengal',
  '20': 'Jharkhand',
  '21': 'Odisha',
  '22': 'Chhattisgarh',
  '23': 'Madhya Pradesh',
  '24': 'Gujarat',
  '26': 'Dadra and Nagar Haveli and Daman and Diu',
  '27': 'Maharashtra',
  '29': 'Karnataka',
  '30': 'Goa',
  '31': 'Lakshadweep',
  '32': 'Kerala',
  '33': 'Tamil Nadu',
  '34': 'Puducherry',
  '35': 'Andaman and Nicobar Islands',
  '36': 'Telangana',
  '37': 'Andhra Pradesh',
  '38': 'Ladakh',
  '97': 'Other Territory',
}

export function isUtWithoutLegislature(stateCode: string): boolean {
  return UTGST_STATE_CODES.has(stateCode)
}

export function getStateName(stateCode: string | null | undefined): string {
  if (!stateCode) return ''
  return GST_STATE_NAMES[stateCode] ?? ''
}

export function getFinancialYearCode(isoDate: string): string {
  const parts = isoDate.slice(0, 10).split('-')
  const year = Number(parts[0])
  const month = Number(parts[1])
  if (!year || !month) {
    const now = new Date()
    const y = now.getFullYear()
    const m = now.getMonth() + 1
    const sy = m >= 4 ? y : y - 1
    return `${String(sy % 100).padStart(2, '0')}-${String((sy + 1) % 100).padStart(2, '0')}`
  }
  const startYear = month >= 4 ? year : year - 1
  return `${String(startYear % 100).padStart(2, '0')}-${String((startYear + 1) % 100).padStart(2, '0')}`
}
