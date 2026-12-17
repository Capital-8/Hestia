/**
 * Prepara os HDRI da galeria padrão (0.3.0) em `desktop/src-tauri/resources/hdri-galeria/` para o instalador.
 *
 * Os .hdr NÃO vão para o git (ver .gitignore). A lista, o tamanho e o sha256 vêm de
 * `apps/web/src/render/hdriGaleria/manifesto.json`; cada arquivo é conferido antes de entrar na pasta.
 *
 * Origem (uma destas):
 *   HESTIA_HDRI_GALERIA_ORIGEM=<pasta com os .hdr>        copia de pasta local (desenvolvimento)
 *   HESTIA_HDRI_GALERIA_URL=<base https>                  baixa <base>/<arquivo> (montagem no GitHub,
 *                                                         a base é um asset de release protegido por segredo)
 *
 * Uso: node scripts/preparar-hdri-galeria.mjs            (sem dependências: fetch e crypto do Node)
 * Sai com erro se faltar origem, se o tamanho ou o sha256 não bater.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MANIFESTO = path.join(RAIZ, 'apps', 'web', 'src', 'render', 'hdriGaleria', 'manifesto.json');
const DESTINO = path.join(RAIZ, 'desktop', 'src-tauri', 'resources', 'hdri-galeria');
const ORIGEM = process.env.HESTIA_HDRI_GALERIA_ORIGEM;
const URL_BASE = process.env.HESTIA_HDRI_GALERIA_URL;

if (!ORIGEM && !URL_BASE) {
  console.error('preparar-hdri-galeria: defina HESTIA_HDRI_GALERIA_ORIGEM (pasta) ou HESTIA_HDRI_GALERIA_URL (base https).');
  process.exit(1);
}

const manifesto = JSON.parse(readFileSync(MANIFESTO, 'utf8'));
mkdirSync(DESTINO, { recursive: true });
let total = 0;

for (const item of manifesto.itens) {
  const destino = path.join(DESTINO, item.arquivo);
  let bytes;
  if (ORIGEM) {
    const origem = path.join(ORIGEM, item.arquivo);
    if (!existsSync(origem)) {
      console.error(`preparar-hdri-galeria: falta ${item.arquivo} em ${ORIGEM}`);
      process.exit(1);
    }
    bytes = readFileSync(origem);
  } else {
    const resposta = await fetch(`${URL_BASE.replace(/\/+$/, '')}/${item.arquivo}`);
    if (!resposta.ok) {
      console.error(`preparar-hdri-galeria: ${item.arquivo} respondeu ${resposta.status}`);
      process.exit(1);
    }
    bytes = Buffer.from(await resposta.arrayBuffer());
  }
  if (bytes.length !== item.tamanho) {
    console.error(`preparar-hdri-galeria: ${item.arquivo} tem ${bytes.length} bytes, esperado ${item.tamanho}`);
    process.exit(1);
  }
  const sha = createHash('sha256').update(bytes).digest('hex');
  if (sha !== item.sha256) {
    console.error(`preparar-hdri-galeria: sha256 de ${item.arquivo} não confere`);
    process.exit(1);
  }
  writeFileSync(destino, bytes);
  total += bytes.length;
  console.log(`ok ${item.arquivo} (${bytes.length} bytes)`);
}

console.log(`preparar-hdri-galeria: ${manifesto.itens.length} arquivos, ${(total / 1048576).toFixed(1)} MiB em ${DESTINO}`);
