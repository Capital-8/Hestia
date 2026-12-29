import { createEmptyProject, emptyTitleBlock, familiaDaBiblioteca, type CircuitoEletrico, type Component, type Familia, type Project, type Sheet, type SheetViewport } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { buildSheetDrawList } from './build.ts';
import { unifilarPartsOf } from './unifilar.ts';

/*
 * Vista de prancha do diagrama unifilar: símbolos, textos e atualização automática. A cena tem um quadro, uma tomada e
 * uma luminária; sem traçado, o dimensionamento ainda devolve a seção mínima e o menor disjuntor da tabela.
 */

const IDS = ['fam_quadro_distribuicao_eletrico', 'fam_tomada_2p_t', 'fam_luminaria_plafon_redondo'];
const FAMILIAS: Familia[] = IDS.map((id) => {
  const f = familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente da biblioteca: ${id}`);
  return structuredClone(f);
});

const comp = (id: string, familyId: string, extra: Partial<Component> = {}): Component => ({
  id,
  kind: 'component',
  familyId,
  typeId: null,
  levelId: 'lv_0',
  order: 0,
  x: 0,
  y: 0,
  z: 0,
  rotation: 0,
  mirrored: false,
  mark: id,
  ...extra,
});

const circuito = (id: string, extra: Partial<CircuitoEletrico> = {}): CircuitoEletrico => ({
  id,
  nome: id.toUpperCase(),
  tipo: 'tomadas_uso_geral',
  quadroId: 'qd',
  tensao: 127,
  cor: '#d9480f',
  pontos: [],
  ...extra,
});

function cena(values: Record<string, number | string | boolean> = {}): Project {
  const elementos: Component[] = [
    comp('qd', 'fam_quadro_distribuicao_eletrico', { values: { posicoes: 6, ...values } }),
    comp('tom1', 'fam_tomada_2p_t'),
    comp('lum1', 'fam_luminaria_plafon_redondo'),
  ];
  const circuitos: Record<string, CircuitoEletrico> = {
    cir_1: circuito('cir_1', { nome: 'C1', tipo: 'iluminacao', tensao: 220, cor: '#1c7ed6', pontos: [{ componenteId: 'lum1', potenciaVA: 30 }] }),
    cir_2: circuito('cir_2', { nome: 'C2', notas: 'cozinha', pontos: [{ componenteId: 'tom1', potenciaVA: 700 }] }),
  };
  return {
    ...createEmptyProject('t'),
    componentFamilies: Object.fromEntries(FAMILIAS.map((f) => [f.id, f])),
    elements: Object.fromEntries(elementos.map((e) => [e.id, e])),
    circuitosEletricos: circuitos,
    quadrosEletricos: { qd: { id: 'qd', nome: 'QD 1A' } },
  };
}

const vp = (view: SheetViewport['view'] = { kind: 'unifilar', quadroId: 'qd' }): SheetViewport => ({
  id: 'vpt_unif',
  view,
  at: { x: 20, y: 30 },
  size: { w: 160, h: 110 },
  scale: 50,
});

const textos = (p: Project, viewport = vp()): string => unifilarPartsOf(p, viewport, 'pt').texts.map((t) => t.text).join(' | ');

describe('diagrama unifilar na prancha: conteúdo', () => {
  it('mostra o quadro, a alimentação, o geral e o total', () => {
    const t = textos(cena());
    expect(t).toContain('QD 1A');
    expect(t).toContain('Alimentação');
    expect(t).toContain('Geral 40 A (sugestão)');
    expect(t).toContain('Total 730 VA');
    expect(t).toContain('220 / 127 V');
  });

  it('mostra identificação, potência, disjuntor e seção de cada circuito', () => {
    const t = textos(cena());
    expect(t).toContain('C1 — Iluminação — 30 VA');
    expect(t).toContain('6 A · 1,5 mm² · 220 V');
    expect(t).toContain('C2 — Tomadas de uso geral — 700 VA (cozinha)');
    expect(t).toContain('6 A · 2,5 mm² · 127 V');
  });

  it('desenha barramento, disjuntores e condutores (traços dentro da caixa da vista)', () => {
    const partes = unifilarPartsOf(cena(), vp(), 'pt');
    expect(partes.paths.length).toBeGreaterThan(8);
    for (const p of partes.paths) {
      for (const q of p.pts) {
        expect(q.x).toBeGreaterThanOrEqual(20);
        expect(q.x).toBeLessThanOrEqual(180);
        expect(q.y).toBeGreaterThanOrEqual(30);
        expect(q.y).toBeLessThanOrEqual(140);
      }
    }
  });

  it('quadro sem circuito: um aviso no lugar da lista', () => {
    const p = cena();
    p.circuitosEletricos = {};
    expect(textos(p)).toContain('Nenhum circuito neste quadro.');
  });

  it('quadro virtual "Sem quadro" tem nome próprio', () => {
    const p = cena();
    p.circuitosEletricos = { cir_1: circuito('cir_1', { nome: 'S', quadroId: undefined }) };
    expect(textos(p, vp({ kind: 'unifilar' }))).toContain('Sem quadro');
  });
});

describe('diagrama unifilar na prancha: DR, DPS e geral declarados', () => {
  it('desenha DR e DPS só quando a instância os declara', () => {
    expect(textos(cena())).not.toContain('DR');
    expect(textos(cena())).not.toContain('DPS');
    const t = textos(cena({ disjuntorGeral: 40, dr: true, dps: true }));
    expect(t).toContain('Geral 40 A');
    expect(t).toContain('DR');
    expect(t).toContain('DPS');
  });
});

describe('diagrama unifilar na prancha: atualização automática', () => {
  it('renomear o circuito e mudar a potência muda o desenho na leitura seguinte', () => {
    const p = cena();
    const antes = textos(p);
    expect(antes).toContain('C1 — Iluminação — 30 VA');
    p.circuitosEletricos = {
      ...p.circuitosEletricos,
      cir_1: { ...p.circuitosEletricos!.cir_1!, nome: 'C9', pontos: [{ componenteId: 'lum1', potenciaVA: 90 }] },
    };
    const depois = textos(p);
    expect(depois).toContain('C9 — Iluminação — 90 VA');
    expect(depois).not.toContain('C1 — Iluminação — 30 VA');
  });
});

describe('diagrama unifilar na prancha: montagem da folha', () => {
  it('entra na lista de desenho do PDF/DXF como as demais vistas', () => {
    const p = cena();
    const sheet: Sheet = {
      id: 'sht_1',
      number: 'A-101',
      name: 'Elétrico',
      size: 'A3',
      orientation: 'landscape',
      margin: 10,
      titleBlock: emptyTitleBlock(),
      viewports: [vp()],
    };
    const lista = buildSheetDrawList({ ...p, sheets: [sheet] }, 'sht_1', 'pt');
    expect(lista).not.toBeNull();
    const grupo = lista!.groups[0]!;
    const nomes = grupo.texts.map((t) => t.text).join(' | ');
    expect(nomes).toContain('C1 — Iluminação — 30 VA');
    // A legenda da vista (mobiliário da folha) usa o nome da vista e a escala.
    const mobiliario = lista!.groups[1]!.texts.map((t) => t.text);
    expect(mobiliario).toContain('Diagrama unifilar');
    expect(mobiliario).toContain('Sem escala');
    expect(mobiliario.join(' ')).not.toMatch(/1:\d+/);
  });
});

describe('diagrama unifilar na prancha: proteções detalhadas, DPS em paralelo e bitola', () => {
  function cenaComModulos(): Project {
    const p = cena({ disjuntorGeral: 63 });
    (p.elements.qd as Component).modulos = [
      { id: 'g', tipo: 'GERAL', polos: 3, corrente: 63, curva: 'C', ligado: true },
      { id: 'dr', tipo: 'DR2P', polos: 2, corrente: 40, curva: 'C', ligado: true, sensibilidadeMa: 30 },
      { id: 'dps', tipo: 'DPS', polos: 2, corrente: 20, curva: 'C', ligado: true, capacidadeInterrupcaoKa: 20 },
    ];
    return p;
  }

  it('rotula geral, diferencial com corrente e sensibilidade, surto com sua grandeza e alimentação com bitola', () => {
    const t = textos(cenaComModulos());
    expect(t).toContain('Geral 63 A');
    expect(t).toContain('DR 40 A · 30 mA');
    expect(t).toContain('DPS 20 A · 20 kA');
    expect(t).toContain('Alimentação 25 mm²');
  });

  it('DPS é derivação em paralelo depois do diferencial, ligada ao símbolo de terra, fora do barramento', () => {
    const partes = unifilarPartsOf(cenaComModulos(), vp(), 'pt');
    const barra = partes.paths.find((s) => s.pts.length === 2 && s.pts[0]!.x === s.pts[1]!.x && Math.abs(s.pts[0]!.y - s.pts[1]!.y) > 40 && s.widthMm > 1);
    expect(barra).toBeDefined();
    const busX = barra!.pts[0]!.x;
    // A caixa do DPS fica à esquerda do barramento (derivação), não em série sobre ele.
    const caixas = partes.paths.filter((s) => s.closed && s.pts.length === 4);
    expect(caixas.some((s) => Math.max(...s.pts.map((q) => q.x)) < busX - 1)).toBe(true);
    // Símbolo de terra: três traços horizontais de larguras decrescentes abaixo da derivação.
    const aterramento = partes.paths.filter((s) => !s.closed && s.pts.length === 2 && s.pts[0]!.y === s.pts[1]!.y && Math.max(s.pts[0]!.x, s.pts[1]!.x) < busX && Math.abs(s.pts[0]!.x - s.pts[1]!.x) > 1);
    expect(aterramento.length).toBeGreaterThanOrEqual(3);
    expect(partes.texts.map((t) => t.text)).toContain('Terra');
  });

  it('o desenho ocupa bem a caixa da vista e permanece dentro dela', () => {
    const viewport = vp();
    const partes = unifilarPartsOf(cenaComModulos(), viewport, 'pt');
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    const v = (x: number, y: number): void => { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); };
    for (const pa of partes.paths) for (const q of pa.pts) v(q.x, q.y);
    for (const f of partes.fills) for (const poly of f.polygons) for (const ring of poly) for (const q of ring) v(q.x, q.y);
    for (const t of partes.texts) {
      const w = t.text.length * t.sizeMm * 0.56;
      const h = t.sizeMm;
      v(t.center ? t.at.x - w / 2 : t.at.x, t.at.y);
      v((t.center ? t.at.x - w / 2 : t.at.x) + w, t.at.y + h);
    }
    expect(minX).toBeGreaterThanOrEqual(viewport.at.x);
    expect(maxX).toBeLessThanOrEqual(viewport.at.x + viewport.size.w);
    expect(minY).toBeGreaterThanOrEqual(viewport.at.y);
    expect(maxY).toBeLessThanOrEqual(viewport.at.y + viewport.size.h);
    expect(maxX - minX).toBeGreaterThan(viewport.size.w * 0.6);
    expect(maxY - minY).toBeGreaterThan(viewport.size.h * 0.7);
  });
});

