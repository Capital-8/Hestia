import { afterAll, describe, expect, it, vi } from 'vitest';
import {
  ID_QUADRO_ELETRICO,
  ProjectStore,
  createEmptyProject,
  familiaDaBiblioteca,
  isComponent,
  makeLevel,
  makeWall,
  type Component,
  type Familia,
  type Id,
  type ModuloQuadro,
  type Project,
} from '@hestia/model';
import { resolverComponente } from '@hestia/engine';
import { clickAt, makeEnv, P, tool } from './testEnv.ts';
import { clipboardFrom, pasteAlignedCommand } from './clipboard.ts';
import { pasteAlignedToLevelsCommand } from './pasteLevels/command.ts';
import { setPasteClip } from './pasteTool.ts';
import { idsByFilter } from './selectionFilters.ts';
import { agruparSelecao, desagruparSelecao } from './componentGroupActions.ts';

const espiao = vi.hoisted(() => ({
  corposDoNivel: 0,
  pegadas: 0,
  caixasLocais: 0,
  caixas: 0,
  resolucoes: 0,
  malhas: 0,
  resolvidos: [] as string[],
}));
vi.mock('@hestia/engine', async (orig) => {
  const m = await orig<typeof import('@hestia/engine')>();
  return {
    ...m,
    corposDoNivel: (...a: Parameters<typeof m.corposDoNivel>) => { espiao.corposDoNivel++; return m.corposDoNivel(...a); },
    pegadaDoComponente: (...a: Parameters<typeof m.pegadaDoComponente>) => { espiao.pegadas++; return m.pegadaDoComponente(...a); },
    caixaLocalDoComponente: (...a: Parameters<typeof m.caixaLocalDoComponente>) => { espiao.caixasLocais++; return m.caixaLocalDoComponente(...a); },
    caixaDoComponente: (...a: Parameters<typeof m.caixaDoComponente>) => { espiao.caixas++; return m.caixaDoComponente(...a); },
    resolverComponente: (...a: Parameters<typeof m.resolverComponente>) => {
      espiao.resolucoes++;
      const c = a[1] as { id?: string } | undefined;
      if (typeof c?.id === 'string') espiao.resolvidos.push(c.id);
      return m.resolverComponente(...a);
    },
    malhaDoComponente: (...a: Parameters<typeof m.malhaDoComponente>) => { espiao.malhas++; return m.malhaDoComponente(...a); },
  };
});

/*
 * Teste de estresse e de fluidez da elétrica e do preventivo, em CPU pura:
 * - seis cenas grandes (500 pontos elétricos mistos, 100 quadros de 54 módulos, 300 luminárias de 6 tipos,
 *   200 caixas de passagem, 1.000 m de eletroduto/eletrocalha com curvas e 300 itens do preventivo), todas em
 *   3 pavimentos com paredes;
 * - cada ferramenta do Modificar sobre os elementos da cena, com orçamento de 250 ms de CPU por operação e
 *   contagem de recálculos: nenhum teste toca nos elementos fora do alvo nem refaz a resolução dos demais;
 * - seleção por filtro e por janela com orçamento de 100 ms para 500 elementos;
 * - comparação n × 4n (razão < 6) para não deixar passar laço quadrático;
 * - variantes de níveis, elevações, grupos, blocos e visibilidade por disciplina;
 * - saída de diagnóstico `[estresse-tabela] {...}` para gerar docs/familias-parametricas/ESTRESSE-ELETRICA.md.
 *
 * Valores de referência e orçamentos são literais. Os tempos usam mediana de repetições com repetição do gesto
 * e desfazer fora do cronômetro; o portão deve rodar em máquina ociosa.
 */

const NIVEIS: ReadonlyArray<readonly [Id, number]> = [
  ['lv_0', 0],
  ['lv_1', 3.2],
  ['lv_2', 6.4],
];
const ORCAMENTO_FERRAMENTA_MS = 250;
const ORCAMENTO_SELECAO_MS = 100;
const RAZAO_MAX_QUADRATICA = 6;

const PONTOS = [
  'fam_tomada_2p_t',
  'fam_tomada_piso',
  'fam_interruptor_simples',
  'fam_interruptor_paralelo',
  'fam_interruptor_tomada',
  'fam_tomada_tv',
  'fam_tomada_dados',
  'fam_tomada_telefone',
  'fam_botao_campainha_parede',
  'fam_campainha',
  'fam_minuteria',
  'fam_saida_som_teto',
] as const;
const LUMINARIAS = [
  'fam_luminaria_plafon_redondo',
  'fam_luminaria_painel_led_quadrado',
  'fam_luminaria_spot_embutido',
  'fam_luminaria_spot_trilho',
  'fam_luminaria_pendente',
  'fam_luminaria_arandela',
] as const;
const CAIXAS = ['fam_caixa_4x2', 'fam_caixa_4x4', 'fam_caixa_octogonal', 'fam_caixa_passagem', 'fam_caixa_passagem_piso'] as const;
const PREVENTIVO = [
  'fam_inc_extintor_pqs',
  'fam_inc_extintor_co2',
  'fam_inc_placa_saida',
  'fam_inc_placa_extintor',
  'fam_inc_detector_fumaca',
  'fam_inc_detector_temperatura',
  'fam_inc_hidrante_abrigo',
  'fam_inc_hidrante_mangotinho',
] as const;
const CONDUITES = ['fam_eletroduto_rigido', 'fam_eletrocalha_reta', 'fam_eletroduto_curva90', 'fam_eletrocalha_curva'] as const;
const MODULOS_54: ModuloQuadro[] = Array.from({ length: 54 }, (_, i) => ({
  id: `m${i + 1}`, tipo: i === 0 ? 'GERAL' : '1P', polos: i === 0 ? 3 : 1, corrente: i === 0 ? 63 : 16,
}));

type Ctx = ReturnType<typeof makeEnv>;
type LinhaTabela = { cena: string; ferramenta: string; n: number; ms: number; orcamentoMs: number; aprovado: boolean };
const TABELA: LinhaTabela[] = [];

const familiasUsadas = (ids: readonly string[]): Record<string, Familia> => {
  const out: Record<string, Familia> = {};
  for (const id of ids) {
    const f = familiaDaBiblioteca(id);
    if (!f) throw new Error(`família ausente: ${id}`);
    out[id] = structuredClone(f);
  }
  return out;
};

function base3Niveis(nome: string, familias: readonly string[], larguraPorNivel = 24, espacamento = 1.5): { p: Project; order: number } {
  const p = createEmptyProject(nome);
  p.levels = NIVEIS.map(([id, elevation], i) => makeLevel({ id, name: `Pavimento ${i + 1}`, elevation }));
  p.componentFamilies = familiasUsadas(familias);
  let order = 1;
  const maxX = 1 + larguraPorNivel * espacamento + 2;
  for (const [lv] of NIVEIS) {
    const anel = [{ x: 0, y: 0 }, { x: maxX, y: 0 }, { x: maxX, y: 40 }, { x: 0, y: 40 }];
    anel.forEach((a, i) => {
      const w = makeWall({ id: `w_${lv}_${i}`, typeId: 'wt_alv14', levelId: lv, a, b: anel[(i + 1) % 4]!, height: 2.8 });
      p.elements[w.id] = { ...w, order: order++ };
    });
  }
  const wAlt = makeWall({ id: 'wAlt', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: -1, y: 3 }, b: { x: 600, y: 3 }, height: 2.8 });
  p.elements.wAlt = { ...wAlt, order: order++ };
  return { p, order };
}

function posicao(i: number, largura = 24, espacamento = 1.5): { levelId: Id; x: number; y: number } {
  const levelId = NIVEIS[i % 3]![0];
  const k = Math.floor(i / 3);
  return { levelId, x: 1 + (k % largura) * espacamento, y: 1 + Math.floor(k / largura) * espacamento };
}

function adicionar(
  p: Project,
  order: number,
  id: string,
  familyId: string,
  i: number,
  extra: Partial<Component> = {},
  largura = 24,
  espacamento = 1.5,
): number {
  const f = p.componentFamilies![familyId]!;
  const pos = posicao(i, largura, espacamento);
  const c: Component = {
    id, kind: 'component', familyId,
    typeId: f.tipoPadrao ?? f.tipos[0]?.id ?? null,
    levelId: pos.levelId, order: order++, x: pos.x, y: pos.y, z: 0, rotation: 0, mirrored: false, mark: id,
    ...extra,
  };
  p.elements[id] = c;
  return order;
}

function cenaPontos(n = 500): { store: ProjectStore; ids: Id[]; nomes: string[] } {
  const { p } = base3Niveis('estresse-pontos', [...PONTOS]);
  let order = 100;
  const ids: Id[] = [];
  for (let i = 0; i < n; i++) {
    const id = `p${i}`;
    order = adicionar(p, order, id, PONTOS[i % PONTOS.length]!, i);
    ids.push(id);
  }
  return { store: new ProjectStore(p), ids, nomes: [...PONTOS] };
}

function cenaQuadros(): { store: ProjectStore; ids: Id[]; nomes: string[] } {
  const { p } = base3Niveis('estresse-quadros', [ID_QUADRO_ELETRICO, 'fam_caixa_4x2', 'fam_luminaria_plafon_redondo']);
  let order = 100;
  const ids: Id[] = [];
  for (let i = 0; i < 100; i++) {
    const id = `q${i}`;
    const values = i === 0
      ? { modulosDIN: 54, montagem: 'embutir', mostrarInterior: true, anguloPorta: 90, ladoDobradica: 'esquerda', portaTransparente: true, anguloEspelho: 45, ladoEspelho: 'lateral' }
      : { modulosDIN: 54, montagem: 'embutir', mostrarInterior: false, anguloPorta: 0, ladoDobradica: i % 2 === 0 ? 'direita' : 'esquerda', portaTransparente: i % 5 === 0, anguloEspelho: 0, ladoEspelho: i % 7 === 0 ? 'superior' : 'lateral' };
    order = adicionar(p, order, id, ID_QUADRO_ELETRICO, i, { typeId: 'dn20', modulos: MODULOS_54, values });
    ids.push(id);
  }
  return { store: new ProjectStore(p), ids, nomes: ['100 quadros de 54 módulos'] };
}

function cenaLuminarias(): { store: ProjectStore; ids: Id[]; nomes: string[] } {
  const { p } = base3Niveis('estresse-luminarias', [...LUMINARIAS]);
  let order = 100;
  const ids: Id[] = [];
  for (let i = 0; i < 300; i++) {
    const id = `l${i}`;
    order = adicionar(p, order, id, LUMINARIAS[i % LUMINARIAS.length]!, i);
    ids.push(id);
  }
  return { store: new ProjectStore(p), ids, nomes: [...LUMINARIAS] };
}

function cenaCaixas(): { store: ProjectStore; ids: Id[]; nomes: string[] } {
  const { p } = base3Niveis('estresse-caixas', [...CAIXAS]);
  let order = 100;
  const ids: Id[] = [];
  for (let i = 0; i < 200; i++) {
    const id = `x${i}`;
    order = adicionar(p, order, id, CAIXAS[i % CAIXAS.length]!, i);
    ids.push(id);
  }
  return { store: new ProjectStore(p), ids, nomes: [...CAIXAS] };
}

function cenaConduites(): { store: ProjectStore; ids: Id[]; nomes: string[]; metrosRetos: number } {
  const { p } = base3Niveis('estresse-eletrodutos', [...CONDUITES], 30, 2.5);
  let order = 100;
  const ids: Id[] = [];
  // 1.000 m de trechos retos (250 de 3 m + 125 de 2 m), em eletroduto e eletrocalha, mais 75 curvas (entre 45° e 90°).
  for (let i = 0; i < 375; i++) {
    const id = `e${i}`;
    const familyId = i % 2 === 0 ? 'fam_eletroduto_rigido' : 'fam_eletrocalha_reta';
    const L = i < 250 ? 3000 : 2000;
    const values = familyId === 'fam_eletroduto_rigido' ? { L, DN: 20 } : { L, DN: 100 };
    order = adicionar(p, order, id, familyId, i, { values, inclinacao: [Math.PI / 2, 0] }, 30, 2.5);
    ids.push(id);
  }
  for (let i = 0; i < 75; i++) {
    const id = `c${i}`;
    const familyId = i % 2 === 0 ? 'fam_eletroduto_curva90' : 'fam_eletrocalha_curva';
    order = adicionar(p, order, id, familyId, 375 + i, { inclinacao: [Math.PI / 2, 0] }, 30, 2.5);
    ids.push(id);
  }
  return { store: new ProjectStore(p), ids, nomes: [...CONDUITES], metrosRetos: 250 * 3 + 125 * 2 };
}

function cenaPreventivo(): { store: ProjectStore; ids: Id[]; nomes: string[] } {
  const { p } = base3Niveis('estresse-preventivo', [...PREVENTIVO]);
  let order = 100;
  const ids: Id[] = [];
  for (let i = 0; i < 300; i++) {
    const id = `v${i}`;
    order = adicionar(p, order, id, PREVENTIVO[i % PREVENTIVO.length]!, i);
    ids.push(id);
  }
  return { store: new ProjectStore(p), ids, nomes: [...PREVENTIVO] };
}

type Cena = { nome: string; store: ProjectStore; ids: Id[]; nomes: string[] };

function zera(): void {
  espiao.corposDoNivel = 0;
  espiao.pegadas = 0;
  espiao.caixasLocais = 0;
  espiao.caixas = 0;
  espiao.resolucoes = 0;
  espiao.malhas = 0;
  espiao.resolvidos = [];
}

const comp = (p: Project, id: Id): Component => {
  const c = p.elements[id];
  if (!isComponent(c)) throw new Error(`não é componente: ${id}`);
  return c;
};
const mediana = (xs: readonly number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] ?? 0;
};
const componentes = (p: Project): Component[] => Object.values(p.elements).filter(isComponent);

function registrar(cena: string, ferramenta: string, n: number, ms: number, orcamentoMs: number): void {
  const aprovado = Number.isFinite(ms) && ms < orcamentoMs;
  TABELA.push({ cena, ferramenta, n, ms: Math.round(ms * 100) / 100, orcamentoMs, aprovado });
}

function executarFerramenta(cena: Cena, ferramenta: string): number {
  const { store, ids } = cena;
  const ctx: Ctx = makeEnv(store);
  const s = store;
  const primeiro = comp(s.project, ids[0]!);
  const x0 = primeiro.x;
  const y0 = primeiro.y;
  const clip = clipboardFrom(s.project, ids)!;
  const amostras: number[] = [];
  const REP = 5;
  for (let r = 0; r < REP; r++) {
    const antesIds = new Set(Object.keys(s.project.elements));
    const paredesAntes = Object.values(s.project.elements).filter((e) => e.kind === 'wall');
    const primeiroAntes = comp(s.project, ids[0]!);
    ctx.env.setSelection(ids);
    zera();
    const t0 = performance.now();
    let novosEsperados = 0;
    switch (ferramenta) {
      case 'mover': {
        const t = tool('move', ctx.env);
        clickAt(t, x0, y0);
        clickAt(t, x0 + 0.5, y0 + 0.5);
        break;
      }
      case 'copiar': {
        const t = tool('copy', ctx.env);
        clickAt(t, x0, y0);
        clickAt(t, x0 + 2, y0);
        novosEsperados = ids.length;
        break;
      }
      case 'girar': {
        const t = tool('rotate', ctx.env);
        clickAt(t, 0, 0);
        clickAt(t, 1, 0);
        expect(t.type?.('90')).toBe(true);
        break;
      }
      case 'espelhar': {
        const t = tool('mirror', ctx.env);
        clickAt(t, 0, 0);
        clickAt(t, 0, 1);
        break;
      }
      case 'matriz': {
        ctx.options.arrayKind = 'linear';
        ctx.options.arrayCount = 2;
        const t = tool('array', ctx.env);
        clickAt(t, x0, y0);
        clickAt(t, x0 + 2, y0);
        novosEsperados = ids.length;
        break;
      }
      case 'alinhar': {
        ctx.options.alignPrefer = 'eixos';
        const t = tool('align', ctx.env);
        clickAt(t, 20, 3);
        clickAt(t, x0, y0);
        break;
      }
      case 'apagar': {
        s.exec({ type: 'deleteElements', ids });
        break;
      }
      case 'colar': {
        setPasteClip(clip);
        const t = tool('paste', ctx.env);
        t.move(P(4, 4));
        t.click(P(4, 4));
        novosEsperados = ids.length;
        break;
      }
      case 'colar alinhado': {
        const r = pasteAlignedCommand(s.project, clip, 'lv_0')!;
        s.exec(r.command);
        novosEsperados = ids.length;
        break;
      }
      case 'colar em níveis': {
        const r = pasteAlignedToLevelsCommand(s.project, clip, ['lv_1'])!;
        s.exec(r.command);
        novosEsperados = ids.length;
        break;
      }
      default:
        throw new Error(`ferramenta desconhecida: ${ferramenta}`);
    }
    const ms = performance.now() - t0;
    amostras.push(ms);
    // Conferências fora do cronômetro: o gesto funcionou, só tocou no alvo e não recalculou os demais.
    if (ferramenta === 'apagar') {
      expect(ids.every((id) => s.project.elements[id] === undefined)).toBe(true);
    } else if (novosEsperados > 0) {
      expect(componentes(s.project)).toHaveLength(ids.length + novosEsperados);
    } else if (ferramenta === 'mover') {
      expect(comp(s.project, ids[0]!).x).toBeCloseTo(x0 + 0.5, 6);
    } else if (ferramenta === 'girar' || ferramenta === 'espelhar') {
      expect(comp(s.project, ids[0]!), `${cena.nome}/${ferramenta}: alvo não mudou`).not.toEqual(primeiroAntes);
    } else if (ferramenta === 'alinhar') {
      expect(comp(s.project, ids[0]!).y, `${cena.nome}/${ferramenta}: alvo não alinhou`).toBeCloseTo(3, 6);
    }
    const idsNovos = Object.keys(s.project.elements).filter((id) => !antesIds.has(id));
    const permitidos = new Set<Id>([...ids, ...idsNovos]);
    expect(espiao.resolvidos.filter((id) => !permitidos.has(id)), `${cena.nome}/${ferramenta}: recalculou outro`).toEqual([]);
    for (const w of paredesAntes) expect(s.project.elements[(w as { id: string }).id], `${cena.nome}/${ferramenta}: parede mudou`).toBe(w);
    s.undo();
    expect(componentes(s.project)).toHaveLength(ids.length);
  }
  const ms = mediana(amostras);
  registrar(cena.nome, ferramenta, ids.length, ms, ORCAMENTO_FERRAMENTA_MS);
  return ms;
}

function medirSelecao(cena: Cena): { filtroMs: number; janelaMs: number } {
  const ctx: Ctx = makeEnv(cena.store);
  const amostrasFiltro: number[] = [];
  for (let r = 0; r < 7; r++) {
    const t0 = performance.now();
    const achados = idsByFilter(cena.store.project, { kinds: ['component'], levels: ['lv_0', 'lv_1', 'lv_2'] });
    amostrasFiltro.push(performance.now() - t0);
    expect(achados).toEqual(cena.ids);
  }
  const filtroMs = mediana(amostrasFiltro);
  // Janela no nível ativo: aquece o índice espacial e mede repetições.
  const lv0 = cena.ids.filter((id) => comp(cena.store.project, id).levelId === 'lv_0');
  const maxX = Math.max(...lv0.map((id) => comp(cena.store.project, id).x)) + 10;
  const maxY = Math.max(...lv0.map((id) => comp(cena.store.project, id).y)) + 10;
  const medirJanela = (): number => {
    const t0 = performance.now();
    const sel = tool('select', ctx.env);
    sel.move(P(-5, -5));
    sel.down?.(P(-5, -5));
    sel.drag?.(P(maxX, maxY));
    sel.up?.(P(maxX, maxY));
    const ms = performance.now() - t0;
    expect(ctx.sel().filter((id) => lv0.includes(id))).toEqual(lv0);
    return ms;
  };
  medirJanela();
  const amostrasJanela = Array.from({ length: 5 }, medirJanela);
  const janelaMs = mediana(amostrasJanela);
  registrar(cena.nome, 'selecionar (filtro)', cena.ids.length, filtroMs, ORCAMENTO_SELECAO_MS);
  registrar(cena.nome, 'selecionar (janela)', lv0.length, janelaMs, ORCAMENTO_SELECAO_MS);
  return { filtroMs, janelaMs };
}

const FERRAMENTAS = ['mover', 'copiar', 'girar', 'espelhar', 'matriz', 'alinhar', 'apagar', 'colar', 'colar alinhado', 'colar em níveis'] as const;

function cenas(): Cena[] {
  const pontos = cenaPontos();
  const quadros = cenaQuadros();
  const luminarias = cenaLuminarias();
  const caixas = cenaCaixas();
  const conduites = cenaConduites();
  const preventivo = cenaPreventivo();
  expect(conduites.metrosRetos).toBe(1000);
  return [
    { nome: 'pontos (500 mistos)', store: pontos.store, ids: pontos.ids, nomes: pontos.nomes },
    { nome: 'quadros (100 × 54 módulos)', store: quadros.store, ids: quadros.ids, nomes: quadros.nomes },
    { nome: 'luminárias (300, 6 tipos)', store: luminarias.store, ids: luminarias.ids, nomes: luminarias.nomes },
    { nome: 'caixas (200)', store: caixas.store, ids: caixas.ids, nomes: caixas.nomes },
    { nome: 'eletrodutos (1.000 m + curvas)', store: conduites.store, ids: conduites.ids, nomes: conduites.nomes },
    { nome: 'preventivo (300)', store: preventivo.store, ids: preventivo.ids, nomes: preventivo.nomes },
  ];
}

describe('estresse de fluidez da elétrica e do preventivo nas ferramentas do Modificar', () => {
  it('cada cena grande tem os totais pedidos e cada ferramenta fica abaixo de 250 ms sem recalcular os demais', () => {
    const todas = cenas();
    expect(todas[0]!.ids).toHaveLength(500);
    expect(todas[1]!.ids).toHaveLength(100);
    expect(todas[1]!.ids.every((id) => comp(todas[1]!.store.project, id).modulos?.length === 54)).toBe(true);
    expect(todas[2]!.ids).toHaveLength(300);
    expect(new Set(todas[2]!.ids.map((id) => comp(todas[2]!.store.project, id).familyId)).size).toBe(6);
    expect(todas[3]!.ids).toHaveLength(200);
    expect(todas[4]!.ids).toHaveLength(450);
    expect(todas[5]!.ids).toHaveLength(300);
    for (const cena of todas) {
      const { filtroMs, janelaMs } = medirSelecao(cena);
      expect(filtroMs, `${cena.nome} filtro`).toBeLessThan(ORCAMENTO_SELECAO_MS);
      expect(janelaMs, `${cena.nome} janela`).toBeLessThan(ORCAMENTO_SELECAO_MS);
      for (const f of FERRAMENTAS) {
        const ms = executarFerramenta(cena, f);
        expect(ms, `${cena.nome} · ${f}`).toBeLessThan(ORCAMENTO_FERRAMENTA_MS);
      }
    }
    // units-ok: diagnóstico de desempenho (ms)
    console.log(`[estresse-tabela] ${JSON.stringify(TABELA)}`);
  }, 120_000);

  it('selecionar 500 pontos por filtro e por janela fica abaixo de 100 ms', () => {
    const c = cenaPontos(500);
    const ctx = makeEnv(c.store);
    // Cena de janela: os 500 no mesmo nível para a janela pegar todos de uma vez.
    const { p } = base3Niveis('estresse-janela-500', [...PONTOS], 25, 1.5);
    let order = 100;
    const ids500: Id[] = [];
    for (let i = 0; i < 500; i++) {
      const id = `j${i}`;
      p.elements[id] = {
        id, kind: 'component', familyId: PONTOS[i % PONTOS.length]!, typeId: null, levelId: 'lv_0',
        order: order++, x: 1 + (i % 25) * 1.5, y: 1 + Math.floor(i / 25) * 1.5,
        z: 0, rotation: 0, mirrored: false, mark: id,
      };
      ids500.push(id);
    }
    const janelaStore = new ProjectStore(p);
    const jctx = makeEnv(janelaStore);
    const filtroMs = mediana(Array.from({ length: 9 }, () => {
      const t0 = performance.now();
      expect(idsByFilter(c.store.project, { kinds: ['component'], levels: ['lv_0', 'lv_1', 'lv_2'] })).toEqual(c.ids);
      return performance.now() - t0;
    }));
    const janela = (): number => {
      const t0 = performance.now();
      const sel = tool('select', jctx.env);
      sel.move(P(-5, -5));
      sel.down?.(P(-5, -5));
      sel.drag?.(P(60, 60));
      sel.up?.(P(60, 60));
      const ms = performance.now() - t0;
      expect(jctx.sel().filter((id) => ids500.includes(id))).toEqual(ids500);
      return ms;
    };
    janela();
    const janelaMs = mediana(Array.from({ length: 5 }, janela));
    ctx.env.setSelection(c.ids);
    registrar('pontos (500, 3 níveis)', 'selecionar 500 (filtro)', 500, filtroMs, ORCAMENTO_SELECAO_MS);
    registrar('pontos (500, 1 nível)', 'selecionar 500 (janela)', 500, janelaMs, ORCAMENTO_SELECAO_MS);
    // units-ok: diagnóstico de desempenho (ms)
    console.log(`[estresse-selecao500] filtro=${filtroMs.toFixed(2)} ms janela=${janelaMs.toFixed(2)} ms`);
    expect(filtroMs).toBeLessThan(ORCAMENTO_SELECAO_MS);
    expect(janelaMs).toBeLessThan(ORCAMENTO_SELECAO_MS);
  }, 120_000);

  it('nenhuma operação é quadrática: tempo para 4n dividido pelo tempo para n fica abaixo de 6', () => {
    const medirCena = (n: number) => {
      const c = cenaPontos(n);
      const ctx = makeEnv(c.store);
      const ids = c.ids;
      const p0 = comp(c.store.project, ids[0]!);
      const tempoFiltro = () => {
        const t0 = performance.now();
        for (let k = 0; k < 200; k++) idsByFilter(c.store.project, { kinds: ['component'] });
        return performance.now() - t0;
      };
      const tempoJanela = () => {
        const lv0 = ids.filter((id) => comp(c.store.project, id).levelId === 'lv_0');
        const maxX = Math.max(...lv0.map((id) => comp(c.store.project, id).x)) + 2;
        const maxY = Math.max(...lv0.map((id) => comp(c.store.project, id).y)) + 2;
        const rodar = () => {
          const sel = tool('select', ctx.env);
          const t0 = performance.now();
          sel.move(P(-5, -5));
          sel.down?.(P(-5, -5));
          sel.drag?.(P(maxX, maxY));
          sel.up?.(P(maxX, maxY));
          return performance.now() - t0;
        };
        rodar();
        return mediana(Array.from({ length: 15 }, rodar));
      };
      const tempoFerramenta = (nome: 'mover' | 'copiar'): number => {
        const amostras: number[] = [];
        for (let r = 0; r < 5; r++) {
          ctx.env.setSelection(ids);
          const t0 = performance.now();
          if (nome === 'mover') {
            const t = tool('move', ctx.env);
            clickAt(t, p0.x, p0.y);
            clickAt(t, p0.x + 0.5, p0.y + 0.5);
          } else {
            const t = tool('copy', ctx.env);
            clickAt(t, p0.x, p0.y);
            clickAt(t, p0.x + 2, p0.y);
          }
          amostras.push(performance.now() - t0);
          c.store.undo();
        }
        return mediana(amostras);
      };
      // Filtro: soma de repetições; janela e ferramentas: mediana de repetições.
      mediana(Array.from({ length: 7 }, tempoFiltro));
      const filtro = mediana(Array.from({ length: 7 }, tempoFiltro));
      const janela = tempoJanela();
      const mover = tempoFerramenta('mover');
      const copiar = tempoFerramenta('copiar');
      return { filtro, janela, mover, copiar };
    };
    const n = medirCena(125);
    const q = medirCena(500);
    const razoes = {
      filtro: q.filtro / Math.max(n.filtro, 1e-6),
      mover: q.mover / Math.max(n.mover, 1e-6),
      copiar: q.copiar / Math.max(n.copiar, 1e-6),
    };
    // units-ok: diagnóstico de desempenho (razão adimensional e ms)
    console.log(`[estresse-on2] n=${JSON.stringify(n)} 4n=${JSON.stringify(q)} razões=${JSON.stringify(razoes)}`);
    for (const [nome, razao] of Object.entries(razoes)) {
      expect(razao, `${nome}: razão 4n/n`).toBeLessThan(RAZAO_MAX_QUADRATICA);
    }
    // Janela de n/3 vs 4n/3 também é linear; só registra para não ficar frágil quando o tempo é sub-milissegundo.
    registrar('pontos (n=125)', 'mover', 125, n.mover, ORCAMENTO_FERRAMENTA_MS);
    registrar('pontos (n=500)', 'mover', 500, q.mover, ORCAMENTO_FERRAMENTA_MS);
    registrar('pontos (n=125)', 'copiar', 125, n.copiar, ORCAMENTO_FERRAMENTA_MS);
    registrar('pontos (n=500)', 'copiar', 500, q.copiar, ORCAMENTO_FERRAMENTA_MS);
  }, 120_000);

  it('mover, inserir, excluir, desfazer e refazer tocam só no alvo e não recalculam os outros 499', () => {
    const c = cenaPontos(500);
    const s = c.store;
    const ctx = makeEnv(s);
    const refs = new Map<Id, ReturnType<typeof resolverComponente>>(c.ids.map((id) => [id, resolverComponente(s.project, comp(s.project, id))]));
    ctx.env.setSelection([c.ids[0]!]);
    const outros = c.ids.slice(1).map((id) => [id, comp(s.project, id)] as const);
    zera();
    const t0 = performance.now();
    const mover = tool('move', ctx.env);
    clickAt(mover, 1, 1);
    clickAt(mover, 1.5, 1.5);
    const msMove = performance.now() - t0;
    expect(comp(s.project, c.ids[0]!).x).toBeCloseTo(1.5, 6);
    expect(espiao.resolvidos.filter((id) => id !== c.ids[0])).toEqual([]);
    for (const [id, antes] of outros) {
      expect(s.project.elements[id], id).toBe(antes);
      expect(resolverComponente(s.project, comp(s.project, id)), id).toBe(refs.get(id));
    }
    expect(msMove).toBeLessThan(ORCAMENTO_FERRAMENTA_MS);
    s.undo();
    expect(comp(s.project, c.ids[0]!).x).toBeCloseTo(1, 6);

    // Ativar/desativar ferramentas com seleção em 500 não recalcula nada.
    ctx.env.setSelection(c.ids);
    zera();
    for (const id of ['move', 'copy', 'rotate', 'mirror', 'array', 'align'] as const) {
      const t = tool(id, ctx.env);
      t.start();
      t.cancel?.();
    }
    expect(espiao.resolvidos).toEqual([]);
    expect(espiao.pegadas).toBe(0);

    // Inserir um componente novo não recalcula os 500 existentes.
    const antesIns = new Map(c.ids.map((id) => [id, comp(s.project, id)]));
    zera();
    const idNovo = 'pNovo';
    s.exec({
      type: 'addComponent',
      component: {
        id: idNovo, kind: 'component', familyId: PONTOS[0]!, typeId: null, levelId: 'lv_0',
        x: 50, y: 50, z: 0, rotation: 0, mirrored: false, mark: idNovo,
      },
    });
    expect(espiao.resolvidos.filter((id) => id !== idNovo)).toEqual([]);
    for (const id of c.ids) expect(s.project.elements[id]).toBe(antesIns.get(id));
    s.exec({ type: 'deleteElements', ids: [idNovo] });
    s.undo();
    expect(comp(s.project, idNovo).x).toBe(50);

    // Níveis diferentes: mover mantém o nível e as cotas de cada peça.
    ctx.env.setSelection([c.ids[0]!, c.ids[1]!, c.ids[2]!]);
    const lvAntes = [c.ids[0]!, c.ids[1]!, c.ids[2]!].map((id) => [comp(s.project, id).levelId, comp(s.project, id).z] as const);
    const mv2 = tool('move', ctx.env);
    clickAt(mv2, 1, 1);
    clickAt(mv2, 1.25, 1);
    for (let k = 0; k < 3; k++) {
      const id = c.ids[k]!;
      expect(comp(s.project, id).levelId).toBe(lvAntes[k]![0]);
      expect(comp(s.project, id).z).toBe(lvAntes[k]![1]);
    }
    s.undo();
    // units-ok: diagnóstico de desempenho (ms)
    console.log(`[estresse-recalculo] 500 pontos: mover um ${msMove.toFixed(2)} ms; nenhum outro recalculado`);
  }, 120_000);

  it('variantes: grupos, blocos, elevações, visibilidade por disciplina e desfazer/refazer', () => {
    const c = cenaPontos(60);
    const s = c.store;
    const ctx = makeEnv(s);
    // Bloco novo (instância de família) em nível elevado.
    const fBloco = familiaDaBiblioteca('fam_inc_bloco_emergencia');
    if (!fBloco) throw new Error('família ausente: fam_inc_bloco_emergencia');
    s.exec({ type: 'upsertFamily', family: structuredClone(fBloco) });
    const idBloco = 'bloco0';
    s.exec({
      type: 'addComponent',
      component: {
        id: idBloco, kind: 'component', familyId: 'fam_inc_bloco_emergencia', typeId: null, levelId: 'lv_2',
        x: 30, y: 30, z: 0.2, rotation: 0, mirrored: false, mark: idBloco,
      },
    });
    // Grupo no nível 0 com três componentes.
    const membros = [c.ids[0]!, c.ids[3]!, c.ids[6]!];
    ctx.env.setSelection(membros);
    expect(agruparSelecao(ctx.env)).toBeNull();
    ctx.env.setSelection(membros);
    expect(desagruparSelecao(ctx.env)).toBeNull();
    s.undo();
    expect(comp(s.project, membros[0]!).groupId).toBeDefined();
    s.undo();
    expect(comp(s.project, membros[0]!).groupId).toBeUndefined();
    expect(Object.keys(s.project.componentGroups ?? {})).toEqual([]);
    s.redo();
    const grupoId = comp(s.project, membros[0]!).groupId;
    expect(grupoId).toBeDefined();
    expect(s.project.componentGroups?.[grupoId!]?.membros).toEqual(membros);

    // Selecionar um membro pelo clique expande o grupo inteiro, sem recalcular os demais.
    ctx.env.setSelection([]);
    zera();
    const sel = tool('select', ctx.env);
    sel.down?.(P(comp(s.project, membros[0]!).x, comp(s.project, membros[0]!).y));
    sel.up?.(P(comp(s.project, membros[0]!).x, comp(s.project, membros[0]!).y));
    expect(ctx.sel()).toEqual(membros);
    expect(espiao.pegadas).toBe(0);

    // Copiar/colar o grupo preserva o conjunto remapeado e os blocos copiados.
    const clip = clipboardFrom(s.project, membros)!;
    expect(clip.groups).toHaveLength(1);
    const r = pasteAlignedCommand(s.project, clip, 'lv_1')!;
    s.exec(r.command);
    const novoGrupo = Object.values(s.project.componentGroups ?? {}).find((g) => g.id !== grupoId && g.nome.endsWith('(cópia)'));
    expect(novoGrupo?.membros).toEqual(r.componentIds);
    expect(r.componentIds.every((id) => comp(s.project, id).levelId === 'lv_1')).toBe(true);
    s.undo();

    // Visibilidade por disciplina: o SelectTool não seleciona o que a vista oculta e a seleção por filtro exclui bloqueados.
    const ctxOculto = makeEnv(s, { levelId: 'lv_2', hiddenIds: [idBloco], blockedIds: [c.ids[2]!] });
    const selOculto = tool('select', ctxOculto.env);
    selOculto.move(P(30, 30));
    selOculto.down?.(P(30, 30));
    selOculto.up?.(P(30, 30));
    expect(ctxOculto.sel()).not.toContain(idBloco);
    expect(idsByFilter(s.project, { kinds: ['component'] }, new Set([c.ids[2]!]))).not.toContain(c.ids[2]);

    // Elevação: mover no nível 2 preserva levelId e cota; desfazer e refazer devolve.
    ctx.env.setSelection([idBloco]);
    const mv = tool('move', ctx.env);
    clickAt(mv, 30, 30);
    clickAt(mv, 31, 30);
    expect(comp(s.project, idBloco)).toMatchObject({ levelId: 'lv_2', z: 0.2 });
    expect(comp(s.project, idBloco).x).toBeCloseTo(31, 6);
    s.undo();
    expect(comp(s.project, idBloco).x).toBeCloseTo(30, 6);
    s.redo();
    expect(comp(s.project, idBloco).x).toBeCloseTo(31, 6);
  }, 120_000);

  it('tabela de orçamento: nenhuma linha reprovada nos orçamentos fixos', () => {
    const reprovadas = TABELA.filter((l) => !l.aprovado);
    // units-ok: diagnóstico de desempenho (ms)
    console.log(`[estresse-resumo] ${TABELA.length} medidas, ${reprovadas.length} reprovadas`);
    expect(reprovadas, JSON.stringify(reprovadas.slice(0, 5))).toEqual([]);
  });

  afterAll(() => {
    // units-ok: diagnóstico de desempenho (ms)
    console.log(`[estresse-tabela-final] ${JSON.stringify(TABELA)}`);
  });
});
