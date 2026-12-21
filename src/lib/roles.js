export const ROLES = {
  ADMIN: 'admin',
  PHARMACIST: 'pharmacist',
  CASHIER: 'cashier',
}

export const ROLE_LABELS = {
  [ROLES.ADMIN]: 'مدير',
  [ROLES.PHARMACIST]: 'صيدلي',
  [ROLES.CASHIER]: 'كاشير',
}

export const PERMISSIONS = {
  POS: 'pos',
  INVENTORY: 'inventory',
  ACCOUNTS: 'accounts',
  REPORTS: 'reports',
  PRESCRIPTIONS: 'prescriptions',
  SETTINGS: 'settings',
  MANAGE_USERS: 'manage_users',
}

export const ROLE_PERMISSIONS = {
  [ROLES.ADMIN]: [
    PERMISSIONS.POS,
    PERMISSIONS.INVENTORY,
    PERMISSIONS.ACCOUNTS,
    PERMISSIONS.REPORTS,
    PERMISSIONS.PRESCRIPTIONS,
    PERMISSIONS.SETTINGS,
    PERMISSIONS.MANAGE_USERS,
  ],
  [ROLES.PHARMACIST]: [
    PERMISSIONS.POS,
    PERMISSIONS.INVENTORY,
    PERMISSIONS.ACCOUNTS,
    PERMISSIONS.REPORTS,
    PERMISSIONS.PRESCRIPTIONS,
  ],
  [ROLES.CASHIER]: [PERMISSIONS.POS],
}

export function hasPermission(roleName, permission) {
  if (!roleName) return false
  if (roleName === ROLES.ADMIN) return true
  const perms = ROLE_PERMISSIONS[roleName] || []
  return perms.includes(permission)
}
