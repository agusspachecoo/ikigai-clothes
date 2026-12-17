import { useCallback, useMemo, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { useCart } from '../context/cart'
import { useAuth } from '../context/auth'
import { useTienda } from '../context/tienda'
import { useCategorias } from '../hooks/useCategorias'
import { Buscador } from './Buscador'
import { CarritoDrawer } from './CarritoDrawer'
import { SocialLinks } from './SocialLinks'
import { useCierreModal } from '../hooks/useCierreModal'
import logoWhite from '../assets/logo-white.png'
import { formatearPrecio } from '../lib/precios'

const GRUPOS_CATEGORIAS = [
  {
    titulo: 'Prendas',
    patron:
      /remer|buzo|pantal|bermuda|musculos|short|camisa|campera|sweater|top|conjunto|vestido|pollera|chomba|polo/i,
  },
  {
    titulo: 'Accesorios',
    patron: /accesor|gorra|gorro|media|bolso|mochila|cintur|bufanda|lente/i,
  },
]

function agruparCategorias(categorias: { id: string; nombre: string; slug: string }[]) {
  const usadas = new Set<string>()
  const grupos = GRUPOS_CATEGORIAS.map((grupo) => {
    const items = categorias.filter((cat) => {
      if (usadas.has(cat.id)) return false
      return grupo.patron.test(cat.nombre)
    })
    for (const item of items) usadas.add(item.id)
    return { titulo: grupo.titulo, items }
  }).filter((grupo) => grupo.items.length > 0)

  const resto = categorias.filter((cat) => !usadas.has(cat.id))
  if (resto.length > 0) grupos.push({ titulo: 'Más categorías', items: resto })

  return grupos
}

const MAX_CATEGORIAS_POR_BLOQUE = 4

/** Divide grupos largos en bloques sin repetir el mismo título en columnas contiguas. */
function dividirGruposEnBloques(
  grupos: ReturnType<typeof agruparCategorias>,
): { titulo: string; items: (typeof grupos)[number]['items'] }[] {
  return grupos.flatMap((grupo) => {
    if (grupo.items.length <= MAX_CATEGORIAS_POR_BLOQUE) {
      return [{ titulo: grupo.titulo, items: grupo.items }]
    }

    const cantidadBloques = Math.ceil(grupo.items.length / MAX_CATEGORIAS_POR_BLOQUE)
    const tamanioBloque = Math.ceil(grupo.items.length / cantidadBloques)
    return Array.from({ length: cantidadBloques }, (_, indice) => ({
      titulo: indice === 0 ? grupo.titulo : 'Más opciones',
      items: grupo.items.slice(indice * tamanioBloque, (indice + 1) * tamanioBloque),
    }))
  })
}

const NAV_ITEMS = [
  { to: '/', label: 'Inicio' },
  { to: '/catalogo', label: 'Productos' },
  { to: '/ofertas', label: 'Ofertas' },
  { to: '/outfits', label: 'Comprá el Outfit' },
  { to: '/quienes-somos', label: 'Quienes Somos' },
  { to: '/contacto', label: 'Contacto' },
]

type IconoAdbar = 'porcentaje' | 'camion' | 'tarjeta'

function IconoBarra({ tipo }: { tipo: IconoAdbar }) {
  if (tipo === 'tarjeta') {
    return (
      <svg
        aria-hidden="true"
        className="h-3.5 w-3.5 shrink-0"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth="1.8"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M2.25 8.25h19.5M2.25 9h19.5m-16.5 5.25h6m-6 2.25h3m-3.75 3h15a2.25 2.25 0 002.25-2.25V6.75A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25v10.5A2.25 2.25 0 004.5 19.5z"
        />
      </svg>
    )
  }

  if (tipo === 'camion') {
    return (
      <svg
        aria-hidden="true"
        className="h-3.5 w-3.5 shrink-0"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth="1.8"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M8.25 18.75a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h6m-9 0H3.375a1.125 1.125 0 01-1.125-1.125V14.25m17.25 4.5a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h1.125c.621 0 1.129-.504 1.09-1.124a17.902 17.902 0 00-3.213-9.193 2.056 2.056 0 00-1.58-.86H14.25M16.5 18.75h-2.25m0-11.177v-.958c0-.568-.422-1.048-.987-1.106a48.554 48.554 0 00-10.026 0 1.106 1.106 0 00-.987 1.106v7.635m12-6.677v6.677m0 4.5v-4.5m0 0h-12"
        />
      </svg>
    )
  }

  return (
    <svg
      aria-hidden="true"
      className="h-3.5 w-3.5 shrink-0"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth="2"
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="M19 5L5 19" />
      <circle cx="7.5" cy="7.5" r="2" />
      <circle cx="16.5" cy="16.5" r="2" />
    </svg>
  )
}

export function Header() {
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const { count, carritoAbierto, setCarritoAbierto } = useCart()
  const { user, cargando: cargandoAuth, abrirAuthModal, cerrarSesion } = useAuth()
  const { descuento_transferencia, umbral_envio_gratis, cuotas_sin_interes } = useTienda()
  const { categorias } = useCategorias()

  const [menuOpen, setMenuOpen] = useState(false)
  const [megaMenuAbierto, setMegaMenuAbierto] = useState(false)
  const [vistaCategorias, setVistaCategorias] = useState(false)
  const [busquedaOpen, setBusquedaOpen] = useState(false)
  const [perfilMenuAbierto, setPerfilMenuAbierto] = useState(false)

  const toggleMenu = useCallback(() => setMenuOpen((v) => !v), [])
  const closeMenu = useCallback(() => {
    setMenuOpen(false)
    setVistaCategorias(false)
  }, [])
  const closeBusqueda = useCallback(() => setBusquedaOpen(false), [])

  useCierreModal(menuOpen, closeMenu)
  useCierreModal(busquedaOpen, closeBusqueda)

  function handleLogoClick(e: React.MouseEvent) {
    if (location.pathname === '/') {
      e.preventDefault()
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }
  }

  const openCart = useCallback(() => {
    setMenuOpen(false)
    setCarritoAbierto(true)
  }, [setCarritoAbierto])

  const bloquesCategorias = useMemo(
    () => dividirGruposEnBloques(agruparCategorias(categorias)),
    [categorias],
  )

  const porcentajeDescuento = descuento_transferencia ? Math.round(descuento_transferencia * 100) : 20

  const mensajes: { texto: string; icono: IconoAdbar }[] = [
    {
      texto: `${cuotas_sin_interes} cuotas sin interés`,
      icono: 'tarjeta',
    },
    {
      texto: `${porcentajeDescuento}% OFF pagando por transferencia`,
      icono: 'porcentaje',
    },
    {
      texto:
        umbral_envio_gratis > 0
          ? `Envío gratis desde $${formatearPrecio(umbral_envio_gratis)}`
          : 'Envíos a todo el país · Retiro en showroom',
      icono: 'camion',
    },
  ]

  function esActivo(path: string) {
    if (path === '/') return location.pathname === '/'
    if (path === '/ofertas') {
      return (
        location.pathname.startsWith('/ofertas') ||
        (location.pathname.startsWith('/catalogo') && searchParams.get('descuentos') === '1')
      )
    }
    if (path === '/catalogo') {
      return location.pathname.startsWith('/catalogo') && searchParams.get('descuentos') !== '1'
    }
    return location.pathname.startsWith(path)
  }

  return (
    <>
      <style>{`
        @keyframes ikigaiMarquee {
          0% { transform: translateX(0%); }
          100% { transform: translateX(-33.333%); }
        }
        .animate-ikigai-marquee {
          display: flex;
          width: max-content;
          animation: ikigaiMarquee 25s linear infinite;
        }
        .animate-ikigai-marquee:hover {
          animation-play-state: paused;
        }
      `}</style>

      {/* ────────── ADBAR (Marquee fluido con animación garantizada) ────────── */}
      <div className="relative w-full bg-adbar text-adbar-content h-7 flex items-center overflow-hidden">
        <div className="animate-ikigai-marquee">
          {[0, 1, 2].map((copia) => (
            <ul
              key={copia}
              aria-hidden={copia !== 0}
              className="flex shrink-0 items-center list-none m-0 p-0"
            >
              {mensajes.map((mensaje, idx) => (
                <li
                  key={`${copia}-${idx}`}
                  className="flex items-center gap-2.5 px-6 text-[11px] font-bold uppercase tracking-[0.15em] whitespace-nowrap md:text-xs"
                >
                  <IconoBarra tipo={mensaje.icono} />
                  <span>{mensaje.texto}</span>
                  <span aria-hidden="true" className="ml-3.5 opacity-40">
                    ✦
                  </span>
                </li>
              ))}
            </ul>
          ))}
        </div>
      </div>

      {/* ────────── HEADER ────────── */}
      <header className="sticky top-0 z-40 w-full bg-neutral text-neutral-content">
        <div className="relative flex items-center justify-between h-20 md:h-24 px-4 gap-3">
          {/* Izquierda: Buscador en desktop */}
          <div className="flex items-center gap-2 z-10 w-1/4">
            <div className="hidden lg:block w-full max-w-xs">
              <Buscador
                className="w-full h-9 px-3 bg-white/5 border border-white/15 text-sm text-white placeholder:text-white/40 focus:bg-white/10"
                placeholder="Buscar productos"
              />
            </div>
          </div>

          {/* Centro: Logo */}
          <div className="flex justify-center items-center z-10">
            <Link
              to="/"
              aria-label="Ikigai Clothes - Inicio"
              className="inline-flex items-center justify-center py-1 px-2"
              onClick={handleLogoClick}
            >
              <img
                src={logoWhite}
                alt="Ikigai Clothes"
                decoding="async"
                width={500}
                height={500}
                onError={(e) => {
                  ;(e.currentTarget as HTMLElement).style.display = 'none'
                }}
                className="h-16 md:h-20 w-auto max-w-[230px] md:max-w-[270px] object-contain cursor-pointer"
              />
            </Link>
          </div>

          {/* Derecha: Cuenta y Carrito */}
          <div className="flex items-center justify-end gap-1 z-10 w-1/4">
            <div className="relative hidden lg:block">
              <button
                type="button"
                onClick={() => setPerfilMenuAbierto((v) => !v)}
                aria-label="Mi cuenta"
                className="btn btn-ghost btn-circle btn-sm text-white hover:bg-white/10"
              >
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" />
                </svg>
              </button>

              {perfilMenuAbierto && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setPerfilMenuAbierto(false)} />
                  <div className="absolute right-0 top-full mt-2 z-50 w-56 bg-base-100 text-base-content border border-line p-1.5 shadow-xl rounded-2xl">
                    {cargandoAuth ? (
                      <div className="px-3 py-2">
                        <span className="loading loading-spinner loading-xs align-middle" />
                      </div>
                    ) : user ? (
                      <>
                        <div className="px-3 py-2">
                          <p className="text-xs truncate">{user.email}</p>
                        </div>
                        <div className="h-px bg-line my-1" />
                        <Link
                          to="/perfil"
                          onClick={() => setPerfilMenuAbierto(false)}
                          className="block px-3 py-2 text-sm hover:bg-base-200"
                        >
                          Mis compras
                        </Link>
                        <Link
                          to="/perfil"
                          state={{ tab: 'favoritos' }}
                          onClick={() => setPerfilMenuAbierto(false)}
                          className="block px-3 py-2 text-sm hover:bg-base-200"
                        >
                          Mis favoritos
                        </Link>
                        <Link
                          to="/perfil"
                          state={{ tab: 'cuenta' }}
                          onClick={() => setPerfilMenuAbierto(false)}
                          className="block px-3 py-2 text-sm hover:bg-base-200"
                        >
                          Mi cuenta
                        </Link>
                        <button
                          type="button"
                          onClick={() => {
                            setPerfilMenuAbierto(false)
                            void cerrarSesion()
                          }}
                          className="w-full text-left px-3 py-2 text-sm text-error hover:bg-base-200"
                        >
                          Cerrar sesión
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setPerfilMenuAbierto(false)
                            abrirAuthModal()
                          }}
                          className="w-full text-left px-3 py-2 text-sm font-medium hover:bg-base-200"
                        >
                          Iniciar sesión
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPerfilMenuAbierto(false)
                            abrirAuthModal('registro')
                          }}
                          className="w-full text-left px-3 py-2 text-sm hover:bg-base-200"
                        >
                          Crear cuenta
                        </button>
                      </>
                    )}
                  </div>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={openCart}
              aria-label="Abrir carrito"
              className="btn btn-ghost btn-circle btn-sm relative text-white hover:bg-white/10 hidden lg:flex"
            >
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 10.5V6a3.75 3.75 0 10-7.5 0v4.5m11.356-1.993l1.263 12c.07.665-.45 1.243-1.119 1.243H4.25a1.125 1.125 0 01-1.12-1.243l1.264-12A1.125 1.125 0 015.513 7.5h12.974c.576 0 1.059.435 1.119 1.007z" />
              </svg>
              {count > 0 && (
                <span className="absolute -top-0.5 -right-0.5 rounded-full min-w-4 h-4 px-1 flex items-center justify-center text-[10px] font-semibold bg-white text-neutral">
                  {count > 99 ? '99+' : count}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Navegación desktop */}
        <nav
          className="hidden lg:flex items-center justify-center border-t border-white/10"
          onMouseLeave={() => setMegaMenuAbierto(false)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setMegaMenuAbierto(false)
          }}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
              setMegaMenuAbierto(false)
            }
          }}
        >
          {NAV_ITEMS.map((item) => {
            if (item.to === '/catalogo') {
              return (
                <div
                  key={item.to}
                  className="border-l border-white/10"
                  onMouseEnter={() => setMegaMenuAbierto(true)}
                >
                  <Link
                    to={item.to}
                    onFocus={() => setMegaMenuAbierto(true)}
                    onClick={() => setMegaMenuAbierto(false)}
                    aria-expanded={megaMenuAbierto}
                    aria-haspopup="true"
                    className={`flex items-center gap-1.5 px-4 py-3 text-[11px] uppercase tracking-[0.15em] ${
                      esActivo(item.to) ? 'text-white' : 'text-white/60 hover:text-white'
                    }`}
                  >
                    {item.label}
                    <svg
                      aria-hidden="true"
                      className={`h-3 w-3 transition-transform duration-200 ${
                        megaMenuAbierto ? 'rotate-180' : ''
                      }`}
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
                    </svg>
                  </Link>
                </div>
              )
            }

            return (
              <Link
                key={item.to}
                to={item.to}
                className={`px-4 py-3 text-[11px] uppercase tracking-[0.15em] border-l border-white/10 ${
                  esActivo(item.to) ? 'text-white' : 'text-white/60 hover:text-white'
                }`}
              >
                {item.label}
              </Link>
            )
          })}

          {/* Mega-menú de Productos: panel a todo el ancho del header. */}
          <div
            aria-hidden={!megaMenuAbierto}
            className={`absolute inset-x-0 top-full z-50 origin-top border-t border-white/10 bg-neutral text-neutral-content shadow-2xl transition-all duration-200 ease-out ${
              megaMenuAbierto
                ? 'visible translate-y-0 opacity-100'
                : 'invisible -translate-y-2 pointer-events-none opacity-0'
            }`}
          >
            <div className="mx-auto grid max-w-[1600px] gap-8 px-4 py-8 sm:px-6 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,2fr)] lg:px-8">
              <div className="flex flex-col justify-between gap-6">
                <div>
                  <p className="text-[11px] uppercase tracking-[0.22em] text-white/45">
                    Productos
                  </p>
                  <p className="mt-2 max-w-sm font-display text-2xl leading-tight text-white">
                    Encontrá tu próximo look.
                  </p>
                  <p className="mt-2 max-w-sm text-sm text-white/55">
                    Recorré todas las categorías o mirá las colecciones destacadas.
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <Link
                    to="/catalogo"
                    onClick={() => setMegaMenuAbierto(false)}
                    className="inline-flex items-center justify-center bg-white px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.15em] text-neutral transition hover:bg-white/85"
                  >
                    Ver todo el catálogo
                  </Link>
                  <Link
                    to="/ofertas"
                    onClick={() => setMegaMenuAbierto(false)}
                    className="inline-flex items-center justify-center border border-white/20 px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.15em] text-white/80 transition hover:border-white/50 hover:text-white"
                  >
                    Ofertas
                  </Link>
                  <Link
                    to="/outfits"
                    onClick={() => setMegaMenuAbierto(false)}
                    className="inline-flex items-center justify-center border border-white/20 px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.15em] text-white/80 transition hover:border-white/50 hover:text-white"
                  >
                    Outfits
                  </Link>
                </div>
              </div>

              <div className="columns-2 gap-x-8 [column-fill:_balance] sm:columns-3">
                {bloquesCategorias.map((bloque, indice) => (
                  <div
                    key={`${bloque.titulo}-${indice}`}
                    className="mb-7 break-inside-avoid last:mb-0"
                  >
                    <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-white/40">
                      {bloque.titulo}
                    </p>
                    <ul className="mt-3 space-y-1.5">
                      {bloque.items.map((cat) => (
                        <li key={cat.id}>
                          <Link
                            to={`/catalogo?categoria=${encodeURIComponent(cat.slug)}`}
                            onClick={() => setMegaMenuAbierto(false)}
                            className="group/item flex items-center justify-between gap-3 py-1 text-sm text-white/70 transition hover:text-white"
                          >
                            <span>{cat.nombre}</span>
                            <svg
                              aria-hidden="true"
                              className="h-3.5 w-3.5 -translate-x-1 opacity-0 transition group-hover/item:translate-x-0 group-hover/item:opacity-60"
                              fill="none"
                              viewBox="0 0 24 24"
                              stroke="currentColor"
                              strokeWidth="2"
                            >
                              <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 4.5L21 12m0 0l-7.5 7.5M21 12H3" />
                            </svg>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </nav>
      </header>

      {/* ────────── MENÚ MOBILE ────────── */}
      {menuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/50" onClick={closeMenu} />
          <aside className="absolute inset-y-0 left-0 w-80 max-w-[85vw] bg-base-100 border-r border-line flex flex-col overflow-y-auto">
            <div className="h-14 flex items-center gap-2 px-4 border-b border-line shrink-0">
              {vistaCategorias ? (
                <>
                  <button
                    type="button"
                    onClick={() => setVistaCategorias(false)}
                    aria-label="Volver al menú principal"
                    className="inline-flex items-center gap-1.5 -ml-2 px-2 py-1.5 text-sm uppercase tracking-[0.12em] hover:opacity-70"
                  >
                    <svg
                      className="h-4 w-4"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
                    </svg>
                    Volver
                  </button>
                  <span className="text-xs uppercase tracking-widest opacity-50">
                    Categorías
                  </span>
                </>
              ) : (
                <span className="text-sm uppercase tracking-widest">Menú</span>
              )}
            </div>

            {vistaCategorias ? (
              <nav className="px-4 pb-4" aria-label="Categorías">
                <ul className="divide-y divide-line">
                  <li>
                    <Link
                      to="/catalogo"
                      onClick={closeMenu}
                      className="block py-3 text-sm uppercase tracking-[0.12em]"
                    >
                      Ver todos
                    </Link>
                  </li>
                  {categorias.map((cat) => (
                    <li key={cat.id}>
                      <Link
                        to={`/catalogo?categoria=${encodeURIComponent(cat.slug)}`}
                        onClick={closeMenu}
                        className="flex items-center justify-between gap-3 py-3 text-sm uppercase tracking-[0.12em] hover:opacity-70"
                      >
                        <span>{cat.nombre}</span>
                        <svg
                          aria-hidden="true"
                          className="h-3.5 w-3.5 opacity-40"
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="currentColor"
                          strokeWidth="2"
                        >
                          <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
                        </svg>
                      </Link>
                    </li>
                  ))}
                </ul>
              </nav>
            ) : (
              <>
                <div className="p-4">
                  <Buscador className="w-full h-9 px-3 bg-base-200" onNavegar={closeMenu} />
                </div>

                <nav className="px-4 pb-4">
                  <ul className="divide-y divide-line">
                    {NAV_ITEMS.map((item) => {
                      if (item.to === '/catalogo') {
                        return (
                          <li key={item.to}>
                            <div className="flex items-center justify-between">
                              <Link
                                to={item.to}
                                onClick={closeMenu}
                                className={`block flex-1 py-3 text-sm uppercase tracking-[0.12em] ${
                                  esActivo(item.to) ? 'text-primary' : ''
                                }`}
                              >
                                {item.label}
                              </Link>
                              <button
                                type="button"
                                onClick={() => setVistaCategorias(true)}
                                aria-label="Ver categorías"
                                className="p-2 text-sm opacity-60 hover:opacity-100"
                              >
                                <svg
                                  className="h-4 w-4"
                                  fill="none"
                                  viewBox="0 0 24 24"
                                  stroke="currentColor"
                                  strokeWidth="2"
                                >
                                  <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
                                </svg>
                              </button>
                            </div>
                          </li>
                        )
                      }

                      return (
                        <li key={item.to}>
                          <Link
                            to={item.to}
                            onClick={closeMenu}
                            className={`block py-3 text-sm uppercase tracking-[0.12em] ${
                              esActivo(item.to) ? 'text-primary' : ''
                            }`}
                          >
                            {item.label}
                          </Link>
                        </li>
                      )
                    })}
                  </ul>
                </nav>

                <div className="px-4 pb-4 mt-auto">
                  {user ? (
                    <Link to="/perfil" onClick={closeMenu} className="btn btn-outline btn-sm btn-block">
                      Mi cuenta
                    </Link>
                  ) : (
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          closeMenu()
                          abrirAuthModal('login')
                        }}
                        className="btn btn-outline btn-sm"
                      >
                        Iniciar sesión
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          closeMenu()
                          abrirAuthModal('registro')
                        }}
                        className="btn btn-outline btn-sm"
                      >
                        Crear cuenta
                      </button>
                    </div>
                  )}
                  <div className="mt-3">
                    <SocialLinks />
                  </div>
                </div>
              </>
            )}
          </aside>
        </div>
      )}

      {/* ────────── BUSCADOR MOBILE ────────── */}
      {busquedaOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/50" onClick={closeBusqueda} />
          <div className="absolute inset-x-0 top-0 bg-base-100 border-b border-line p-4">
            <div className="h-9 flex items-center px-3 mb-3 text-sm uppercase tracking-widest opacity-50 border-b border-line">
              Buscar
            </div>
            <Buscador
              className="w-full h-9 px-3 bg-base-200"
              onNavegar={closeBusqueda}
            />
          </div>
        </div>
      )}

      {/* ────────── BARRA INFERIOR MOBILE ────────── */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-base-100 border-t border-line grid grid-cols-4 h-14">
        <Link to="/" className="flex flex-col items-center justify-center gap-1 text-[10px] uppercase tracking-wider">
          <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5">
            <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 12l8.954-8.955a1.125 1.125 0 011.59 0L21.75 12M4.5 9.75V21h15V9.75" />
          </svg>
          Inicio
        </Link>

        <button
          type="button"
          onClick={toggleMenu}
          className="flex flex-col items-center justify-center gap-1 text-[10px] uppercase tracking-wider"
        >
          <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5">
            <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5" />
          </svg>
          Menú
        </button>

        <button
          type="button"
          onClick={() => setBusquedaOpen(true)}
          className="flex flex-col items-center justify-center gap-1 text-[10px] uppercase tracking-wider"
        >
          <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5">
            <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
          </svg>
          Buscar
        </button>

        <button
          type="button"
          onClick={openCart}
          className="flex flex-col items-center justify-center gap-1 text-[10px] uppercase tracking-wider relative col-start-4"
        >
          <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5">
            <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 10.5V6a3.75 3.75 0 10-7.5 0v4.5m11.356-1.993l1.263 12c.07.665-.45 1.243-1.119 1.243H4.25a1.125 1.125 0 01-1.12-1.243l1.264-12A1.125 1.125 0 015.513 7.5h12.974c.576 0 1.059.435 1.119 1.007z" />
          </svg>
          Bolsa
          {count > 0 && (
            <span className="absolute top-2 right-[22%] rounded-full min-w-4 h-4 px-1 flex items-center justify-center text-[10px] bg-neutral text-neutral-content">
              {count > 99 ? '99+' : count}
            </span>
          )}
        </button>
      </nav>

      {/* ────────── CARRITO ────────── */}
      {carritoAbierto && <CarritoDrawer />}
    </>
  )
}