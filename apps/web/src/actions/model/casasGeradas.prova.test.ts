/**
 * Prova (ficha arq-prova-casas): as casas geradas por `casa.criar` e `sobrado.criar` passam nas mesmas checagens
 * construtivas e de fluxo da casa vitrine (tools/vitrine/lib), mais `circ.passagem_indevida` do crítico e
 * `validateProject`. Os defeitos conhecidos de hoje ficam numa lista explícita por programa; nenhuma checagem é
 * afrouxada: se uma falha nova aparecer ou uma conhecida sumir, o teste reprova.
 */
import { describe, expect, it } from 'vitest';
import { createActionRegistry, type ActionContext, type JsonValue, type ProjectSnapshot } from '@hestia/action-api';
import { applyCommand, createEmptyProject, PERFIL_PADRAO, validateProject, type Command, type Project } from '@hestia/model';
import { analisarProjetoResolvido } from '@hestia/engine';
import { modelActions } from './index.ts';
import { checagensConstrutivas, type Checagem } from '../../../../../tools/vitrine/lib/construtivo.ts';
import { checagensFluxo } from '../../../../../tools/vitrine/lib/fluxos.ts';

const registry = createActionRegistry(modelActions);

interface Caso {
  id: string;
  acao: 'casa.criar' | 'sobrado.criar';
  params: Readonly<Record<string, JsonValue>>;
  desc: string;
  /** Checagens que hoje falham (defeitos do gerador registrados em docs/arquiteto/PROVA-CASAS-031.md). */
  falhasConhecidas: readonly string[];
}

const C = {
  cobertura: 'cobertura cobre o pavimento superior com beiral',
  chegada: 'chegada da escada rente à borda do furo/laje',
  vergas: 'vergas alinhadas a 2,60 m em cada pavimento (exceto rasgos de detalhe)',
  dobradica: 'portas de giro com a dobradiça junto à parede adjacente (≤ 0,30 m)',
  externas: 'portas externas de giro abrindo para fora',
  dims: 'dimensões dentro da faixa de alto padrão',
  servicoLav: 'serviço: lavanderia ligada à cozinha e com saída externa',
  gourmet: 'gourmet: cozinha ligada à varanda gourmet/deck (exterior) por portas de correr',
  corredor: 'corredor íntimo entre 0,90 e 1,20 m',
  vistaEntrada: 'da entrada não se vê porta de banho/lavabo/quarto',
  guarda:
    'GEOMETRIA REAL: guarda-corpos com a base sobre placa na cota e cada ponta aberta encostada na parede real ou em outro guarda-corpo (≤ 1 cm)',
  escadaCirc: 'íntimo: escada → circulação',
  socialEntrada: 'social: entrada → hall',
  quartoTerreo2: 'íntimo: circulação → Quarto Térreo 2 direto (só por circulação)',
  privacidade: 'íntimo: closet e banho só dentro da própria suíte (circulação → quarto → closet → banho)',
  critPass: 'crítico: circ.passagem_indevida',
} as const;

const CASOS: readonly Caso[] = [
  {
    id: 'C1',
    acao: 'casa.criar',
    params: { levelId: 'lv_0', quartos: 1, suites: 0, banheiros: 1, cozinhaIntegrada: false, lavanderia: false, telhado: false, largura: 6.2, profundidade: 7.8 },
    desc: 'casa 1q 0su 1b, cozinha separada, sem lavanderia, sem telhado, 6,2 × 7,8',
    falhasConhecidas: [C.cobertura, C.vergas, C.externas, C.dims, C.gourmet, C.vistaEntrada],
  },
  {
    id: 'C2',
    acao: 'casa.criar',
    params: { levelId: 'lv_0', quartos: 2, suites: 1, banheiros: 2, cozinhaIntegrada: true, lavanderia: true, telhado: true, largura: 14, profundidade: 10 },
    desc: 'casa 2q 1su 2b, cozinha integrada, lavanderia, telhado, 14 × 10',
    falhasConhecidas: [C.vergas, C.dobradica, C.externas, C.dims, C.servicoLav, C.gourmet, C.corredor, C.critPass],
  },
  {
    id: 'C3',
    acao: 'casa.criar',
    params: { levelId: 'lv_0', quartos: 3, suites: 2, banheiros: 3, cozinhaIntegrada: false, lavanderia: true, telhado: false },
    desc: 'casa 3q 2su 3b, cozinha separada, lavanderia, sem telhado, dimensões automáticas',
    falhasConhecidas: [C.cobertura, C.vergas, C.dobradica, C.externas, C.dims, C.servicoLav, C.gourmet],
  },
  {
    id: 'C4',
    acao: 'casa.criar',
    params: { levelId: 'lv_0', quartos: 4, suites: 3, banheiros: 4, cozinhaIntegrada: true, lavanderia: false, telhado: true, largura: 18.5, profundidade: 11.5 },
    desc: 'casa 4q 3su 4b, cozinha integrada, sem lavanderia, telhado, 18,5 × 11,5',
    falhasConhecidas: [C.vergas, C.externas, C.dims, C.gourmet, C.corredor],
  },
  {
    id: 'C5',
    acao: 'casa.criar',
    params: { levelId: 'lv_0', quartos: 3, suites: 3, banheiros: 3, cozinhaIntegrada: false, lavanderia: true, telhado: true, largura: 13.8, profundidade: 8.2 },
    desc: 'casa 3q 3su 3b, cozinha separada, lavanderia, telhado, 13,8 × 8,2',
    falhasConhecidas: [C.vergas, C.dobradica, C.externas, C.dims, C.servicoLav, C.gourmet],
  },
  {
    id: 'S1',
    acao: 'sobrado.criar',
    params: { terreoLevelId: 'lv_0', superiorLevelId: 'lv_1', quartosSuperior: 1, suites: 0, banheirosSuperior: 1, cozinhaIntegrada: false, lavabo: true, lavanderia: false, telhado: false, largura: 6.8, profundidade: 8.4 },
    desc: 'sobrado 1q 0su 1b, cozinha separada, sem lavanderia, sem telhado, 6,8 × 8,4',
    falhasConhecidas: [C.cobertura, C.chegada, C.vergas, C.externas, C.guarda, C.dims, C.escadaCirc, C.gourmet, C.corredor, C.vistaEntrada],
  },
  {
    id: 'S2',
    acao: 'sobrado.criar',
    params: { terreoLevelId: 'lv_0', superiorLevelId: 'lv_1', quartosSuperior: 2, suites: 1, banheirosSuperior: 2, cozinhaIntegrada: true, lavabo: true, lavanderia: true, telhado: true },
    desc: 'sobrado 2q 1su 2b, cozinha integrada, lavanderia, telhado, dimensões automáticas',
    falhasConhecidas: [C.chegada, C.vergas, C.dobradica, C.externas, C.guarda, C.dims, C.socialEntrada, C.gourmet],
  },
  {
    id: 'S3',
    acao: 'sobrado.criar',
    params: { terreoLevelId: 'lv_0', superiorLevelId: 'lv_1', quartosSuperior: 3, suites: 3, banheirosSuperior: 3, cozinhaIntegrada: false, lavabo: true, lavanderia: true, telhado: false, largura: 14, profundidade: 11 },
    desc: 'sobrado 3q 3su 3b, cozinha separada, lavanderia, sem telhado, 14 × 11',
    falhasConhecidas: [C.cobertura, C.chegada, C.vergas, C.dobradica, C.externas, C.guarda, C.dims, C.socialEntrada, C.gourmet, C.corredor],
  },
  {
    id: 'S4',
    acao: 'sobrado.criar',
    params: { terreoLevelId: 'lv_0', superiorLevelId: 'lv_1', quartosSuperior: 4, suites: 2, banheirosSuperior: 4, cozinhaIntegrada: true, lavabo: true, lavanderia: false, telhado: true },
    desc: 'sobrado 4q 2su 4b, cozinha integrada, sem lavanderia, telhado, dimensões automáticas',
    falhasConhecidas: [C.chegada, C.vergas, C.dobradica, C.externas, C.guarda, C.dims, C.socialEntrada, C.gourmet],
  },
  {
    id: 'S5',
    acao: 'sobrado.criar',
    params: { terreoLevelId: 'lv_0', superiorLevelId: 'lv_1', quartosTerreo: 1, quartosSuperior: 4, suites: 3, banheirosSuperior: 4, cozinhaIntegrada: false, lavabo: true, lavanderia: true, telhado: true, largura: 16, profundidade: 12 },
    desc: 'sobrado 5q (1 térreo + 4 superiores) 3su 4b, cozinha separada, lavanderia, telhado, 16 × 12',
    falhasConhecidas: [C.chegada, C.vergas, C.dobradica, C.externas, C.guarda, C.dims, C.socialEntrada, C.gourmet, C.corredor],
  },
  {
    id: 'S6',
    acao: 'sobrado.criar',
    params: { terreoLevelId: 'lv_0', superiorLevelId: 'lv_1', quartosTerreo: 2, quartosSuperior: 3, suites: 0, banheirosSuperior: 1, cozinhaIntegrada: true, lavabo: false, lavanderia: false, telhado: false },
    desc: 'sobrado 5q (2 térreos + 3 superiores) 0su 1b, cozinha integrada, sem lavanderia, sem telhado, dimensões automáticas',
    falhasConhecidas: [C.cobertura, C.chegada, C.vergas, C.dobradica, C.externas, C.guarda, C.dims, C.socialEntrada, C.quartoTerreo2, C.privacidade, C.gourmet, C.corredor],
  },
  {
    id: 'S7',
    acao: 'sobrado.criar',
    params: { terreoLevelId: 'lv_0', superiorLevelId: 'lv_1', quartosSuperior: 1, suites: 1, banheirosSuperior: 1, cozinhaIntegrada: true, lavabo: false, lavanderia: true, telhado: true, largura: 7, profundidade: 8.6 },
    desc: 'sobrado 1q 1su 1b, cozinha integrada, lavanderia, telhado, 7 × 8,6',
    falhasConhecidas: [C.chegada, C.vergas, C.dobradica, C.externas, C.guarda, C.dims, C.escadaCirc, C.gourmet, C.corredor],
  },
];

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
    }, 60_000);
  }
});
