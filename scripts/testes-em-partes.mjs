// Divide a suíte normal (`npm run test`) em partes independentes, para a verificação do GitHub rodá-las ao mesmo tempo.
// Os arquivos com orçamento de TEMPO saem das partes e rodam sozinhos, um de cada vez: eles medem milissegundos e reprovam
// por disputa de processador, não por defeito. Os limites são os mesmos; partes + tempo = a suíte inteira.
//
// Uso: `node scripts/testes-em-partes.mjs 3/6` ou `node scripts/testes-em-partes.mjs tempo`.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = dirname(dirname(fileURLToPath(import.meta.url)));

/** Arquivos que reprovam por milissegundos ou por razão entre tempos. */
const TEMPO = [
  'packages/engine/src/escalaDaResolucao.test.ts',
  'packages/model/src/lajePaineis.test.ts',
  'packages/render/src/estresseEletricaFluidez.test.ts',
  'packages/render/src/plan/eletEstresseFluidez.test.ts',
  'tests/ifc-export/ida-volta-completa.test.ts',
];

const parte = process.argv[2] ?? '';
const sumidos = TEMPO.filter((f) => !existsSync(join(RAIZ, f)));
if (sumidos.length > 0) {
  console.error(`[partes] arquivo da lista de tempo não existe: ${sumidos.join(', ')}`);
  process.exit(2);
}
let args;
if (parte === 'tempo') args = [...TEMPO, '--no-file-parallelism'];
else if (/^[1-9]\d*\/[1-9]\d*$/.test(parte)) args = [`--shard=${parte}`, ...TEMPO.map((f) => `--exclude=${f}`)];
else {
  console.error('[partes] uso: node scripts/testes-em-partes.mjs <i/n | tempo>');
  process.exit(2);
}
const r = spawnSync(process.execPath, [join(RAIZ, 'node_modules', 'vitest', 'vitest.mjs'), 'run', ...args], { cwd: RAIZ, stdio: 'inherit' });
process.exit(r.status ?? 1);
