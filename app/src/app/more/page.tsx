'use client'

import { More } from '../../screens/More'

export default function Page() {
  return <More onLock={() => window.dispatchEvent(new Event('registerbook_lock'))} onSettings={(detail) => window.dispatchEvent(new CustomEvent('registerbook_settings', { detail }))} />
}
