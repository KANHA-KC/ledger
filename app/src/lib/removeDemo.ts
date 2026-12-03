'use client'

// The sample "demo" shop has been removed from the app. Devices that still have it get it cleaned up
// once on start. It only ever lived on the device (never uploaded), so nothing in the cloud changes.

import { db, getSetting, setSetting } from '../db/db'

const OLD_DEMO_ID = 'demo-sharma-kirana'

export async function removeLeftoverDemoShop(): Promise<void> {
  if (!(await db.businesses.get(OLD_DEMO_ID))) return
  const tables = [db.accounts, db.categories, db.parties, db.txns, db.lines, db.photos, db.outbox]
  await db.transaction('rw', [db.businesses, ...tables, db.settings], async () => {
    for (const t of tables) await t.where('businessId').equals(OLD_DEMO_ID).delete()
    await db.businesses.delete(OLD_DEMO_ID)
    if ((await getSetting<string>('activeBusiness', '')) === OLD_DEMO_ID) {
      const next = await db.businesses.toCollection().first()
      await setSetting('activeBusiness', next?.id ?? '')
    }
  })
}
