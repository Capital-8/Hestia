/**
 * Troca a rede rígida da casa-vitrine pela flexível, com as ferramentas do próprio programa. Repetível a partir do modelo rígido.
 * Preserva pontos, caixas, quadros, circuitos, comandos, identificadores e folhas; só saem tubos, curvas e luvas rígidos.
 *   npx vite-node tools/vitrine/eletrica-flexivel.mts -- <rigido.json> <saida.json> [--plafon]
 * `--plafon` tira do vão da claraboia o plafon de um banho (mesmos ids e circuito), para a faixa entre a viga e a parede.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { isComponent, migrateProject, ProjectStore, type Component, type Id } from '../../packages/model/src/index.ts';
import { gravarLigacoes } from '../../packages/tools/src/ligarQuadro.ts';
import { opcoesEletroduto } from '../../packages/tools/src/eletrodutoTool.ts';
import { ajustarBitolas, removerEletrodutosVazios, uniformizarBitolas } from '../../packages/tools/src/vitrineEletricaAjustes.ts';
import { caixasNaLaje } from './lib/eletrica-caixas.mts';
import { planosDosTrechos, trechosRigidos } from './lib/eletrica-trocar.mts';

const [entrada, saida] = process.argv.slice(2).filter((a) => !a.startsWith('--') && !a.endsWith('.mts'));
if (!entrada || !saida) throw new Error('uso: npx vite-node tools/vitrine/eletrica-flexivel.mts -- <rigido.json> <saida.json>');
const store = new ProjectStore(migrateProject(JSON.parse(readFileSync(entrada, 'utf8'))));
const P = () => store.project;

const trechos = trechosRigidos(store);
const rigidos = Object.values(P().elements).filter((e) => isComponent(e) && /^fam_eletrica_(tubo|curva|luva)/.test(e.familyId)).map((e) => e.id);
store.exec({ type: 'deleteElements', ids: rigidos });

if (process.argv.includes('--plafon')) store.exec({ type: 'updateComponent', id: 'cm_49a749382d', patch: { x: 9.3, y: 12.31 } });
const caixas = caixasNaLaje(store);
// As cópias gravadas no modelo tinham a entrada no topo, onde o eletroduto ficaria solto no ar: a luminária de pé passa a
// receber pela base (piso) e a arandela por trás, dentro da parede.
const entradaEm = (id: Id, y: (antes: string) => string, z: (antes: string) => string, direcao: [string, string, string], nome: string): void => {
  const f = P().componentFamilies?.[id];
  if (f) store.exec({ type: 'upsertFamily', family: { ...f, ligacoes: (f.ligacoes ?? []).map((l) => ({ ...l, nome, posicao: [l.posicao[0], y(l.posicao[1]), z(l.posicao[2])], direcao })) } });
};
entradaEm('fam_luz_piso', (y) => y, () => '0', ['0', '0', '-1'], 'Entrada de eletroduto: base');
entradaEm('fam_luz_arandela', () => 'P + 35', (z) => z, ['0', '0', '1'], 'Entrada de eletroduto: fundo, dentro da parede');

opcoesEletroduto.familiaId = 'fam_eletroduto_corrugado_amarelo';
const incompletos = trechos.filter((t) => t.pontas.length !== 2);
const planos = planosDosTrechos(store, trechos.filter((t) => t.pontas.length === 2), P().levels[0]!.id);
const gravacao = gravarLigacoes(store, P().levels[0]!.id, planos);
const vazias = removerEletrodutosVazios(store);
const bitolas = ajustarBitolas(store);
const igualadas = uniformizarBitolas(store);

writeFileSync(saida, JSON.stringify(P(), (_k, v) => (ArrayBuffer.isView(v) ? Array.from(v as unknown as ArrayLike<number>) : v)));
const nome = (id: Id): string => {
  const c = P().elements[id] as Component | undefined;
  return c ? `${id} ${c.familyId} ${c.levelId} (${c.x.toFixed(2)}, ${c.y.toFixed(2)})` : id;
};
console.log(JSON.stringify({
  rigidosRemovidos: rigidos.length,
  caixas: { movidas: caixas.movidas.length, semLaje: caixas.semLaje },
  trechos: trechos.length,
  incompletos,
  planejadas: planos.reduce((s, p) => s + p.rotas.length, 0),
  gravadas: gravacao.gravados,
  recusadas: gravacao.recusados.map((r) => `${r.circuitoId}: ${nome(r.de.split('.')[0]!)} → ${nome(r.para.split('.')[0]!)}: ${r.motivo}`),
  vazias, bitolas, igualadas,
}, null, 1));
