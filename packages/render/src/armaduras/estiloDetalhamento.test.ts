import { describe, expect, it } from 'vitest';
import { computeSection } from '@hestia/engine';
import {
  ProjectStore,
  CORES_PAPEL_ARMADURA_DETALHAMENTO,
  COR_ARMADURA_MONOCROMATICA,
  ESTILO_DETALHAMENTO as ESTILO_MODELO,
  chamadasDoElemento,
  createEmptyProject,
  csvTabelaFerros,
  estiloDetalhamentoDaPrancha,
  estiloDetalhamentoDaVista,
  formatarChamadaBarra,
  makeColumn,
  makeLevel,
  sectionLineOf,
  tituloDetalhamento,
  type ArmaduraDef,
  type Project,
  type SectionView,
} from '@hestia/model';
import { LIGHT } from '../plan/types.ts';
import { opsDeArmadurasDaPlanta, estatisticasOpsPlanta, zerarEstatisticasOpsPlanta } from '../plan/armadurasPlanta.ts';
import {
  ESTILO_DETALHAMENTO,
  corDoPapelDetalhamento,
  estatisticasGeracaoArmadura,
  estatisticasProjecaoPlantaArmadura,
  opsDaFormaDesdobrada,
  projetarSecaoHorizontalPilar,
  zerarEstatisticasGeracaoArmadura,
  zerarEstatisticasProjecaoPlantaArmadura,
} from './index.ts';
import { sectionAnnotationOps } from '../section/annotations.ts';
import { opsDeArmadurasDaSecao } from '../section/armaduras.ts';
import { LARGURA_CONTORNO_ARMADURA } from '../section/armadurasAplicar.ts';
import { buildSectionDrawList } from '../section/build.ts';
import { sectionPartsOf } from '../sheet/viewports.ts';

const LONGITUDINAL: ArmaduraDef = { papel: 'longitudinal', bitolaMm: 12.5, quantidade: 4, recobrimentoMm: 25, material: 'CA-50' };
const ESTRIBO: ArmaduraDef = { papel: 'estribo', bitolaMm: 8, espacamentoCm: 20, recobrimentoMm: 25, material: 'CA-50' };

function projetoPilar(): { store: ProjectStore; project: Project } {
  const s = new ProjectStore(createEmptyProject('Estilo de detalhamento'));
  s.exec({
    type: 'upsertColumnType',
    columnType: { ...s.project.columnTypes!['ct_conc_20x40']!, armadura: [LONGITUDINAL, ESTRIBO], recobrimentoMm: 25 },
  });
  s.exec({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 1, y: 2 }, height: 3, marca: 'P1' }) });
  s.exec({ type: 'addView', view: { id: 'sv_estilo', name: 'Corte P1', kind: 'section', a: { x: 0, y: 2 }, b: { x: 4, y: 2 }, depth: 4 } });
  s.exec({ type: 'setSectionGraphics', patch: { scale: 20 } });
  return { store: s, project: s.project };
}

const VISTA_CORTE: SectionView = {
  id: 'sv_estilo',
  name: 'Corte P1',
  kind: 'section',
  a: { x: 0, y: 2 },
  b: { x: 4, y: 2 },
  depth: 4,
};

function entrada(project: Project, view: SectionView = VISTA_CORTE, armaduras: { modo: 'sobrepor' | 'isolar'; estiloDetalhamento?: { monocromatico?: boolean; ativo?: boolean; paleta?: 'detalhamento' | 'modelo' } } = { modo: 'sobrepor' }) {
  return {
    project,
    view,
    section: computeSection(project, sectionLineOf(project, view)),
    viewport: { cx: 2, cy: 1.5, zoom: 60, width: 800, height: 600 },
    theme: LIGHT,
    dark: false,
    showGrid: false,
    armaduras,
  };
}

describe('Estilo de detalhamento: constantes únicas exportadas', () => {
  it('expõe o mesmo perfil no modelo e no render com texto, linhas, cores, decimais e símbolos', () => {
    expect(ESTILO_DETALHAMENTO).toBe(ESTILO_MODELO);
    // Texto único ≥ 2,0 mm; título 1,6× com sublinhado; cotas em cm sem unidade.
    expect(ESTILO_DETALHAMENTO.texto.corpoMm).toBe(2);
    expect(ESTILO_DETALHAMENTO.texto.corpoMm).toBeGreaterThanOrEqual(2);
    expect(ESTILO_DETALHAMENTO.texto.tituloFator).toBe(1.6);
    expect(ESTILO_DETALHAMENTO.texto.tituloMm).toBeCloseTo(3.2, 9);
    expect(ESTILO_DETALHAMENTO.texto.sublinhado).toBe(true);
    expect(ESTILO_DETALHAMENTO.texto.unidadeCota).toBe('cm');
    expect(ESTILO_DETALHAMENTO.texto.mostrarUnidadeCota).toBe(false);
    // Linhas de papel: contorno 0,18–0,25; estribo 0,35; barra principal 0,5–0,7; cota/eixo 0,13; barra > contorno.
    expect(ESTILO_DETALHAMENTO.linhas.contornoConcretoMm).toBeGreaterThanOrEqual(0.18);
    expect(ESTILO_DETALHAMENTO.linhas.contornoConcretoMm).toBeLessThanOrEqual(0.25);
    expect(ESTILO_DETALHAMENTO.linhas.estriboMm).toBe(0.35);
    expect(ESTILO_DETALHAMENTO.linhas.barraPrincipalMm).toBeGreaterThanOrEqual(0.5);
    expect(ESTILO_DETALHAMENTO.linhas.barraPrincipalMm).toBeLessThanOrEqual(0.7);
    expect(ESTILO_DETALHAMENTO.linhas.cotaEixoMm).toBe(0.13);
    expect(ESTILO_DETALHAMENTO.linhas.estriboMm).toBeGreaterThan(ESTILO_DETALHAMENTO.linhas.contornoConcretoMm);
    expect(ESTILO_DETALHAMENTO.linhas.barraPrincipalMm).toBeGreaterThan(ESTILO_DETALHAMENTO.linhas.contornoConcretoMm);
    expect(ESTILO_DETALHAMENTO.linhas.eixo).toBe('dash-dot');
    // Cores: uma por papel na paleta Detalhamento, preto no monocromático e 3D só como opção.
    expect(new Set(Object.values(CORES_PAPEL_ARMADURA_DETALHAMENTO)).size).toBe(Object.keys(CORES_PAPEL_ARMADURA_DETALHAMENTO).length);
    expect(COR_ARMADURA_MONOCROMATICA).toBe('#000000');
    const perfil = { ativo: true, monocromatico: false, paleta: 'detalhamento' as const };
    expect(corDoPapelDetalhamento('longitudinal', { estilo: perfil })).toBe(CORES_PAPEL_ARMADURA_DETALHAMENTO.longitudinal);
    expect(corDoPapelDetalhamento('longitudinal', { estilo: perfil, elementoKind: 'column' })).toBe(CORES_PAPEL_ARMADURA_DETALHAMENTO.longitudinal);
    expect(corDoPapelDetalhamento('longitudinal', { estilo: { ...perfil, paleta: 'modelo' }, elementoKind: 'column' })).toBe('#2563eb');
    expect(corDoPapelDetalhamento('estribo', { estilo: { ...perfil, monocromatico: true } })).toBe('#000000');
    // Símbolos e nomenclatura.
    expect(ESTILO_DETALHAMENTO.simbolos.marcaCorte).toBe('seta-letra');
    expect(ESTILO_DETALHAMENTO.simbolos.indicacaoNivel).toBe('triangulo-valor');
    expect(ESTILO_DETALHAMENTO.simbolos.ruptura).toBe('zigzag');
    expect(ESTILO_DETALHAMENTO.simbolos.chamadaPernaHorizontal).toBe(true);
    expect(tituloDetalhamento('V1', 25)).toEqual({ nome: 'V1', escala: 'ESC 1:25', texto: 'V1 / ESC 1:25' });
    expect(formatarChamadaBarra({ quantidade: 4, posicao: 1, bitolaMm: 12.5, comprimentoM: 2.94, camada: 2 })).toBe('4 N1 ø12,5 (2c) C=294');
    expect(formatarChamadaBarra({ quantidade: 10, posicao: 22, bitolaMm: 8, gruposSimetricos: 2, variavel: true, comprimentoM: 0 })).toBe('2x10 N22 ø8,0 C=VAR');
  });

  it('resolve o perfil ligado por padrão em vista de armadura, com desligamento e opção por prancha/vista', () => {
    expect(estiloDetalhamentoDaVista(undefined, { armadura: true })).toEqual({ ativo: true, monocromatico: false, paleta: 'detalhamento' });
    expect(estiloDetalhamentoDaVista({ estiloDetalhamento: { ativo: false } }, { armadura: true }).ativo).toBe(false);
    expect(estiloDetalhamentoDaVista({ estiloDetalhamento: { monocromatico: true } }).monocromatico).toBe(true);
    expect(estiloDetalhamentoDaPrancha({ estiloDetalhamento: { monocromatico: true } }, { estiloDetalhamento: { monocromatico: false } }).monocromatico).toBe(false);
    expect(estiloDetalhamentoDaPrancha({ estiloDetalhamento: { paleta: 'modelo' } }, null, { armadura: true }).paleta).toBe('modelo');
  });
});

describe('Estilo de detalhamento no desenho', () => {
  it('desenha título NOME sublinhado + ESC, nota COTAS EM CM, símbolos e um só corpo de texto', () => {
    const { project } = projetoPilar();
    const view: SectionView = {
      ...VISTA_CORTE,
      annotations: {
        dimensions: [{ id: 'd1', a: { x: 0.5, y: 1 }, b: { x: 2.5, y: 1 }, offset: 0.3, text: '200' }],
        texts: [],
        detailLines: [],
        detailRegions: [],
        tags: [],
      },
    };
    const draw = buildSectionDrawList({ ...entrada(project, view), annotations: view.annotations });
    const titulo = draw.labels.find((l) => l.text === 'Corte P1');
    expect(titulo).toBeDefined();
    expect(titulo!.underline).toBe(true);
    expect(titulo!.papel?.fontMm).toBe(3.2);
    const escala = draw.labels.find((l) => l.text === 'ESC 1:20');
    expect(escala).toBeDefined();
    expect(escala!.papel?.fontMm).toBe(3.2);
    expect(draw.labels.some((l) => l.text === 'COTAS EM CM' && l.papel?.fontMm === 2)).toBe(true);
    // Cota e chamada de forma usam o mesmo corpo de 2,0 mm.
    const cota = draw.labels.find((l) => l.text === '200');
    expect(cota).toBeDefined();
    expect(cota!.papel?.fontMm).toBe(2);
    const forma = opsDaFormaDesdobrada({
      forma: { codigo: 'estriboRetangular', cotas: [{ rotulo: 'A', mm: 145 }, { rotulo: 'B', mm: 345 }], cotasMm: [145, 345] },
      textoChamada: '4 N1 ø12,5 C=294',
      at: { x: 1, y: 1 },
      escala: 20,
      cor: '#000000',
      ehEstribo: true,
    });
    expect(forma.labels.every((l) => l.papel?.fontMm === 2)).toBe(true);
    // Marca de corte (seta + letra), indicação de nível (triângulo) e ruptura usam o traço fino de 0,13/0,35 mm.
    expect(draw.strokes.some((s) => s.papel?.mm === 0.13)).toBe(true);
    expect(draw.strokes.some((s) => s.papel?.mm === 0.35 && s.pts.length >= 4)).toBe(true);
    expect(draw.labels.some((l) => l.text === 'C' && l.bold === true)).toBe(true);
    // Camada e VAR no formato da chamada.
    const chamadas = chamadasDoElemento(project, 'c1').map((c) => c.chamada);
    expect(chamadas[0]).toBe('4 N1 ø12,5 C=294');
    expect(chamadas[1]).toMatch(/^\d+ N2 ø8,0 c\/20 C=\d+$/);
  });

  it('barras sempre mais grossas que o contorno do concreto (mm de papel)', () => {
    const { project } = projetoPilar();
    const base = entrada(project);
    const draw = buildSectionDrawList(base);
    expect(LARGURA_CONTORNO_ARMADURA).toBe(0.25);
    const contornos = draw.strokes.filter((s) => s.role === 'armadura:contorno');
    expect(contornos.length).toBeGreaterThan(0);
    for (const c of contornos) expect(c.papel?.mm).toBe(0.25);
    const barras = draw.strokes.filter((s) => s.role?.startsWith('armadura:') && s.role !== 'armadura:contorno');
    expect(barras.length).toBeGreaterThan(0);
    for (const s of barras) {
      expect(s.papel?.mm).toBeGreaterThan(0.25);
      expect([0.35, 0.6]).toContain(s.papel?.mm);
    }
    const ops = opsDeArmadurasDaSecao({ project, section: base.section, view: VISTA_CORTE, opts: { modo: 'sobrepor' }, scale: 20, zoom: 60 });
    const estribo = ops.strokes.find((s) => s.role === 'armadura:estribo');
    const principal = ops.strokes.find((s) => s.role === 'armadura:longitudinal');
    if (estribo) expect(estribo.papel?.mm).toBe(0.35);
    if (principal) expect(principal.papel?.mm).toBe(0.6);
  });

  it('cores do perfil Detalhamento por papel, opção monocromática (preto) e cores do 3D só como opção', () => {
    const { project } = projetoPilar();
    const base = entrada(project);
    const detalhe = opsDeArmadurasDaSecao({ project, section: base.section, view: VISTA_CORTE, opts: { modo: 'sobrepor' }, scale: 20, zoom: 60 });
    expect(detalhe.fills.every((f) => f.color === '#b45309')).toBe(true);
    // O halo claro atrás das barras (role armaduraHalo) não é traço de armadura: segue a cor do papel.
    expect(detalhe.strokes.filter((s) => s.role !== 'armaduraHalo').every((s) => s.color === '#111827' || s.color === '#b45309')).toBe(true);
    const mono = opsDeArmadurasDaSecao({ project, section: base.section, view: VISTA_CORTE, opts: { modo: 'sobrepor', estiloDetalhamento: { monocromatico: true } }, scale: 20, zoom: 60 });
    expect(mono.fills.every((f) => f.color === '#000000')).toBe(true);
    expect(mono.strokes.filter((s) => s.role !== 'armaduraHalo').every((s) => s.color === '#000000')).toBe(true);
    const modelo = opsDeArmadurasDaSecao({ project, section: base.section, view: VISTA_CORTE, opts: { modo: 'sobrepor', estiloDetalhamento: { paleta: 'modelo' } }, scale: 20, zoom: 60 });
    expect(modelo.strokes.some((s) => s.color === '#2563eb')).toBe(true);
    // Prancha/vista: opção monocromática chega ao desenho todo da armadura, inclusive contorno.
    const draw = buildSectionDrawList(entrada(project, { ...VISTA_CORTE, estiloDetalhamento: { monocromatico: true } }));
    expect(draw.strokes.filter((s) => s.role?.startsWith('armadura:')).every((s) => s.color === '#000000')).toBe(true);
    expect(draw.fills.every((f) => f.color === '#000000' || !['#b45309', '#111827'].includes(f.color))).toBe(true);
  });

  it('um só separador decimal em chamadas, cotas da forma, seção do pilar, CSV e tabela', () => {
    const { project, store } = projetoPilar();
    const chamada = chamadasDoElemento(project, 'c1')[0]!.chamada;
    expect(chamada).toBe('4 N1 ø12,5 C=294');
    expect(chamada).not.toMatch(/\./);
    const forma = opsDaFormaDesdobrada({
      forma: { codigo: 'estriboRetangular', cotas: [{ rotulo: 'A', mm: 145 }, { rotulo: 'B', mm: 345 }], cotasMm: [145, 345] },
      textoChamada: chamada,
      at: { x: 1, y: 1 },
      escala: 50,
      cor: '#000000',
      ehEstribo: true,
    });
    const cotas = forma.labels.map((l) => l.text).filter((t) => t.startsWith('A=') || t.startsWith('B='));
    expect(cotas).toEqual(['A=14,5', 'B=34,5']);
    expect(cotas.every((t) => !t.includes('.'))).toBe(true);
    const secao = projetarSecaoHorizontalPilar(store.project, 'c1', { lang: 'pt' });
    expect(secao.cotas.every((c) => c.texto === '2,5')).toBe(true);
    expect(secao.cotas.every((c) => !c.texto.includes('.'))).toBe(true);
    const csv = csvTabelaFerros(store.project, { lang: 'pt' });
    expect(csv).toContain('12,5');
    expect(csv).not.toMatch(/12\.5/);
  });

  it('a vista com perfil desligado volta à espessura real por bitola e às cores do 3D', () => {
    const { project, store } = projetoPilar();
    const vistaElev: SectionView = { id: 'sv_elev_estilo', name: 'Elevação P1', kind: 'elevation', a: { x: 3, y: 0 }, b: { x: 3, y: 6 }, depth: 4 };
    const base = entrada(store.project, vistaElev);
    void project;
    const vistaDesligada: SectionView = { ...vistaElev, estiloDetalhamento: { ativo: false } };
    const ops = opsDeArmadurasDaSecao({ project: store.project, section: base.section, view: vistaDesligada, opts: { modo: 'sobrepor' }, scale: 50, zoom: 60 });
    const long = ops.strokes.find((s) => s.role === 'armadura:longitudinal');
    expect(long?.papel?.mm).toBeCloseTo(12.5 / 50, 9);
    expect(ops.strokes.some((s) => s.color === '#2563eb')).toBe(true);
  });

  it('seção direta de anotações usa o perfil ligado à vista e símbolos exportados', () => {
    const { project } = projetoPilar();
    const input = entrada(project);
    const ops = sectionAnnotationOps(input, { scale: 20 });
    expect(ops.labels.some((l) => l.text === 'Corte P1' && l.underline === true && l.papel?.fontMm === 3.2)).toBe(true);
    expect(ops.labels.some((l) => l.text === 'COTAS EM CM')).toBe(true);
    expect(ops.labels.some((l) => l.text === 'ESC 1:20')).toBe(true);
  });

  it('prancha/vista com estiloDetalhamento propaga o perfil e invalida a chave de cache da vista', () => {
    const { project } = projetoPilar();
    const vpBase = { id: 'vp1', view: { kind: 'section' as const, sectionId: VISTA_CORTE.id }, at: { x: 0, y: 0 }, size: { w: 200, h: 150 }, scale: 20 };
    const detalhe = sectionPartsOf(project, VISTA_CORTE.id, vpBase, 'pt', { modo: 'sobrepor' });
    const mono = sectionPartsOf(project, VISTA_CORTE.id, { ...vpBase, estiloDetalhamento: { monocromatico: true } }, 'pt', { modo: 'sobrepor' });
    expect(detalhe.fills.some((f) => f.color === '#b45309')).toBe(true);
    expect(mono.fills.some((f) => f.color === '#000000')).toBe(true);
    expect(mono.fills.some((f) => f.color === '#b45309')).toBe(false);
  });
});

describe('Fluidez do estilo em projeto grande', () => {
  function projetoGrande(): Project {
    const p = createEmptyProject('400 elementos estilo');
    p.levels = Array.from({ length: 10 }, (_, i) => makeLevel({ id: `lv_${i}`, name: `Pav. ${i + 1}`, elevation: i * 3 }));
    p.columnTypes!['ct_conc_20x40'] = { ...p.columnTypes!['ct_conc_20x40']!, armadura: [LONGITUDINAL, ESTRIBO], recobrimentoMm: 25 };
    let order = 1;
    for (let lv = 0; lv < 10; lv++) {
      for (let i = 0; i < 40; i++) {
        const id = `c_${lv}_${i}`;
        p.elements[id] = { ...makeColumn({ id, typeId: 'ct_conc_20x40', levelId: `lv_${lv}`, at: { x: (i % 8) * 4, y: Math.floor(i / 8) * 4 + lv * 20 }, height: 3 }), order: order++ };
      }
    }
    return p;
  }

  it('400 elementos armados: primeira montagem gera 400, repetir reaproveita tudo e trocar o perfil não regenera armadura', () => {
    const p = projetoGrande();
    expect(Object.keys(p.elements)).toHaveLength(400);
    zerarEstatisticasGeracaoArmadura();
    zerarEstatisticasProjecaoPlantaArmadura();
    zerarEstatisticasOpsPlanta();
    const t0 = performance.now();
    for (let lv = 0; lv < 10; lv++) opsDeArmadurasDaPlanta({ project: p, levelId: `lv_${lv}`, escala: 50, zoom: 50, theme: LIGHT });
    const frio = performance.now() - t0;
    expect(estatisticasGeracaoArmadura().geracoes).toBe(400);
    expect(estatisticasProjecaoPlantaArmadura().geometrias).toBe(10);
    expect(estatisticasOpsPlanta().montadas).toBe(10);
    expect(frio).toBeLessThan(15000);

    const t1 = performance.now();
    for (let lv = 0; lv < 10; lv++) opsDeArmadurasDaPlanta({ project: p, levelId: `lv_${lv}`, escala: 50, zoom: 50, theme: LIGHT });
    const quente = performance.now() - t1;
    expect(estatisticasGeracaoArmadura().geracoes).toBe(400);
    expect(estatisticasProjecaoPlantaArmadura().geometriasReaproveitadas).toBe(10);
    expect(estatisticasOpsPlanta().reaproveitadas).toBe(10);
    expect(quente).toBeLessThan(2000);

    // Trocar só o perfil (monocromático) remonta os ops, mas não regenera nem reprojeta armadura.
    zerarEstatisticasGeracaoArmadura();
    for (let lv = 0; lv < 10; lv++) {
      opsDeArmadurasDaPlanta({ project: p, levelId: `lv_${lv}`, escala: 50, zoom: 50, theme: LIGHT, estiloDetalhamento: { monocromatico: true } });
    }
    expect(estatisticasGeracaoArmadura().geracoes).toBe(0);
    expect(estatisticasOpsPlanta().montadas).toBe(20);
    console.log(`[fluidez] estilo 400 elementos: frio ${frio.toFixed(1)} ms, quente ${quente.toFixed(1)} ms`);
  }, 30000);
});
