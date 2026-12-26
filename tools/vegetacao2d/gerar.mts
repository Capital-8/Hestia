/**
 * Gera o desenho 2D (planta, cortes e fachadas) das espécies a partir da malha 3D. Uso:
 *   npx vite-node tools/vegetacao2d/gerar.mts [espécie...]
 * Determinístico: a mesma malha e as mesmas texturas dão o mesmo arquivo.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gerarEspecie, PILOTO, TODAS } from './gerador.mts';

const SAIDA = process.env.SAIDA_VEGETACAO ?? join(import.meta.dirname, '../../packages/render/src/vegetacao/desenho2d/dados');
const pedidas = process.argv.slice(2).filter((a) => !a.startsWith('-') && !a.includes('/'));

for (const id of pedidas.length ? pedidas : process.argv.includes('--todas') ? TODAS : PILOTO) {
  const { texto, resumo } = gerarEspecie(id);
  writeFileSync(join(SAIDA, `${id}.json`), texto);
  console.log(resumo);
}
