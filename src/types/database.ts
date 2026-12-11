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

export type PaymentMethod =
  | 'efectivo'
  | 'nequi'
  | 'daviplata'
  | 'transferencia'
  | 'tarjeta'
  | 'mixto'

export type PaymentStatus = 'completo' | 'parcial' | 'pendiente'

export interface RegisterSaleResult {
  movement_id: string
  variant_id: string
  barcode: string
  quantity: number
  previous_stock: number
  new_stock: number
  list_price_cop: number
  sale_price_cop: number
  discount_cop: number
  total_cop: number
  amount_paid_cop: number
  balance_due_cop: number
  payment_method: PaymentMethod
  payment_status: PaymentStatus
  note: string | null
  created_at?: string
}

