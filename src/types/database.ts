export type UserRole = 'admin' | 'staff'

export interface UserProfile {
  id: string
  full_name: string
  role: UserRole
}

export interface Product {
  id: string
  handle: string
  title: string
  vendor: string | null
  created_at?: string
  updated_at?: string
}

export interface Variant {
  id: string
  product_id: string
  barcode: string
  is_internal_barcode: boolean
  sku: string | null
  option1_value: string | null
  option2_value: string | null
  price_cop: number
  stock_qty: number
  image_url: string | null
  created_at?: string
  updated_at?: string
}

export interface VariantCost {
  variant_id: string
  cost_cop: number
  updated_at?: string
}

export interface VariantWithProduct extends Variant {
  product: Product
}
