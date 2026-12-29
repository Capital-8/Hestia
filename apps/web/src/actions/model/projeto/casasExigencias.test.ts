/**
 * Exigências de planta nas casas de estudo (as 12 de prova e os três pedidos): serviço com janela, apoio com luz, nada
 * diante de porta ou janela, teto de circulação, banho da suíte, frente sem banho e vigas com vão limitado. O que ainda
 * não se cumpre fica listado por casa; falha nova ou falha que sumiu reprova.
 */
import { createActionRegistry, type ActionContext, type ProjectSnapshot } from '@hestia/action-api';
import { applyCommand, createEmptyProject, type Command, type Project } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { PROGRAMAS_DE_ESTUDO } from '../../../../../../tools/arquiteto/programas-estudo.ts';
import { modelActions } from '../index.ts';
import { LARGURA_VAO_ESCADA } from './bloco.ts';
import { exigencias } from './exigencias.ts';
import { comprimentoEscadaU, escolherSolucao } from './programa.ts';
import { banhosNaFrente } from './medidas.ts';
import { trechosSoltos, VAO_MAXIMO, VIGA_REFORCADA } from './vaos.ts';

const registry = createActionRegistry(modelActions);

/** Regras que ainda não se cumprem, por casa (uma entrada por regra). */
const PENDENTES: Readonly<Record<string, readonly string[]>> = {
  C4: ['banho.na_frente'],
  // S3 e S6 deixaram de ter o defeito (banho na frente; corredor sem luz) com o sobrado largo e o escritório aberto.
  S3: [],
  S4: ['circulacao.teto'],
  S5: [],
  S6: [],
  pedido2: ['circulacao.teto'],
};

/** Vigas com trecho sem apoio além do limite na casa construída. */
async function vaosLongos(acao: string, params: Record<string, unknown>): Promise<string[]> {
  const ensaio: Project = structuredClone(createEmptyProject('exigencias', 'pt'));
  let seq = 0;
  const ctx: ActionContext = {
    sessionId: 'exigencias',
    pluginId: null,
    rev: 1,
    read: () => structuredClone(ensaio) as unknown as ProjectSnapshot,
    newId: (prefix) => `${prefix}_${++seq}`,
  };
  const saida = await registry.run(acao, { ...params, telhado: true } as never, ctx);
  for (const c of (saida.commands ?? []) as readonly Command[]) applyCommand(ensaio, c);
  const todos = Object.values(ensaio.elements);
  const cota = new Map(ensaio.levels.map((l) => [l.id, l.elevation] as const));
  return todos.flatMap((viga) => {
    // Vão maior que o limite só com a seção reforçada (o pilar cairia no meio do cômodo).
    if (viga.kind !== 'beam' || viga.typeId === VIGA_REFORCADA) return [];
    // Apoio no próprio nível (viga de beiral) ou no de baixo (viga de transição).
    const abaixo = ensaio.levels.filter((l) => l.elevation < cota.get(viga.levelId)!).sort((a, b) => b.elevation - a.elevation)[0]?.id;
    const nivel = (viga.zOffset ?? 0) > 1 || !abaixo ? viga.levelId : abaixo;
    const paredes = todos.flatMap((e) => (e.kind === 'wall' && e.levelId === nivel ? [e] : []));
    const pilares = todos.flatMap((e) => (e.kind === 'column' && e.levelId === nivel ? [e.at] : []));
    return trechosSoltos(viga, paredes, pilares)
      .filter(([a, b]) => b - a > VAO_MAXIMO + 0.01)
      .map(([a, b]) => `${viga.id}: ${(b - a).toFixed(2)} m`);
  });
}

describe('exigências das casas geradas', () => {
  for (const caso of PROGRAMAS_DE_ESTUDO) {
    it(`${caso.id}: ${caso.desc}`, async () => {
      const pavimentos = caso.acao === 'sobrado.criar' ? 2 : 1;
      const vazio = createEmptyProject('exigencias', 'pt');
      const escolha = escolherSolucao(vazio, { ...caso.params, telhado: true }, { levelId: 'lv_0', pavimentos, comprimentoEscada: pavimentos === 2 ? comprimentoEscadaU(vazio, 3) : 3.19 });
      const s = escolha.solucao;
      // A caixa da escada é rígida: parede vizinha alinhada nunca a estreita (o furo passaria por baixo dela).
      const vao = s.planta.escada?.vao;
      if (vao) expect(Math.min(vao.x1 - vao.x0, vao.y1 - vao.y0)).toBeGreaterThanOrEqual(LARGURA_VAO_ESCADA - 1e-6);
      const quebradas = exigencias({ planta: s.planta, geometrias: s.geometrias, moveis: s.moveis! }, { semServico: caso.params.lavanderia === false }).filter((d) => d.regra !== 'quarto.na_frente');
      if (banhosNaFrente(s.planta, s.geometrias).length > 0) quebradas.push({ regra: 'banho.na_frente', peso: 1, detalhe: '' });
      expect([...new Set(quebradas.map((d) => d.regra))].sort(), quebradas.map((d) => `${d.regra}: ${d.detalhe}`).join('\n')).toEqual([...(PENDENTES[caso.id] ?? [])].sort());
      expect(await vaosLongos(caso.acao, caso.params as Record<string, unknown>)).toEqual([]);
    }, 120_000);
  }
});
