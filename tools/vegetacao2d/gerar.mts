/**
 * Gera o desenho 2D (planta, cortes e fachadas) das espécies a partir da malha 3D. Uso:
 *   npx vite-node tools/vegetacao2d/gerar.mts [espécie...]
 * Sem espécie, gera o catálogo inteiro e o índice `dados/indice.ts`.
 * Determinístico: a mesma malha e as mesmas texturas dão o mesmo arquivo.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gerarEspecie, TODAS } from './gerador.mts';

const SAIDA = process.env.SAIDA_VEGETACAO ?? join(import.meta.dirname, '../../packages/render/src/vegetacao/desenho2d/dados');
const pedidas = process.argv.slice(2).filter((a) => !a.startsWith('-') && !a.includes('/'));

for (const id of pedidas.length ? pedidas : TODAS) {
  const { texto, resumo } = gerarEspecie(id);
  writeFileSync(join(SAIDA, `${id}.json`), texto);
  console.log(resumo);
}

if (!pedidas.length) {
  const nome = (id: string): string => id.replace(/_(\w)/g, (_, c: string) => c.toUpperCase());
  writeFileSync(
    join(SAIDA, 'indice.ts'),
    `// Gerado por tools/vegetacao2d/gerar.mts. Não editar.\n${TODAS.map((id) => `import ${nome(id)} from './${id}.json' with { type: 'json' };\n`).join('')}\nexport const DESENHOS = {\n${TODAS.map((id) => `  ${id}: ${nome(id)},\n`).join('')}};\n`,
  );
}
