# SABRE IUR → ASPEL SAE · Versión 0.1

Aplicación **Node.js**, diseñada para ejecutarse con **Electron** en Windows/macOS/Linux. El procesador y el exportador XLSX no requieren dependencias externas de ejecución: usan `node:fs`, `node:zlib` y OOXML. Electron solo se necesita para la interfaz de escritorio.

## Arranque

Requisitos: Node.js 20 o superior. En una computadora con Internet para descargar Electron:

```bash
npm install
npm start
```

Para generar un instalador en Windows:

```bash
npm run dist:win
```

Los ejecutables de Electron **no vienen precompilados**; se generan en el equipo de desarrollo. En entornos sin Internet se puede ejecutar y probar el motor desde consola sin instalar dependencias:

```bash
node src/cli.js --input ./examples/DEMO01.FIL --out ./salida
node src/cli.js --input "C:/Datos/SABRE" --out "C:/Datos/Salida" --year 2026
node src/cli.js --input "C:/Datos/SABRE.zip" --out "C:/Datos/Salida"
node --test test/*.test.js
```

Formatos de entrada: `.FIL`, `.PNR`, directorios y ZIP con archivos `.FIL`/`.PNR`; formato IUR/Sabre. Por seguridad se limita el volumen descomprimido de los ZIP. Los ZIP de XML no se procesan: esta versión es SABRE → layout SAE, **no** conciliación CFDI automática.

## Reglas definidas

- **Series** `V` vuelo, `H` hotel, `VH` mixto, con consecutivos independientes desde **0** (`V0`, `H0`, `VH0`). Todos los renglones del mismo pedido comparten clave.
- **Cliente**: campo vacío por diseño, incluso cuando el PNR traiga información del pasajero.
- **Fecha**: fecha de generación del IUR (cabecera AA/M0), con año del segmento AIR; para hoteles sin año se usa el año de respaldo elegido y se informa en reportes.
- **Su pedido**: código PNR; **Artículo**: mapeo de servicios en `config.json`; **Cantidad**: 1 por documento comercial bajo reglas actuales.
- **Precio**: tarifa base contable `M5`, nunca el número de tramos. No se suman comisiones.
- Artículos distintos de TUA: esquema `1`, Impuesto 4 `16`. TUA: esquema `0`, Impuesto 4 `0`.
- Observaciones generales y **Observaciones de partida** con vuelo/ruta/fecha/boleto, hotel/fechas/habitación/confirmación o EMD/categoría cuando hay evidencia.
- Las **25 columnas** se exportan exactamente en el orden de `Layout_SAE_JUHCFQ_Serie_V0_v02.xlsx` y `DocNotas`. Los demás campos quedan vacíos.

## Límite de certeza de precios

Esta primera versión **no inventa** los importes de viajes complejos. En modo seguro solo genera boletos con M5 de la forma `base / 0 / IVA(16% base) / TUA / ONE`, permitiendo TUA = 0. Para hotel requiere `M5` asociado al único hotel o por enlace `IU3LNK`, con tarifa base y traslado del 16%. EMD: si existe un único EMD y una observación inequívoca de asiento o equipaje, usa el importe M5 con IVA del 16%; en otro caso queda para revisión. Cambios, reemisiones, cancelaciones, otras tasas y documentos sin datos suficientes **no se modelan automáticamente**.

**Importante**: la función `--include-review` incluye candidatos parciales en el Excel aunque el PNR presente bloqueos. Úsala solo para revisión manual; NO es segura para importaciones automáticas.

## Archivos generados

1. `Layout_SAE_25_columnas.xlsx` — una hoja, exactamente 25 columnas. `Cliente` vacío.
2. `Reporte_validacion.json` — detalle por PNR, relación con M5, reglas aplicadas e incidencias.
3. `Incidencias.csv` — decisiones y razones de los casos pendientes. Abre el CSV con Excel.

## Puntos pendientes antes de importar a SAE

1. El archivo original del cliente se llama `Doctos Notas` y su hoja `DocNotas`; **no hay evidencia de que sea el layout de PEDIDOS**. Verificar con el cliente y conseguir plantilla específica.
2. Confirmar que en SAE la `Clave` admite concatenar serie + número (`V0`) y que se permite folio cero. Podría requerirse serie y folio en columnas diferentes.
3. Completar la clave `Cliente` de SAE, obligatoria para importar.
4. Validar porcentajes del esquema 1/0 y `Impuesto 4` en una instalación de pruebas de SAE.
5. Validar fecha comercial, asociar múltiples PNR/CFDI y políticas de redondeo.
6. **No existe registro persistente de folios:** cada exportación nueva reinicia V/H/VH desde cero. Controlar los folios usados antes de importar sucesivos lotes.
7. La guía IUR disponible es de enero de 2020; validar casos especiales de archivos de 2026.

## Arquitectura

- `src/iur.js`: lector IUR (M0, M1, M3, M5, M8, M9; conserva MG/MX).
- `src/engine.js`: validaciones, agrupación por PNR, deduplicación y mapping.
- `src/zip.js`: lector ZIP comprimido y escritor ZIP/OOXML.
- `src/xlsx.js`: hoja Excel con exactamente 25 columnas.
- `src/cli.js`: ejecución automática masiva.
- `electron/`: ventana de escritorio, diálogos y API segura (preload).
- `ui/`: interfaz visual sin Node.js expuesto al navegador.
- `config.json`: series, año de respaldo, productos y tasas.

## Ejemplo controlado

`examples/DEMO01.FIL` es una muestra anonimizada de un caso conciliado; no incluye cliente ni información bancaria. Produce `V0`, `AERRE` y `TUAER` y un total estimado de $17,710.00. Los archivos reales de pasajeros no se distribuyen con el proyecto.
