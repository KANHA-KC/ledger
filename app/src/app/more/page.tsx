'use client'

import { More } from '../../screens/More'

export default function Page() {
  return <More onLock={() => window.dispatchEvent(new Event('hisaab_lock'))} onSettings={() => {}} />
}
