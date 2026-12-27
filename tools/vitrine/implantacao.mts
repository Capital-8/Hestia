/**
 * Aplica a implantação (rua, passeio, terreno ampliado, vegetação e vasos) ao modelo da casa vitrine já documentado.
 * Idempotente: rodar de novo sobre a saída dá o mesmo projeto. Não recria pranchas nem anotações feitas à mão.
 *
 *   npx vite-node tools/vitrine/implantacao.mts -- [entrada.hestia.json] [saida.hestia.json]
 *
 * Roda depois de `documentacao.mts` quando o modelo é gerado do zero.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { ProjectStore, migrateProject, serializeProject, validateProject, type Command } from '@hestia/model';
import { PREFIXO_MEIO_FIO, PREFIXO_REGIAO_RUA, comandosRua } from './lib/implantacaoTerreno.ts';
import { PREFIXO_VEGETACAO, comandosVerde } from './lib/implantacaoVerde.ts';
import { comandosPrancha, limparPrancha } from './lib/implantacaoPrancha.ts';

const REVISAO = 4;
const args = process.argv.slice(2).filter((a) => a !== '--');
const ENTRADA = args[0] ?? 'modelos/casa-vitrine.hestia.json';
const SAIDA = args[1] ?? ENTRADA;

const base = migrateProject(JSON.parse(readFileSync(ENTRADA, 'utf8')));
// O que este script cria sai antes de entrar de novo.
const PREFIXOS = [PREFIXO_REGIAO_RUA, PREFIXO_MEIO_FIO, PREFIXO_VEGETACAO];
for (const id of Object.keys(base.elements)) if (PREFIXOS.some((x) => id.startsWith(x))) delete base.elements[id];
limparPrancha(base);

const store = new ProjectStore(base);
const falhas: string[] = [];
function exec(c: Command, rotulo: string): void {
  try {
    store.exec(c);
  } catch (e) {
    falhas.push(`${c.type} ${rotulo}: ${(e as Error).message}`);
  }
}
for (const c of comandosRua()) exec(c, 'rua');
for (const c of comandosVerde()) exec(c, 'vegetação');
for (const c of comandosPrancha(store.project)) exec(c, 'prancha');

const p = store.project;
writeFileSync(SAIDA, JSON.stringify({ ...JSON.parse(serializeProject(p)), modeloRevisao: REVISAO }));
const erros = validateProject(p);
console.log(`gravado ${SAIDA}`);
console.log(falhas.length ? `FALHAS (${falhas.length}):\n  ${falhas.join('\n  ')}` : 'sem falhas de comando');
console.log(`validação: ${JSON.stringify(erros).slice(0, 600)}`);
if (falhas.length) process.exitCode = 1;
