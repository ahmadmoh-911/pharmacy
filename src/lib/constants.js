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
