export type UserRole = 'admin' | 'staff'

export interface UserProfile {
  id: string
  full_name: string
  role: UserRole
}
