import type { ShopifyExportRow } from '../types/database'

const DEFAULT_SHOPIFY_HEADERS: readonly string[] = [
  'Handle',
  'Title',
  'Vendor',
  'Published',
  'Option1 Name',
  'Option1 Value',
  'Option2 Name',
  'Option2 Value',
  'Variant SKU',
  'Variant Inventory Tracker',
  'Variant Inventory Qty',
  'Variant Inventory Policy',
  'Variant Fulfillment Service',
  'Variant Price',
  'Variant Barcode',
  'Image Src',
  'Status',
]

function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) {
    return ''
  }

  const text = String(value)
  if (
    text.includes(',') ||
    text.includes('"') ||
    text.includes('\n') ||
    text.includes('\r')
  ) {
    return `"${text.replace(/"/g, '""')}"`
  }

  return text
}

function buildDefaultFilename(): string {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `shopify-inventario-${year}-${month}-${day}.csv`
}

function resolveHeaders(rows: readonly ShopifyExportRow[]): string[] {
  if (rows.length === 0) {
    return [...DEFAULT_SHOPIFY_HEADERS]
  }

  const seen = new Set<string>()
  const headers: string[] = []

  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (!seen.has(key)) {
        seen.add(key)
        headers.push(key)
      }
    }
  }

  return headers
}

function isEmptyCsvValue(value: unknown): boolean {
  if (value === null || value === undefined) {
    return true
  }
  return typeof value === 'string' && value.trim() === ''
}

export function buildShopifyCsvContent(rows: readonly ShopifyExportRow[]): string {
  const headers = resolveHeaders(rows)
  const lines: string[] = [headers.map((header) => escapeCsvCell(header)).join(',')]

  for (const row of rows) {
    const hasEmptyOption2Value = isEmptyCsvValue(row['Option2 Value'])
    const line = headers
      .map((header) => {
        if (
          hasEmptyOption2Value &&
          (header === 'Option2 Name' || header === 'Option2 Value')
        ) {
          return ''
        }
        return escapeCsvCell(row[header])
      })
      .join(',')
    lines.push(line)
  }

  return lines.join('\r\n')
}

export function exportShopifyCsv(
  rows: ShopifyExportRow[],
  filename?: string
): void {
  const csvContent = buildShopifyCsvContent(rows)
  const finalFilename =
    filename && filename.trim().length > 0
      ? filename.trim().endsWith('.csv')
        ? filename.trim()
        : `${filename.trim()}.csv`
      : buildDefaultFilename()

  const blob = new Blob([csvContent], {
    type: 'text/csv;charset=utf-8;',
  })
  const objectUrl = URL.createObjectURL(blob)

  const link = document.createElement('a')
  link.href = objectUrl
  link.download = finalFilename
  link.style.display = 'none'

  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)

  window.setTimeout(() => {
    URL.revokeObjectURL(objectUrl)
  }, 1000)
}
