import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { api } from './api'
export function useDrawer() {
  const [mobile, setMobile] = useState(false)
  useEffect(() => {
    if (!mobile) return
    const drawer = document.getElementById('workspace-navigation')
    const main = document.getElementById('workspace-content')
    const menu = document.querySelector<HTMLElement>('.menu')
    if (!drawer || !main) return
    const focusable = () => Array.from(drawer.querySelectorAll<HTMLElement>('a[href],button:not([disabled])'))
    const active = drawer.querySelector<HTMLElement>('[aria-current=page]')
    main.inert = true
    ;(active ?? focusable()[0])?.focus()
    function dismiss(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault()
        setMobile(false)
      }
      if (event.key === 'Tab') {
        const items = focusable(),
          first = items[0],
          last = items.at(-1)
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault()
          last?.focus()
        }
        if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault()
          first?.focus()
        }
      }
    }
    const desktop = matchMedia('(min-width: 801px)')
    const closeOnDesktop = () => {
      if (desktop.matches) setMobile(false)
    }
    desktop.addEventListener('change', closeOnDesktop)
    window.addEventListener('keydown', dismiss)
    return () => {
      main.inert = false
      window.removeEventListener('keydown', dismiss)
      desktop.removeEventListener('change', closeOnDesktop)
      if (!desktop.matches) menu?.focus()
    }
  }, [mobile])
  return { mobile, setMobile }
}
export function useActivity(signedIn: boolean) {
  const qc = useQueryClient()
  useEffect(() => {
    if (!signedIn) return
    let last = 0
    function active() {
      if (Date.now() - last < 60000) return
      last = Date.now()
      void api('session/touch', 'POST').catch(() => qc.invalidateQueries({ queryKey: ['session'] }))
    }
    window.addEventListener('pointerdown', active)
    window.addEventListener('keydown', active)
    return () => {
      window.removeEventListener('pointerdown', active)
      window.removeEventListener('keydown', active)
    }
  }, [signedIn, qc])
}
