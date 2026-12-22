import { db } from './index'

/**
 * Runs at startup: wipes the demo data that early versions seeded (once), and makes
 * sure there is a current user.
 */
export async function bootstrap() {
  const marker = await db.settings.get('seed-v2')

  if (marker?.value) {
    await db.transaction(
      'rw',
      db.products,
      db.batches,
      db.sales,
      db.cart,
      db.syncQueue,
      db.accounts,
      db.vouchers,
      db.profiles,
      db.settings,
      async () => {
        await db.products.clear()
        await db.batches.clear()
        await db.sales.clear()
        await db.cart.clear()
        await db.syncQueue.clear()
        await db.accounts.clear()
        await db.vouchers.clear()
        await db.profiles.clear()
        await db.settings.bulkDelete(['seed-v2'])
      },
    )
    console.log('[bootstrap] Legacy demo data wiped. Starting from zero.')
  }

  const user = await db.settings.get('current-user')

  // Early versions started with a made-up name.
  if (user?.full_name === 'د. سارة الجهني') {
    await db.settings.update('current-user', { full_name: '' })
  }

  if (!user) {
    await db.settings.put({
      key: 'current-user',
      role: 'admin',
      full_name: '',
      uid: 'local-user',
    })
  }
}
