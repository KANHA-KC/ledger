'use client'

import { useMemo } from 'react'
import {
  useRouter as useNextRouter,
  useSearchParams as useNextSearchParams,
  useParams as useNextParams,
  usePathname as useNextPathname,
} from 'next/navigation'

export function useNavigate() {
  const router = useNextRouter()
  return (to: string | number) => {
    if (typeof to === 'number') {
      if (to === -1) router.back()
    } else {
      router.push(to)
    }
  }
}

export function useSearchParams(): [URLSearchParams, (params: URLSearchParams) => void] {
  const sp = useNextSearchParams()
  const router = useNextRouter()
  const pathname = useNextPathname()

  const setSearchParams = (next: URLSearchParams) => {
    const qs = next.toString()
    router.push(`${pathname}${qs ? `?${qs}` : ''}`)
  }

  // Next.js searchParams can be read-only, so copy them. Only make a new copy when the URL
  // actually changes: effects that depend on it would otherwise run on every render and
  // undo the user's clicks (e.g. the Money Out tab snapping back to Money In).
  const qs = sp ? sp.toString() : ''
  const params = useMemo(() => new URLSearchParams(qs), [qs])
  return [params, setSearchParams]
}

export function useParams<T extends Record<string, string | string[]>>() {
  return useNextParams() as T
}

export function useLocation() {
  const pathname = useNextPathname()
  const searchParams = useNextSearchParams()
  return {
    pathname,
    search: searchParams?.toString() ? `?${searchParams.toString()}` : '',
  }
}
