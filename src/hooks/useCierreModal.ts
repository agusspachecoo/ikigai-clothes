import { useEffect, useRef } from 'react'

export function useCierreModal(abierto: boolean, onCerrar: () => void) {
  const onCerrarRef = useRef(onCerrar)
  const estadoEmpujadoRef = useRef(false)
  const cerrandoPorPopstateRef = useRef(false)

  useEffect(() => {
    onCerrarRef.current = onCerrar
  }, [onCerrar])

  useEffect(() => {
    if (!abierto) return

    function onKeydown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      event.preventDefault()
      onCerrarRef.current()
    }

    function onPopstate() {
      if (cerrandoPorPopstateRef.current) {
        cerrandoPorPopstateRef.current = false
        return
      }
      if (!estadoEmpujadoRef.current) return
      estadoEmpujadoRef.current = false
      onCerrarRef.current()
    }

    window.history.pushState({ __ikigaiModalAbierto: true }, '')
    estadoEmpujadoRef.current = true

    document.addEventListener('keydown', onKeydown)
    window.addEventListener('popstate', onPopstate)

    return () => {
      document.removeEventListener('keydown', onKeydown)
      window.removeEventListener('popstate', onPopstate)

      if (estadoEmpujadoRef.current) {
        const esEstadoModal = window.history.state?.__ikigaiModalAbierto === true
        estadoEmpujadoRef.current = false
        if (esEstadoModal) {
          cerrandoPorPopstateRef.current = true
          window.history.back()
        }
      }
    }
  }, [abierto])
}