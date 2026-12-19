import { useEffect, useRef, useState, type DragEvent } from 'react'
import { subirComprobante, actualizarComprobanteOrden } from '../lib/adminApi'
import { comprimirImagen, blobToFile, tamañoEnKB } from '../lib/imageCompression'
import { esImagenSoportada } from '../lib/heic'
import { ImagenSegura } from './ImagenSegura'

const TIPOS_VALIDOS = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf']

export function UploadComprobante({
  ordenId,
  ordenToken,
  enviado,
  onEnviado,
  permitirReemplazo = false,
}: {
  ordenId: string
  ordenToken?: string | null
  enviado: boolean
  onEnviado: () => void
  /** En "Mis pedidos" se permite subir otro comprobante si ya había uno. */
  permitirReemplazo?: boolean
}) {
  const [comprobanteFile, setComprobanteFile] = useState<File | null>(null)
  const [comprobantePreview, setComprobantePreview] = useState<string | null>(null)
  const [subiendo, setSubiendo] = useState(false)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [infoCompresion, setInfoCompresion] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const dropRef = useRef<HTMLDivElement>(null)
  const previewUrlRef = useRef<string | null>(null)

  useEffect(() => {
    return () => {
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current)
    }
  }, [])

  function actualizarPreview(url: string | null) {
    if (previewUrlRef.current && previewUrlRef.current !== url) {
      URL.revokeObjectURL(previewUrlRef.current)
    }
    previewUrlRef.current = url
    setComprobantePreview(url)
  }

  async function handleFile(file: File) {
    if (!TIPOS_VALIDOS.includes(file.type) && !esImagenSoportada(file)) {
      setUploadError('Formato no válido. Subí JPG, PNG, WEBP, HEIC o PDF.')
      return
    }
    if (file.size > 10 * 1024 * 1024) {
      setUploadError('El archivo no puede superar 10 MB.')
      return
    }

    let archivoFinal: File = file

    if (esImagenSoportada(file)) {
      try {
        const blob = await comprimirImagen(file)
        archivoFinal = blobToFile(blob, file.name)
        actualizarPreview(URL.createObjectURL(blob))
        setInfoCompresion(`Comprimida a ${tamañoEnKB(blob.size)}`)
      } catch (err) {
        setUploadError(err instanceof Error ? err.message : 'No se pudo comprimir la imagen.')
        return
      }
    } else {
      actualizarPreview(null)
    }

    setComprobanteFile(archivoFinal)
    setUploadError(null)
  }

  function handleDrop(e: DragEvent) {
    e.preventDefault()
    dropRef.current?.classList.remove('border-primary', 'bg-primary/5')
    const file = e.dataTransfer.files[0]
    if (file) handleFile(file)
  }

  function handleDragOver(e: DragEvent) {
    e.preventDefault()
    dropRef.current?.classList.add('border-primary', 'bg-primary/5')
  }

  function handleDragLeave() {
    dropRef.current?.classList.remove('border-primary', 'bg-primary/5')
  }

  async function handleSubirComprobante() {
    if (!comprobanteFile) return
    setSubiendo(true)
    setUploadError(null)

    try {
      const { url, pathToken, error } = await subirComprobante(
        comprobanteFile,
        ordenId,
        ordenToken,
      )
      if (error || !url || !pathToken) {
        setUploadError(error ?? 'No se pudo subir el comprobante.')
        return
      }

      const { error: updateError } = await actualizarComprobanteOrden(
        ordenId,
        url,
        ordenToken,
        pathToken,
      )
      if (updateError) {
        setUploadError(updateError)
        return
      }

      setComprobanteFile(null)
      actualizarPreview(null)
      setInfoCompresion(null)
      onEnviado()
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'No se pudo subir el comprobante.')
    } finally {
      setSubiendo(false)
    }
  }

  if (enviado && !permitirReemplazo) {
    return (
      <section className="bg-success/10 border border-success/30 rounded-2xl p-5">
        <div className="flex items-start gap-3">
          <svg className="h-6 w-6 text-success shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
            <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
          </svg>
          <div>
            <p className="font-semibold text-sm">Comprobante recibido</p>
            <p className="text-xs opacity-70 mt-1 leading-relaxed">
              Lo estamos verificando. Te escribimos por WhatsApp cuando el pago se acredite.
            </p>
          </div>
        </div>
      </section>
    )
  }

  return (
    <div className="space-y-4">
      {enviado && (
        <section className="bg-success/10 border border-success/30 rounded-2xl p-4">
          <div className="flex items-start gap-3">
            <svg className="h-5 w-5 text-success shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
              <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
            </svg>
            <div>
              <p className="font-semibold text-sm">Comprobante recibido</p>
              <p className="text-xs opacity-70 mt-1 leading-relaxed">
                Lo estamos verificando. Si lo cargaste por error, podés reemplazarlo acá abajo.
              </p>
            </div>
          </div>
        </section>
      )}

      <section className="bg-base-200 rounded-2xl p-5">
        <h3 className="font-semibold text-sm mb-1">
          {enviado ? 'Reemplazar comprobante' : 'Subir comprobante'}
        </h3>
        <p className="text-xs opacity-60 mb-3">
          {enviado
            ? 'Subí el comprobante correcto y reemplazamos el anterior.'
            : 'Es la forma más rápida de que verifiquemos tu pago.'}
        </p>

        <div
          ref={dropRef}
          onDrop={handleDrop}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onClick={() => fileInputRef.current?.click()}
          className="border-2 border-dashed border-base-300 rounded-xl p-5 text-center cursor-pointer hover:border-primary/50 transition-colors"
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf,.heic,.heif,.HEIC,.HEIF"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) handleFile(file)
            }}
          />

          {comprobantePreview ? (
            <ImagenSegura
              src={comprobantePreview}
              alt="Comprobante"
              className="max-h-32 mx-auto rounded-lg"
            />
          ) : comprobanteFile ? (
            <div className="flex items-center justify-center gap-2 text-sm">
              <svg className="h-5 w-5 text-primary shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m2.25 0H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z" />
              </svg>
              <span className="font-medium truncate max-w-[12rem]">{comprobanteFile.name}</span>
              <button
                type="button"
                className="btn btn-xs btn-ghost text-error shrink-0"
                onClick={(e) => {
                  e.stopPropagation()
                  setComprobanteFile(null)
                  actualizarPreview(null)
                  setInfoCompresion(null)
                }}
              >
                Quitar
              </button>
            </div>
          ) : (
            <>
              <svg className="h-8 w-8 mx-auto opacity-40 mb-2" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5">
                <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5" />
              </svg>
              <p className="text-sm opacity-60">Arrastrá el comprobante o hacé click</p>
              <p className="text-xs opacity-40 mt-1">JPG, PNG, WEBP, HEIC o PDF — máximo 10 MB</p>
            </>
          )}
        </div>

        {uploadError && <p className="text-error text-xs mt-2">{uploadError}</p>}
        {infoCompresion && <p className="text-success text-xs mt-2">{infoCompresion}</p>}

        <button
          type="button"
          disabled={!comprobanteFile || subiendo}
          onClick={handleSubirComprobante}
          className="btn btn-success btn-block btn-sm mt-4"
        >
          {subiendo ? (
            <span className="loading loading-spinner loading-sm" />
          ) : enviado ? (
            'Reemplazar comprobante'
          ) : (
            'Enviar comprobante'
          )}
        </button>
      </section>
    </div>
  )
}
