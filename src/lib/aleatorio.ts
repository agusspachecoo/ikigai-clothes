/**
 * Semilla para mezclar el catálogo durante una visita.
 *
 * En navegadores usa `crypto.getRandomValues`; el fallback con `Math.random`
 * queda solo para entornos sin Web Crypto. La semilla se genera una vez y
 * después se usa un PRNG determinista, nunca `Math.random()` dentro del orden.
 */
export function crearSemilla(): number {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const valores = new Uint32Array(1)
    crypto.getRandomValues(valores)
    return valores[0]
  }
  return Math.floor(Math.random() * 0x1_0000_0000)
}

/** PRNG determinista (Mulberry32): misma semilla, misma secuencia. */
function generador(semilla: number): () => number {
  let estado = semilla >>> 0
  return () => {
    estado = (estado + 0x6d2b79f5) | 0
    let t = Math.imul(estado ^ (estado >>> 15), 1 | estado)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Fisher-Yates determinista: no muta la lista original y mantiene el mismo
 * orden para la misma semilla, así "Cargar más" no repite ni saltea prendas.
 */
export function mezclarConSemilla<T>(lista: readonly T[], semilla: number): T[] {
  const resultado = [...lista]
  const aleatorio = generador(semilla)

  for (let i = resultado.length - 1; i > 0; i--) {
    const j = Math.floor(aleatorio() * (i + 1))
    ;[resultado[i], resultado[j]] = [resultado[j], resultado[i]]
  }

  return resultado
}
