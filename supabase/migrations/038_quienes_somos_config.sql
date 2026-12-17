-- ============================================
-- 038: Contenido editable de "Quiénes Somos"
-- ============================================
-- La descripción y la imagen se administran desde Panel → Configuración.
-- La imagen se sube a product-images/quienes-somos/ usando el mismo flujo
-- de archivos que el resto del panel.
INSERT INTO config_tienda (clave, valor, descripcion) VALUES
  (
    'descripcion_quienes_somos',
    '',
    'Texto descriptivo que se muestra en la página Quiénes Somos'
  ),
  (
    'imagen_quienes_somos',
    '',
    'URL de la imagen de la página Quiénes Somos (carpeta quienes-somos/ del bucket product-images)'
  )
ON CONFLICT (clave) DO NOTHING;

-- La política pública de 034 enumera las claves visibles sin sesión.
-- Se recrea incluyendo las dos claves nuevas.
DROP POLICY IF EXISTS "Config pública para la tienda" ON public.config_tienda;

CREATE POLICY "Config pública para la tienda" ON public.config_tienda
  FOR SELECT TO public
  USING (
    clave IN (
      'umbral_envio_gratis',
      'envio_gratis_activo',
      'descuento_transferencia',
      'cuotas_sin_interes',
      'whatsapp',
      'email_contacto',
      'instagram',
      'nombre_tienda',
      'imagen_showroom',
      'direccion',
      'horario_atencion',
      'razon_social',
      'cuit',
      'data_fiscal_url',
      'descripcion_quienes_somos',
      'imagen_quienes_somos'
    )
  );
