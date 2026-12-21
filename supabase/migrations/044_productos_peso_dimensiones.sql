-- ============================================
-- 044: Peso y dimensiones de envío por producto
-- ============================================
ALTER TABLE productos
  ADD COLUMN IF NOT EXISTS peso_gramos integer NOT NULL DEFAULT 400
    CHECK (peso_gramos > 0 AND peso_gramos <= 50000),
  ADD COLUMN IF NOT EXISTS largo_cm integer NOT NULL DEFAULT 30
    CHECK (largo_cm > 0 AND largo_cm <= 200),
  ADD COLUMN IF NOT EXISTS ancho_cm integer NOT NULL DEFAULT 25
    CHECK (ancho_cm > 0 AND ancho_cm <= 200),
  ADD COLUMN IF NOT EXISTS alto_cm integer NOT NULL DEFAULT 5
    CHECK (alto_cm > 0 AND alto_cm <= 200);

-- Normaliza categoría sin tildes ni mayúsculas para actualizar existentes.
WITH normalizados AS (
  SELECT
    id,
    regexp_replace(
      translate(lower(trim(coalesce(categoria, ''))), 'áéíóúüñ', 'aeiouun'),
      '[^a-z0-9]+', ' ', 'g'
    ) AS cat_norm
  FROM productos
)
UPDATE productos p
   SET peso_gramos = CASE
         WHEN n.cat_norm ~ '(^| )pantalon(es)?( |$)' THEN 1000
         WHEN n.cat_norm ~ '(^| )bermuda(s)?( |$)' THEN 700
         WHEN n.cat_norm ~ '(^| )buzo(s)?( |$)' THEN 800
         WHEN n.cat_norm ~ '(^| )(remera|camisa)(s)?( |$)' THEN 400
         WHEN n.cat_norm ~ '(^| )(traje(s)? de bano|malla(s)?)( |$)' THEN 400
         ELSE p.peso_gramos
       END,
       largo_cm = CASE
         WHEN n.cat_norm ~ '(^| )pantalon(es)?( |$)' THEN 35
         WHEN n.cat_norm ~ '(^| )bermuda(s)?( |$)' THEN 32
         WHEN n.cat_norm ~ '(^| )buzo(s)?( |$)' THEN 36
         WHEN n.cat_norm ~ '(^| )(remera|camisa)(s)?( |$)' THEN 30
         WHEN n.cat_norm ~ '(^| )(traje(s)? de bano|malla(s)?)( |$)' THEN 28
         ELSE p.largo_cm
       END,
       ancho_cm = CASE
         WHEN n.cat_norm ~ '(^| )pantalon(es)?( |$)' THEN 28
         WHEN n.cat_norm ~ '(^| )bermuda(s)?( |$)' THEN 26
         WHEN n.cat_norm ~ '(^| )buzo(s)?( |$)' THEN 30
         WHEN n.cat_norm ~ '(^| )(remera|camisa)(s)?( |$)' THEN 25
         WHEN n.cat_norm ~ '(^| )(traje(s)? de bano|malla(s)?)( |$)' THEN 22
         ELSE p.ancho_cm
       END,
       alto_cm = CASE
         WHEN n.cat_norm ~ '(^| )pantalon(es)?( |$)' THEN 6
         WHEN n.cat_norm ~ '(^| )bermuda(s)?( |$)' THEN 5
         WHEN n.cat_norm ~ '(^| )buzo(s)?( |$)' THEN 8
         WHEN n.cat_norm ~ '(^| )(remera|camisa)(s)?( |$)' THEN 5
         WHEN n.cat_norm ~ '(^| )(traje(s)? de bano|malla(s)?)( |$)' THEN 4
         ELSE p.alto_cm
       END
  FROM normalizados n
 WHERE p.id = n.id
   AND n.cat_norm ~ '(^| )(pantalon(es)?|bermuda(s)?|buzo(s)?|remera(s)?|camisa(s)?|traje(s)? de bano|malla(s)?)( |$)';