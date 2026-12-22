const CLOUDINARY_CLOUD_NAME = String(
  import.meta.env.VITE_CLOUDINARY_CLOUD_NAME ?? '',
).trim()
const CLOUDINARY_UPLOAD_PRESET = String(
  import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET ?? '',
).trim()

const CARPETAS_CLOUDINARY: Record<string, string> = {
  productos: 'productos',
  outfits: 'outfits',
  reviews: 'reviews',
  comunidad: 'comunidad',
  showroom: 'showroom',
  'quienes-somos': 'quienes-somos',
  categorias: 'categorias',
  banners: 'banners',
}

export function esUrlCloudinary(valor: string | null | undefined): boolean {
  if (!valor) return false
  try {
    const url = new URL(valor)
    return url.hostname === 'res.cloudinary.com'
  } catch {
    return false
  }
}

async function enviarACloudinary(form: FormData): Promise<{
  url: string | null
  error: string | null
}> {
  try {
    const res = await fetch(
      `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/auto/upload`,
      {
        method: 'POST',
        body: form,
      },
    )

    const data = (await res.json().catch(() => null)) as {
      secure_url?: string
      error?: { message?: string }
    } | null

    if (!res.ok || !data?.secure_url) {
      return {
        url: null,
        error: data?.error?.message ?? `Cloudinary respondió con estado ${res.status}.`,
      }
    }

    return { url: data.secure_url, error: null }
  } catch (err) {
    return {
      url: null,
      error: err instanceof Error ? err.message : 'No se pudo conectar con Cloudinary.',
    }
  }
}

/**
 * Sube una imagen directo a Cloudinary con el preset unsigned del panel.
 *
 * No se envían transformaciones, `quality` ni `eager`: el archivo llega tal
 * cual lo prepara el flujo de compresión del panel. El `folder` mantiene el
 * mismo orden que las carpetas que antes existían en Supabase Storage.
 */
export async function subirImagenCloudinary(
  archivo: File | Blob,
  carpeta: string,
): Promise<{ url: string | null; error: string | null }> {
  if (!CLOUDINARY_CLOUD_NAME || !CLOUDINARY_UPLOAD_PRESET) {
    return {
      url: null,
      error:
        'Falta configurar Cloudinary: definí VITE_CLOUDINARY_CLOUD_NAME y VITE_CLOUDINARY_UPLOAD_PRESET.',
    }
  }

  const carpetaDestino = CARPETAS_CLOUDINARY[carpeta] ?? carpeta
  const folder = `ikigai/${carpetaDestino}`

  const crearFormulario = (conFolder: boolean) => {
    const form = new FormData()
    form.append('file', archivo)
    form.append('upload_preset', CLOUDINARY_UPLOAD_PRESET)
    if (conFolder) form.append('folder', folder)
    return form
  }

  const resultado = await enviarACloudinary(crearFormulario(true))

  // Algunos presets unsigned no permiten elegir `folder`. En ese caso se
  // reintenta sin carpeta para no bloquear la subida desde el panel.
  if (resultado.error && /folder/i.test(resultado.error)) {
    return enviarACloudinary(crearFormulario(false))
  }

  return resultado
}
