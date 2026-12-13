import { describe, expect, it } from 'vitest';
import { toolLabel } from '../../editor/i18n.ts';
import { ACTIONS } from './actions/index.ts';
import { allCommands } from './commandSearch.ts';
import { txt, type RibbonItem, type RibbonTab } from './model.ts';
import { TABS } from './tabs.ts';

/*
 * Ficha de UX da aba Sistemas (0.2.9): o uso diário fica na ferramenta grande e nas pilhas de até três botões
 * pequenos ao lado (o mesmo padrão de Construir, na aba Arquitetura). O menu dividido guarda só variantes raras.
 * Nenhum botão pode sumir da aba nem da busca de comandos.
 */

const aba = (id: string): RibbonTab => {
  const t = TABS.find((x) => x.id === id);
  if (!t) throw new Error(`aba ausente: ${id}`);
  return t;
};

const itensDaAba = (): RibbonItem[] => aba('sistemas').panels.flatMap((p) => p.items);
// premissa atualizada: liberado pelo dono 12/12 — as ferramentas de análise foram para a aba Analisar; as diárias e a contagem valem para Sistemas + Analisar.
const itensSistemasEAnalisar = (): RibbonItem[] => [...itensDaAba(), ...aba('analisar').panels.flatMap((p) => p.items)];

/** Todas as folhas, contando o principal e o menu dos splits. */
const folhas = (items: readonly RibbonItem[]): RibbonItem[] =>
  items.flatMap((it) => (it.kind === 'stack' ? folhas(it.items) : it.kind === 'split' ? [it.main, ...folhas(it.menu)] : [it]));

/** Só o que fica dentro de menus de split (o que está escondido atrás do ▾). */
const emMenu = (items: readonly RibbonItem[]): RibbonItem[] =>
  items.flatMap((it) => (it.kind === 'stack' ? emMenu(it.items) : it.kind === 'split' ? folhas(it.menu) : []));

/** O que fica visível sem abrir menu: a ferramenta grande e as pilhas ao lado, com o principal dos splits. */
const foraDeMenu = (items: readonly RibbonItem[]): RibbonItem[] =>
  items.flatMap((it) => (it.kind === 'stack' ? foraDeMenu(it.items) : it.kind === 'split' ? foraDeMenu([it.main]) : [it]));

const idDe = (it: RibbonItem): string | null =>
  it.kind === 'tool' ? `tool:${it.tool}` : it.kind === 'action' ? `act:${it.action}` : null;

const rotuloDe = (it: RibbonItem): string | null => {
  if (it.kind === 'tool') return it.label ? txt(it.label, 'pt') : toolLabel(it.tool, 'pt');
  if (it.kind === 'action') return txt(it.label ?? ACTIONS[it.action].label, 'pt');
  if (it.kind === 'soon' || it.kind === 'option') return txt(it.label, 'pt');
  return null;
};

/** Ferramentas de uso diário do MEP que o dono cobrou fora dos menus "Mais". */
const DIARIAS = [
  { id: 'tool:tubo', rotulo: 'Tubo' },
  { id: 'tool:eletroduto', rotulo: 'Eletroduto' },
  { id: 'act:pontoTomada', rotulo: 'Ponto elétrico' },
  { id: 'act:aparelhoSanitario', rotulo: 'Aparelho sanitário' },
  { id: 'tool:ligar', rotulo: 'Ligar' },
  { id: 'act:pontoQuadro', rotulo: 'Quadro' },
  { id: 'act:circuitos', rotulo: 'Circuitos' },
  { id: 'act:incExtintorPqs6', rotulo: 'Extintor' },
  { id: 'act:incHidranteAbrigo', rotulo: 'Hidrante' },
  { id: 'act:verificarRede', rotulo: 'Verificar rede' },
  { id: 'act:pecasDoTipo', rotulo: 'Peças do tipo' },
  { id: 'act:notasProjeto', rotulo: 'Notas' },
] as const;

describe('aba Sistemas: agrupamento MEP (0.2.9)', () => {
  it('nenhuma ferramenta diária fica dentro de menu split', () => {
    const escondidos = new Set(emMenu(itensDaAba()).map(idDe).filter(Boolean));
    for (const d of DIARIAS) expect(escondidos.has(d.id), d.rotulo).toBe(false);
  });

  it('"Ligar todas as portas" não é escondida em menu (o botão vive em Propriedades)', () => {
    const rotulos = emMenu(itensDaAba()).map(rotuloDe).filter((r): r is string => r !== null);
    expect(rotulos.filter((r) => r.includes('Ligar todas'))).toEqual([]);
  });

  it('todas as ferramentas diárias continuam na aba, visíveis sem abrir menu', () => {
    const visiveis = new Set(foraDeMenu(itensSistemasEAnalisar()).map(idDe).filter(Boolean));
    for (const d of DIARIAS) expect(visiveis.has(d.id), d.rotulo).toBe(true);
    // O menu do ponto elétrico continua existindo, mas o botão principal (Ponto elétrico) é a tomada.
    expect(visiveis.has('act:pontoTomada')).toBe(true);
  });

  it('a contagem total de ferramentas da aba não diminui', () => {
    const chaves = new Set(folhas(itensSistemasEAnalisar()).map((it) => {
      const id = idDe(it);
      if (id) return id;
      if (it.kind === 'soon') return `soon:${txt(it.label, 'pt')}`;
      if (it.kind === 'plantasDisciplina') return 'plantasDisciplina';
      return null;
    }).filter((x): x is string => x !== null));
    // Valor literal do inventário (Sistemas + Analisar): 73 chaves únicas (Tubo/Ligar/Notas repetidos entre painéis contam uma vez).
    expect(chaves.size).toBeGreaterThanOrEqual(73);
  });

  it('a busca de comandos continua achando as ferramentas diárias', () => {
    const comandos = new Set(allCommands('pt').map((c) => c.id));
    for (const d of DIARIAS) expect(comandos.has(d.id), d.rotulo).toBe(true);
  });

  it('Hidráulica, Elétrico e Incêndio usam ferramenta grande + pilha ao lado', () => {
    for (const id of ['sis-hidraulica', 'sis-eletrico', 'sis-incendio']) {
      const painel = aba('sistemas').panels.find((p) => p.id === id);
      expect(painel, id).toBeDefined();
      const primeiro = painel!.items[0];
      const tamanho = primeiro && 'size' in primeiro ? primeiro.size : null;
      expect(tamanho, id).toBe('large');
      expect(painel!.items.some((it) => it.kind === 'stack'), id).toBe(true);
    }
  });
});
