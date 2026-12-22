import { PERMISSIONS } from './roles'

export const NAV_ITEMS = [
  {
    path: '/',
    label: 'الرئيسية',
    icon: 'dashboard',
    permission: null,
  },
  {
    path: '/pos',
    label: 'البيع',
    icon: 'point_of_sale',
    permission: PERMISSIONS.POS,
  },
  {
    path: '/inventory',
    label: 'المخزون',
    icon: 'inventory_2',
    permission: PERMISSIONS.INVENTORY,
  },
  {
    path: '/accounts',
    label: 'الحسابات',
    icon: 'receipt_long',
    permission: PERMISSIONS.ACCOUNTS,
  },
  {
    path: '/suppliers',
    label: 'الموردين',
    icon: 'local_shipping',
    permission: PERMISSIONS.ACCOUNTS,
  },
  {
    path: '/settings',
    label: 'الإعدادات',
    icon: 'settings',
    permission: PERMISSIONS.SETTINGS,
  },
]

export const REPORTS_NAV = {
  path: '/analytics',
  label: 'التقارير',
  icon: 'monitoring',
  permission: PERMISSIONS.REPORTS,
}

export const SETTINGS_NAV = {
  path: '/settings',
  label: 'الإعدادات',
  icon: 'settings',
  permission: PERMISSIONS.SETTINGS,
}

export const BRAND = {
  name: 'صيدليتك',
  tagline: 'نظام إدارة الصيدلية',
}

export const PAYMENT_METHODS = [
  {
    key: 'cash',
    label: 'نقدي',
    icon: 'payments',
  },
  {
    key: 'mada',
    label: 'مدى / بطاقة',
    icon: 'credit_card',
  },
  {
    key: 'insurance',
    label: 'تأمين صحي',
    icon: 'health_and_safety',
  },
]

/**
 * Name of a sale's payment method, or null for older sales that didn't record one.
 */
export const paymentLabel = (key) => PAYMENT_METHODS.find((m) => m.key === key)?.label || null
