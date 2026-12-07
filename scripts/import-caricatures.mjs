#!/usr/bin/env node
// Genera las caricaturas optimizadas de la cartelera a partir de originales.
//
// Uso:
//   node scripts/import-caricatures.mjs <carpeta-originales> [--catalog=comedians|venues] [--dry-run] [--only=id1,id2]
//
// Catálogos: `comedians` (por defecto) → data/comedian-caricatures.json y
// public/caricaturas; `venues` → data/venue-artwork.json y
// public/ilustraciones-locales.
//
// - Solo procesa archivos declarados en `sourceFile` del catálogo. Un archivo de la carpeta sin entrada en el
//   manifiesto se informa y se ignora: la correspondencia caricatura ↔
//   comediante se decide editorialmente en el manifiesto, nunca por intuición.
// - Redimensiona sin recortar ni deformar (encaje «inside», sin ampliar) y
//   exporta WebP. El nombre incluye un hash del contenido, de modo que
//   reemplazar una caricatura invalida las cachés del navegador y del
//   optimizador de imágenes.
// - Para reemplazar una caricatura basta con dejar el nuevo original con el
//   mismo nombre de archivo y volver a ejecutar el script. Para añadir un
//   comediante, agregar primero su entrada (id estable, nombre, alias y
//   sourceFile) al manifiesto.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { CARICATURE_ID_PATTERN } from "../lib/comedian-caricatures.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CATALOGS = {
  comedians: { manifest: "data/comedian-caricatures.json", key: "comedians", urlDir: "caricaturas" },
  venues: { manifest: "data/venue-artwork.json", key: "venues", urlDir: "ilustraciones-locales" },
};
export const MAX_SIZE = 960;
export const WEBP_QUALITY = 80;
const INPUT_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp"]);

function parseArgs(argv) {
  const args = { source: null, dryRun: false, only: null, catalog: "comedians" };
  for (const arg of argv) {
    if (arg === "--dry-run") args.dryRun = true;
    else if (arg.startsWith("--catalog=")) args.catalog = arg.slice(10);
    else if (arg.startsWith("--only=")) args.only = new Set(arg.slice(7).split(",").filter(Boolean));
    else if (!arg.startsWith("--") && !args.source) args.source = arg;
    else throw new Error(`Argumento no reconocido: ${arg}`);
  }
  if (!args.source) throw new Error("Falta la carpeta de originales.");
  if (!Object.hasOwn(CATALOGS, args.catalog)) throw new Error(`Catálogo desconocido: ${args.catalog}`);
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const catalog = CATALOGS[args.catalog];
  const MANIFEST = path.join(ROOT, catalog.manifest);
  const OUT_DIR = path.join(ROOT, "public", catalog.urlDir);
  const urlPrefix = `/${catalog.urlDir}/`;
  const manifest = JSON.parse(fs.readFileSync(MANIFEST, "utf8"));
  const entries = manifest[catalog.key];
  const sourceDir = path.resolve(args.source);
  const available = new Set(
    fs.readdirSync(sourceDir).filter((f) => INPUT_EXTENSIONS.has(path.extname(f).toLowerCase())),
  );
  const ids = new Set();
  const report = { generated: [], unchanged: [], missingSource: [], unmapped: [] };

  for (const entry of entries) {
    if (!CARICATURE_ID_PATTERN.test(entry.id) || ids.has(entry.id)) {
      throw new Error(`Id inválido o repetido en el manifiesto: ${entry.id}`);
    }
    ids.add(entry.id);
    if (args.only && !args.only.has(entry.id)) continue;
    if (!entry.sourceFile || !available.has(entry.sourceFile)) {
      report.missingSource.push(entry.id);
      continue;
    }
    available.delete(entry.sourceFile);

    const input = path.join(sourceDir, entry.sourceFile);
    const { data, info } = await sharp(input)
      .rotate()
      .resize({ width: MAX_SIZE, height: MAX_SIZE, fit: "inside", withoutEnlargement: true })
      .webp({ quality: WEBP_QUALITY, effort: 6 })
      .toBuffer({ resolveWithObject: true });
    const hash = crypto.createHash("sha256").update(data).digest("hex").slice(0, 10);
    const fileName = `${entry.id}-${hash}.webp`;
    const src = `${urlPrefix}${fileName}`;

    if (entry.image?.src === src) {
      report.unchanged.push(entry.id);
      continue;
    }
    report.generated.push({ id: entry.id, src, width: info.width, height: info.height, kb: Math.round(data.length / 1024) });
    if (args.dryRun) continue;

    fs.mkdirSync(OUT_DIR, { recursive: true });
    fs.writeFileSync(path.join(OUT_DIR, fileName), data);
    const previous = entry.image?.src;
    if (previous && previous.startsWith(urlPrefix) && previous !== src) {
      const oldPath = path.join(OUT_DIR, path.basename(previous));
      if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
    }
    entry.image = { src, width: info.width, height: info.height };
  }

  report.unmapped = [...available].filter((f) => !entries.some((c) => c.sourceFile === f));
  if (!args.dryRun) fs.writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(JSON.stringify({ catalog: args.catalog, dryRun: args.dryRun, ...report }, null, 2));
  if (report.unmapped.length) {
    console.warn("Archivos sin entrada en el manifiesto (ignorados):", report.unmapped.join(", "));
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
