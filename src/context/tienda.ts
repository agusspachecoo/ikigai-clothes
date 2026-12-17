import { createContext, useContext } from 'react'
import { SHOWROOM } from '../lib/contacto'

export interface ConfigTienda {
  /** Monto mínimo para obtener envío gratis (0 = deshabilitado) */
  umbral_envio_gratis: number
  envio_gratis_activo: boolean
  /** Descuento al pagar por transferencia, de 0 a 1 (0.2 = 20%) */
  descuento_transferencia: number
  cuotas_sin_interes: number
  whatsapp: string
  email_contacto: string
  instagram: string
  nombre_tienda: string
  /** Datos de contacto y dirección que se muestran en el pie de página */
  direccion: string
  horario_atencion: string
  /** Identidad comercial y bloque de Data Fiscal del pie de página */
  razon_social: string
  cuit: string
  data_fiscal_url: string
  /** URL de la imagen del bloque de showroom (subida desde el panel) */
  imagen_showroom: string
  /** Texto descriptivo de la página Quiénes Somos */
  descripcion_quienes_somos: string
  /** URL de la imagen de la página Quiénes Somos (subida desde el panel) */
  imagen_quienes_somos: string
}

export const CONFIG_POR_DEFECTO: ConfigTienda = {
  umbral_envio_gratis: 150000,
  envio_gratis_activo: true,
  descuento_transferencia: 0.2,
  cuotas_sin_interes: 6,
  whatsapp: '5493755732335',
  email_contacto: 'ikigaiclothes.contacto@gmail.com',
  instagram: 'https://www.instagram.com/ikigai_clothess/',
  nombre_tienda: 'IKIGAI CLOTHES',
  direccion: SHOWROOM.direccion,
  horario_atencion: SHOWROOM.horario,
  razon_social: 'IKIGAI CLOTHES',
  cuit: '',
  data_fiscal_url: '',
  imagen_showroom: '',
  descripcion_quienes_somos: '',
  imagen_quienes_somos: '',
}

export const TiendaContexto = createContext<ConfigTienda>(CONFIG_POR_DEFECTO)

export function useTienda() {
  return useContext(TiendaContexto)
}
