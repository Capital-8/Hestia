import { readFileSync } from 'node:fs';
import { barrasDoElemento, createEmptyProject, footingShapeDims, footingTypeMap, isBeam, isColumn, isFooting, isSlab, makeSlab, type ArmaduraDef, type Project } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { detalharArmacaoDoNivel, detalharBloco, detalharLaje, detalharPilar, detalharViga } from './index.ts';
import { larguraTextoMm } from './estilo.ts';
import { scheduleTableContent } from '../sheet/scheduleTables.ts';
import { tracoCoberto } from './linhasUnicas.ts';
import type { DesenhoDetalhe, DetalheElemento } from './tipos.ts';

/** Regressões da conferência visual, sobre o projeto estrutural de vitrine inteiro. */
const bruto = JSON.parse(readFileSync(new URL('../../../../modelos/casa-vitrine-estrutural.hestia.json', import.meta.url), 'utf8')) as { project?: Project };
const project = (bruto.project ?? bruto) as Project;
const elementos = Object.values(project.elements);
const vigas = elementos.filter(isBeam);
const lajes = elementos.filter(isSlab).filter((s) => barrasDoElemento(project, s).length > 0);
const pilares = elementos.filter(isColumn);
const blocos = elementos.filter(isFooting).filter((f) => footingShapeDims(footingTypeMap(project)[f.typeId]!).shape === 'blocoEstaca');
const PT = { lang: 'pt' as const, perfil: 'cor' as const };

const textos = (d: DesenhoDetalhe): string[] => d.lista.labels.map((l) => l.text);
const des = (d: DetalheElemento, id: string): DesenhoDetalhe => d.desenhos.find((x) => x.id === id)!;
/** Quantidade das chamadas "12 N3 ø..." de um conjunto de rótulos. */
const somaChamadas = (ts: readonly string[], posicoes?: ReadonlySet<number>): number =>
  ts.reduce((s, t) => {
    const m = /^(\d+) N(\d+) ø/.exec(t);
    return m && (!posicoes || posicoes.has(Number(m[2]))) ? s + Number(m[1]) : s;
  }, 0);

/** Centro e raio quando o traço é um círculo (o do nome da laje); peça de concreto não é. */
function circuloDe(pts: readonly { x: number; y: number }[]): { centro: { x: number; y: number }; raio: number } | null {
  if (pts.length < 24) return null;
  const meio = (v: number[]): number => (Math.min(...v) + Math.max(...v)) / 2;
  const centro = { x: meio(pts.map((q) => q.x)), y: meio(pts.map((q) => q.y)) };
  const raios = pts.map((q) => Math.hypot(q.x - centro.x, q.y - centro.y));
  const raio = Math.max(...raios);
  return raio - Math.min(...raios) < 1e-6 ? { centro, raio } : null;
}

describe('nada some do desenho', () => {
  it('viga: as chamadas da elevação somam todas as barras longitudinais e de pele', () => {
    for (const v of vigas) {
      const barras = barrasDoElemento(project, v).filter((b) => b.papel === 'longitudinal' || b.papel === 'pele');
      if (barras.length === 0) continue;
      const d = detalharViga(project, v.id, PT);
      const elev = d.desenhos.filter((x) => x.tipo === 'elevacao').flatMap(textos);
      expect(somaChamadas(elev), v.id).toBe(barras.length);
    }
  });

  it('laje: as plantas (as duas faces, as duas direções) somam todas as barras de malha', () => {
    expect(lajes.length).toBeGreaterThan(0);
    for (const s of lajes) {
      const malha = barrasDoElemento(project, s).filter((b) => b.papel === 'malha').length;
      const d = detalharLaje(project, s.id, PT);
      const plantas = d.desenhos.filter((x) => x.id.startsWith('planta')).flatMap(textos);
      expect(somaChamadas(plantas), s.id).toBe(malha);
    }
  });
});

describe('forma e proporção', () => {
  it('todo detalhe de dobramento tem escala escrita, e só o estribo circular vira círculo', () => {
    for (const e of [...vigas.slice(0, 8), ...pilares.slice(0, 8), ...blocos]) {
      const d = isBeam(e) ? detalharViga(project, e.id, PT) : isColumn(e) ? detalharPilar(project, e.id, PT) : detalharBloco(project, e.id, PT);
      for (const f of d.desenhos.filter((x) => x.id.startsWith('forma-'))) {
        expect(f.textoEscala, `${e.id} ${f.id}`).toMatch(/^ESC 1:\d+$/);
        const circulo = textos(f).some((t) => t.includes('× π'));
        if (circulo) expect(textos(f).some((t) => /135°|180°|90°/.test(t)), `${e.id} ${f.id}: gancho`).toBe(true);
      }
    }
  });
});

describe('cortes sem linhas duplicadas', () => {
  it('bloco: nenhuma barra do mesmo tipo corre colada em outra (menos de 1,5 mm no papel)', () => {
    for (const b of blocos) {
      const d = detalharBloco(project, b.id, PT);
      for (const id of ['corte-A', 'corte-B']) {
        const c = des(d, id);
        const tol = (1.5 * c.escala) / 1000 - 1e-9;
        for (const papel of ['barra', 'barra-arranque', 'barra-tirante'] as const) {
          const ts = c.lista.strokes.filter((s) => s.role === papel);
          ts.forEach((a, i) => ts.slice(i + 1).forEach((o) => expect(tracoCoberto(o.pts, a.pts, tol), `${b.id} ${id} ${papel}`).toBe(false)));
        }
      }
    }
  });
});

describe('bloco sobre estacas', () => {
  it('arranque na cor de arranque, pilar na planta e no corte, gaiola das estacas em quadro separado', () => {
    expect(blocos.length).toBeGreaterThan(0);
    for (const b of blocos) {
      const barras = barrasDoElemento(project, b);
      const d = detalharBloco(project, b.id, PT);
      if (barras.some((x) => x.papel === 'arranque')) {
        for (const id of ['planta', 'corte-A']) expect(des(d, id).lista.strokes.some((s) => s.role === 'barra-arranque'), `${b.id} ${id}`).toBe(true);
      }
      if (b.columnId) {
        const topoBloco = footingShapeDims(footingTypeMap(project)[b.typeId]!).thickness;
        const alto = Math.max(...des(d, 'corte-A').lista.strokes.filter((s) => s.role === 'contorno-concreto').flatMap((s) => s.pts.map((q) => q.y)));
        expect(alto, b.id).toBeGreaterThan(topoBloco + 0.2);
      }
      if (barras.some((x) => x.estacaIndice !== undefined)) {
        expect(textos(des(d, 'tabela-ferros-estacas')).join(' '), b.id).toContain('Estacas do bloco');
        const peso = (id: string): number => Number(textos(des(d, id)).at(-1 - (textos(des(d, id)).some((t) => t.startsWith('ÁREA')) ? 2 : 0))!.replace(',', '.'));
        const total = barras.reduce((s, x) => s + x.pesoKg, 0);
        const gaiola = barras.filter((x) => x.estacaIndice !== undefined).reduce((s, x) => s + x.pesoKg, 0);
        expect(Number.isFinite(peso('resumo-estacas')), b.id).toBe(true);
        expect(Math.abs(peso('resumo-estacas') - gaiola), `${b.id} estacas`).toBeLessThan(total * 0.02 + 0.5);
      }
    }
  });
});

describe('cada elemento só a própria ferragem', () => {
  it('lance de cima: mesma marca no título e no quadro, e do lance de baixo só o que sobe, sem estribos', () => {
    const d = detalharPilar(project, 'P-C01-S', PT);
    expect(textos(des(d, 'lances')).some((t) => t === 'P1 - Lance 2')).toBe(true);
    expect(textos(des(d, 'tabela-ferros'))).toContain('P1 - Lance 2');
    const lances = des(d, 'lances');
    expect(textos(lances).some((t) => /^N\d+ \(lance 1\)$/.test(t))).toBe(true);
  });
});

describe('planta de armação do pavimento', () => {
  it('uma positiva e uma negativa, somando todas as barras de malha das lajes do nível', () => {
    for (const levelId of new Set(lajes.map((s) => s.levelId))) {
      const d = detalharArmacaoDoNivel(project, levelId, PT);
      const total = lajes.filter((s) => s.levelId === levelId).reduce((n, s) => n + barrasDoElemento(project, s).filter((b) => b.papel === 'malha').length, 0);
      // Só as plantas somam: as formas dobradas repetem a quantidade da posição, e a tabela também.
      const plantas = d.desenhos.filter((x) => /^nivel-(positiva|negativa)(-[xy])?$/.test(x.id));
      expect(somaChamadas(plantas.flatMap(textos)), levelId).toBe(total);
      expect(d.desenhos.every((x) => /^nivel-(positiva|negativa|forma|tabela-ferros)(-\w+)?$/.test(x.id)), levelId).toBe(true);
    }
  });
});

describe('planta de armação: textos fora das barras', () => {
  it('nenhuma chamada de barra fica com outra barra passando por baixo', () => {
    const sobre: string[] = [];
    let chamadas = 0;
    for (const levelId of new Set(lajes.map((s) => s.levelId))) {
      for (const d of detalharArmacaoDoNivel(project, levelId, PT).desenhos) {
        const mm = d.escala / 1000;
        const barras = d.lista.strokes.filter((s) => s.role === 'barra' || s.role === 'barra-negativa').flatMap((s) => s.pts.slice(1).map((b, i) => [s.pts[i]!, b] as const));
        for (const l of d.lista.labels.filter((x) => /^\d+ N\d+ /.test(x.text))) {
          chamadas += 1;
          const f = l.papel?.fontMm ?? 2;
          const w = larguraTextoMm(l.text, f) * mm * 0.95;
          const de = l.rotation ? { x: l.at.x - f * 0.6 * mm, y: l.at.y - w / 2 } : { x: l.at.x - w / 2, y: l.at.y + 0.05 * f * mm };
          const ate = l.rotation ? { x: l.at.x + f * 0.1 * mm, y: l.at.y + w / 2 } : { x: l.at.x + w / 2, y: l.at.y + f * 0.7 * mm };
          const cortada = barras.some(([a, b]) => Math.max(a.x, b.x) > de.x && Math.min(a.x, b.x) < ate.x && Math.max(a.y, b.y) > de.y && Math.min(a.y, b.y) < ate.y);
          if (cortada) sobre.push(`${d.id} ${levelId} ${l.text}`);
        }
      }
    }
    expect(chamadas).toBeGreaterThan(20);
    expect(sobre).toEqual([]);
  });
});

describe('lajes: cor por posição, malhas identificadas no corte e só as vigas que chegam', () => {
  const corDe = (d: DesenhoDetalhe): Set<string> => new Set(d.lista.strokes.filter((s) => s.role === 'barra' || s.role === 'barra-negativa').map((s) => s.role as string));

  it('posição igual em cima e embaixo: a barra tem a cor da face em cada planta, e o dobramento uma cor só', () => {
    const p = createEmptyProject();
    const tipo = p.slabTypes.ls_mac12!;
    const armadura: ArmaduraDef[] = [
      { papel: 'malha', face: 'superior', bitolaMm: 8, espacamentoCm: 20, direcao: 'x' },
      { papel: 'malha', face: 'inferior', bitolaMm: 8, espacamentoCm: 20, direcao: 'x' },
    ];
    p.slabTypes.ls_mac12 = { ...tipo, estrutural: true, armadura };
    p.elements.l = { ...makeSlab({ id: 'l', typeId: 'ls_mac12', levelId: 'lv_0', boundary: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }] }), order: 1, marca: 'L1' };
    const folha = detalharLaje(p, 'l', PT);
    const desenhos = [...folha.desenhos, ...detalharArmacaoDoNivel(p, 'lv_0', PT).desenhos].filter((d) => /^(planta-(positiva|negativa)|nivel-|forma-N|corte-[AB])/.test(d.id));
    // A numeração e a tabela são uma só; na planta a cor diz em que face a barra está.
    for (const d of desenhos.filter((x) => !x.id.startsWith('corte-'))) {
      expect([...corDe(d)], d.id).toEqual([/negativa/.test(d.id) ? 'barra-negativa' : 'barra']);
    }
    const corte = textos(des(folha, 'corte-A')).filter((t) => /(^| )N\d+ /.test(t));
    expect(new Set(corte).size).toBe(corte.length);
    expect(corte.some((t) => t.endsWith('(sup. X)'))).toBe(true);
    expect(corte.some((t) => t.endsWith('(inf. X)'))).toBe(true);
    expect(textos(des(folha, 'corte-A')).join(' ')).toContain('(positiva e negativa)');
  });

  it('nenhuma chamada se repete nos cortes das lajes da vitrine', () => {
    for (const s of lajes) {
      for (const d of detalharLaje(project, s.id, PT).desenhos.filter((x) => x.id.startsWith('corte-'))) {
        const chamadas = textos(d).filter((t) => /(^| )N\d+ /.test(t));
        expect(new Set(chamadas).size, `${s.id} ${d.id}`).toBe(chamadas.length);
      }
    }
  });

  it('a planta do pavimento não leva vigas longe das lajes', () => {
    for (const levelId of new Set(lajes.map((s) => s.levelId))) {
      const cantos = lajes.filter((s) => s.levelId === levelId).flatMap((s) => s.boundary);
      const base = { x: Math.min(...cantos.map((q) => q.x)), y: Math.min(...cantos.map((q) => q.y)) };
      const largura = Math.max(...cantos.map((q) => q.x)) - base.x;
      const altura = Math.max(...cantos.map((q) => q.y)) - base.y;
      const dentroDaPlanta = (q: { x: number; y: number }): boolean => q.x > -0.9 && q.x < largura + 0.9 && q.y > -0.9 && q.y < altura + 0.9;
      for (const d of detalharArmacaoDoNivel(project, levelId, PT).desenhos) {
        for (const s of d.lista.strokes.filter((t) => t.role === 'contorno-concreto')) {
          // O círculo do nome de uma faixa estreita sai da planta de propósito: vale só com a chamada até a laje.
          const rotulo = circuloDe(s.pts);
          if (rotulo) {
            if (!dentroDaPlanta(rotulo.centro)) {
              const chamada = d.lista.strokes.some((t) => t.role === 'lider' && t.pts.length === 2
                && Math.abs(Math.hypot(t.pts[1]!.x - rotulo.centro.x, t.pts[1]!.y - rotulo.centro.y) - rotulo.raio) < 1e-6 && dentroDaPlanta(t.pts[0]!));
              expect(chamada, `${levelId} rótulo sem chamada`).toBe(true);
            }
            continue;
          }
          for (const q of s.pts) {
            expect(q.x, levelId).toBeGreaterThan(-0.9);
            expect(q.x, levelId).toBeLessThan(largura + 0.9);
            expect(q.y, levelId).toBeGreaterThan(-0.9);
            expect(q.y, levelId).toBeLessThan(altura + 0.9);
          }
        }
      }
    }
  });
});

describe('resumo de aço de um grupo', () => {
  it('o título diz de que peças é a soma; o do projeto inteiro não muda', () => {
    const terreas = vigas.filter((v) => v.levelId === 'lv_0').map((v) => v.id);
    const titulo = (elementoIds?: string[]): string => scheduleTableContent(project, { kind: 'scheduleTable', table: 'resumoAco', ...(elementoIds ? { elementoIds } : {}) }, 'pt').title;
    expect(titulo(terreas)).toContain(`Vigas, Térreo (soma de ${terreas.length} peças)`);
    expect(titulo()).not.toContain('soma de');
  });
});
