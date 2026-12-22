import { useEffect, useState } from 'react'
import { isApkAvailable } from '../lib/androidApp'

export function useApkAvailable() {
  const [available, setAvailable] = useState(false)

  useEffect(() => {
    let active = true

    const check = () =>
      isApkAvailable().then((result) => {
        if (active) {
          setAvailable(result)
        }
      })

    check()
    window.addEventListener('online', check)

    return () => {
      active = false
      window.removeEventListener('online', check)
    }
  }, [])

  return available
}
