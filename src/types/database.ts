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
  is_archived: boolean
  archived_at?: string | null
  sku: string | null
  option1_value: string | null
  option2_value: string | null
  price_cop: number
  stock_qty: number
  image_url: string | null
  created_at?: string
  updated_at?: string
}

export interface RemoveOrArchiveVariantResult {
  action: 'deleted' | 'archived' | 'already_archived'
  variant_id: string
  product_deleted?: boolean
  stock_cleared?: number
  barcode_released?: string
  image_url_to_delete: string | null
}

export interface VariantCost {
  variant_id: string
  cost_cop: number
  updated_at?: string
}

export interface VariantWithProduct extends Variant {
  product: Product
}

export type MovementType =
  | 'entrada'
  | 'venta'
  | 'reserva'
  | 'ajuste'
  | 'devolucion'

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

export interface InventoryMovementWithDetails {
  id: string
  variant_id: string
  user_id: string | null
  movement_type: MovementType
  quantity_delta: number
  stock_after: number | null
  list_price_cop: number | null
  sale_price_cop: number | null
  discount_cop: number
  total_cop: number | null
  amount_paid_cop: number
  balance_due_cop: number
  payment_method: PaymentMethod | null
  payment_status: PaymentStatus | null
  note: string | null
  created_at: string
  variant: VariantWithProduct | null
  profile: Pick<UserProfile, 'full_name'> | null
}

export interface ShopifyExportRow {
  Handle: string
  Title: string
  Vendor: string | null
  Published?: string | boolean | null
  'Option1 Name': string | null
  'Option1 Value': string | null
  'Option2 Name': string | null
  'Option2 Value': string | null
  'Variant SKU': string | null
  'Variant Inventory Tracker'?: string | null
  'Variant Inventory Qty': number
  'Variant Inventory Policy'?: string | null
  'Variant Fulfillment Service'?: string | null
  'Variant Price': number
  'Variant Barcode': string | null
  'Image Src': string | null
  Status?: string | null
  [key: string]: string | number | boolean | null | undefined
}

