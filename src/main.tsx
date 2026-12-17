import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { ErrorBoundary } from './components/ErrorBoundary'
import { CartProvider } from './context/CartContext'
import { TiendaProvider } from './context/TiendaContext'
import { AuthProvider } from './context/AuthContext'
import { FavoritosProvider } from './context/FavoritosContext'
import { instalarFallbackGlobalImagenes } from './lib/fallbackImagenes'

instalarFallbackGlobalImagenes()

if (
  typeof window !== 'undefined' &&
  !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
) {
  document.documentElement.classList.add('reveal-enabled')
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <AuthProvider>
        <FavoritosProvider>
          <TiendaProvider>
            <CartProvider>
              <App />
            </CartProvider>
          </TiendaProvider>
        </FavoritosProvider>
      </AuthProvider>
    </ErrorBoundary>
  </StrictMode>,
)
