import { useCallback, useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { Analytics as VercelAnalytics } from '@vercel/analytics/react'
import { alCambiarConsentimiento, permitirAnaliticas } from '../lib/consentimiento'

const GA_ID = import.meta.env.VITE_GA_ID as string | undefined

declare global {
  interface Window {
    dataLayer?: unknown[]
    gtag?: (...args: unknown[]) => void
  }
}

function cargarGtag() {
  if (!GA_ID) return
  if (document.getElementById('ga4-script')) return

  window.dataLayer = window.dataLayer ?? []
  window.gtag ??= function gtag(...args: unknown[]) {
    window.dataLayer?.push(args)
  }
  window.gtag('js', new Date())
  window.gtag('config', GA_ID, { send_page_view: false })

  const script = document.createElement('script')
  script.id = 'ga4-script'
  script.async = true
  script.src = `https://www.googletagmanager.com/gtag/js?id=${GA_ID}`
  document.head.appendChild(script)
}

export function Analytics() {
  const location = useLocation()
  const consentida = permitirAnaliticas()

  useEffect(() => {
    if (!GA_ID || !permitirAnaliticas()) return
    cargarGtag()
  }, [])

  useEffect(() => {
    return alCambiarConsentimiento((valor) => {
      if (!GA_ID) return
      if (valor === 'todo') {
        cargarGtag()
        window.gtag?.('consent', 'update', {
          analytics_storage: 'granted',
          ad_storage: 'denied',
        })
      } else if (valor === 'esencial') {
        window.gtag?.('consent', 'update', {
          analytics_storage: 'denied',
          ad_storage: 'denied',
        })
      }
    })
  }, [])

  const enviarPageView = useCallback(() => {
    const pagePath = location.pathname
    window.gtag?.('event', 'page_view', {
      page_path: pagePath,
      page_location: `${window.location.origin}${pagePath}`,
      page_title: document.title,
    })
  }, [location.pathname])

  useEffect(() => {
    if (!consentida) return
    enviarPageView()
  }, [consentida, enviarPageView])

  return <VercelAnalytics beforeSend={(event) => (permitirAnaliticas() ? event : null)} />
}
