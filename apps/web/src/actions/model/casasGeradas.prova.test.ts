/**
 * Prova (ficha arq-prova-casas): as casas geradas por `casa.criar` e `sobrado.criar` passam nas mesmas checagens
 * construtivas e de fluxo da casa vitrine (tools/vitrine/lib), mais `circ.passagem_indevida` do crítico e
 * `validateProject`. Os defeitos conhecidos de hoje ficam numa lista explícita por programa; nenhuma checagem é
 * afrouxada: se uma falha nova aparecer ou uma conhecida sumir, o teste reprova.
 */
import { describe, expect, it, vi } from 'vitest';
import { createActionRegistry, type ActionContext, type ProjectSnapshot } from '@hestia/action-api';
import { applyCommand, createEmptyProject, PERFIL_PADRAO, validateProject, type Command, type Project } from '@hestia/model';
import { analisarProjetoResolvido } from '@hestia/engine';
import { modelActions } from './index.ts';
import { violacoes } from './projeto/criterios.ts';
import type { Escolha } from './projeto/programa.ts';
import { C, CASOS, type Caso } from './casasProvaLista.ts';
import { checagensConstrutivas, type Checagem } from '../../../../../tools/vitrine/lib/construtivo.ts';
import { checagensFluxo } from '../../../../../tools/vitrine/lib/fluxos.ts';

/** A planta que a ação escolheu, para conferir os critérios que valem para todos os arranjos. */
const escolhas = vi.hoisted((): { ultima?: Escolha } => ({}));
vi.mock('./projeto/programa.ts', async (original) => {
  const real = await original<typeof import('./projeto/programa.ts')>();
  return { ...real, escolherSolucao: (...args: Parameters<typeof real.escolherSolucao>) => (escolhas.ultima = real.escolherSolucao(...args)) };
});

const registry = createActionRegistry(modelActions);

const CHECAGENS_OBRIGATORIAS = [
  'piso/laje cobre a pegada das paredes (Térreo)',
  'paredes do pavimento superior apoiadas',
  'cobertura cobre o pavimento superior com beiral',
  'aberturas sem colisão (entre si, pontas, paredes em T, pilares, topo)',
  'vergas alinhadas a 2,60 m em cada pavimento (exceto rasgos de detalhe)',
  'portas de giro com a dobradiça junto à parede adjacente (≤ 0,30 m)',
  'portas externas de giro abrindo para fora',
  'todos os ambientes resolvem (circuito fechado)',
  'todo ambiente com porta ou passagem',
  'quartos e salas com janela/porta envidraçada externa (própria ou do ambiente integrado)',
  'pés-direitos coerentes',
  'apoio real: brise, escada e componentes apoiados (nada flutuando)',
  'GEOMETRIA REAL: base de toda parede (inclusive cortina) com a pegada inteira sobre laje/piso no topo = baseZ (±1 cm)',
  'GEOMETRIA REAL: topo de toda parede que vai até laje/cobertura encosta na face de baixo em toda a pegada (±1 cm)',
  'GEOMETRIA REAL: guarda-corpos com a base sobre placa na cota e cada ponta aberta encostada na parede real ou em outro guarda-corpo (≤ 1 cm)',
  'validação do modelo (validateProject)',
  'lajes resolvem',
  'dimensões dentro da faixa de alto padrão',
  'nenhuma passagem obrigatória indevida (só closet → banho dentro da suíte)',
  'móveis dentro do próprio cômodo',
  'crítico: circ.passagem_indevida',
];

async function gerar(caso: Caso): Promise<Project> {
  const ensaio = structuredClone(createEmptyProject('prova-casas', 'pt'));
  let seq = 0;
  const ctx = (): ActionContext => ({
    sessionId: 'prova-casas',
    pluginId: null,
    rev: 1,
    read: () => structuredClone(ensaio) as unknown as ProjectSnapshot,
    newId: (prefix) => `${prefix}_${++seq}`,
  });
  const saida = await registry.run(caso.acao, caso.params, ctx());
  for (const c of (saida.commands ?? []) as readonly Command[]) applyCommand(ensaio, c);
  return ensaio;
}

function avaliar(p: Project): Checagem[] {
  const critico = analisarProjetoResolvido(p, PERFIL_PADRAO);
  const passagens = critico.problemas.filter((x) => x.regraId === 'circ.passagem_indevida');
  return [
    ...checagensConstrutivas(p),
    ...checagensFluxo(p),
    {
      checagem: C.critPass,
      ok: passagens.length === 0,
      evidencia: passagens.length ? passagens.map((x) => `${x.nivel}: ${x.mensagem}`).join('; ') : 'nenhuma passagem indevida',
    },
  ];
}

describe('casas geradas × checagens da casa vitrine (prova)', () => {
  for (const caso of CASOS) {
    it(`${caso.id}: ${caso.desc}`, async () => {
      const p = await gerar(caso);
      const resultados = avaliar(p);
      const nomes = resultados.map((r) => r.checagem);
      for (const obrig of CHECAGENS_OBRIGATORIAS) expect(nomes).toContain(obrig);
      expect(validateProject(p).filter((i) => i.severity === 'error')).toEqual([]);
      expect(resultados.length).toBeGreaterThanOrEqual(caso.acao === 'sobrado.criar' ? 44 : 39);

      const falhas = resultados
        .filter((r) => !r.ok)
        .map((r) => r.checagem)
        .sort();
      expect(falhas).toEqual([...caso.falhasConhecidas].sort());
      const { planta, geometrias } = escolhas.ultima!.solucao;
      expect(violacoes(planta, geometrias).map((v) => `${v.criterio}: ${v.detalhe}`)).toEqual([]);
    }, 60_000);
  }
});
