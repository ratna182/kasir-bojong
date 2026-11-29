export const BRAND_NAME =
  process.env.NEXT_PUBLIC_BRAND_NAME?.trim() || 'Seafood Vian Jaya 08'

export const STORE_NAME =
  stripPusat(process.env.NEXT_PUBLIC_STORE_NAME) || 'Seafood Vian Jaya 08 Pinang Ranti'

export const DEFAULT_BRANCH_NAME =
  stripPusat(process.env.NEXT_PUBLIC_BRANCH_NAME) || 'Pinang Ranti'

export const DEFAULT_BRANCH_KODE =
  process.env.NEXT_PUBLIC_BRANCH_KODE?.trim() || 'PINANG-1'

export const CONTACT_WA = process.env.NEXT_PUBLIC_CONTACT_WA?.trim() || '0852-8000-4508'

/** Label cabang yang dicetak di header struk, terpisah dari nama warung di database. */
export const RECEIPT_BRANCH_NAME =
  stripPusat(process.env.NEXT_PUBLIC_RECEIPT_BRANCH_NAME) || 'Seafood Vian Jaya 08 Pinang Ranti'

/**
 * Struk dan laporan tidak boleh menampilkan kata "Pusat". Database masih menyimpan nama warung
 * lama, jadi label dibersihkan saat dicetak agar data historis tetap utuh.
 */
export function stripPusat(value: string | null | undefined): string {
  if (!value) return ''
  return value
    .replace(/\s*\(\s*pusat\s*\)/gi, '')
    .replace(/(\s*[-–—]\s*pusat|\s+pusat)\s*$/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

const socialHandles: Array<[string, string | undefined]> = [
  ['IG', process.env.NEXT_PUBLIC_INSTAGRAM ?? 'Seafoodvianjaya.id'],
  ['FB', process.env.NEXT_PUBLIC_FACEBOOK ?? 'Seafoodvianjaya'],
  ['TT', process.env.NEXT_PUBLIC_TIKTOK ?? 'Seafoodvianjaya'],
]

export const SOCIAL_LINES: string[] = socialHandles.flatMap(([label, handle]) => {
  const value = handle?.trim()
  return value ? [`${label} : ${value}`] : []
})

export function formatBranchLine(branchName: string | null | undefined): string {
  return `Cabang : ${stripPusat(branchName) || DEFAULT_BRANCH_NAME}`
}
