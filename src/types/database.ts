export type UserRole = 'admin' | 'staff'

export interface UserProfile {
  id: string
  full_name: string
  role: UserRole
}

export type ProductStatus = 'draft' | 'active'

export interface Product {
  id: string
  handle: string
  title: string
  vendor: string | null
  status?: ProductStatus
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

export type SalesChannel = 'tienda_fisica' | 'web'

export type PaymentMethod =
  | 'efectivo'
  | 'nequi'
  | 'daviplata'
  | 'transferencia'
  | 'tarjeta'
  | 'mixto'
  | 'wompi'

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
  sales_channel?: SalesChannel
  web_order_id?: string | null
  note: string | null
  created_at: string
  variant: VariantWithProduct | null
  profile: { full_name: string } | null
  profiles?: { full_name: string } | null
}

export interface ActiveVariantHold {
  variant_id: string
  held_qty: number
  latest_expires_at: string | null
}

export type WebOrderPaymentStatus =
  | 'pending'
  | 'paid'
  | 'paid_out_of_stock'
  | 'declined'
  | 'voided'
  | 'error'
  | 'expired'
  | 'refunded'

export type WebOrderFulfillmentStatus =
  | 'pending'
  | 'packed'
  | 'shipped'
  | 'delivered'
  | 'cancelled'

export type WebOrderDeliveryType = 'envio_al_cobro' | 'recoger_en_tienda'

export interface DispatchOrderItem {
  variant_id: string | null
  product_title: string
  product_vendor: string | null
  option1_value: string | null
  option2_value: string | null
  barcode: string | null
  sku: string | null
  quantity: number
  unit_price_cop: number | null
  image_url?: string | null
}

export interface DispatchOrder {
  id: string
  reference: string
  payment_status: WebOrderPaymentStatus | string
  fulfillment_status: WebOrderFulfillmentStatus
  delivery_type: WebOrderDeliveryType
  customer_name: string
  customer_phone: string
  customer_email: string | null
  customer_document: string | null
  shipping_department: string | null
  shipping_city: string | null
  shipping_address: string | null
  shipping_notes: string | null
  shipping_carrier: string | null
  tracking_number: string | null
  subtotal_cop: number | null
  commission_cop: number | null
  total_cop: number | null
  paid_at: string | null
  created_at: string
  items: DispatchOrderItem[]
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

