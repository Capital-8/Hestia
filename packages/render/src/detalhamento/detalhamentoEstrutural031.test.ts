import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  barrasDoElemento,
  footingShapeDims,
  footingTypeMap,
  isFooting,
  isSlab,
  migrateProject,
  posicoesComBarrasDoElemento,
  type Project,
} from '@hestia/model';
import { detalharBloco, detalharEscada, detalharEstaca, detalharLaje, detalharPilar, detalharSapata, detalharViga, gruposDePecasIguais, marcasIguaisDoElemento, tituloDeIguais } from './index.ts';
import { projetoEstrutural } from './projetoEstrutura.helper.ts';
import { projetoDeTeste } from './projetoTeste.helper.ts';
import { larguraTextoMm } from './estilo.ts';
import { comLajesInteiras } from './lajesInteirasTeste.ts';
import type { DesenhoDetalhe, DetalheElemento } from './tipos.ts';

const PT = { lang: 'pt' as const, perfil: 'cor' as const };
const EN = { lang: 'en' as const, perfil: 'cor' as const };
const E = projetoEstrutural();
const bruto = JSON.parse(readFileSync(new URL('../../../../modelos/casa-vitrine-estrutural.hestia.json', import.meta.url), 'utf8')) as { project?: Project };
const vitrine = migrateProject(bruto) as Project;
/** As lajes antes da divisão pelas vigas: é nelas que há barra mais comprida que a comprada. */
const inteira = comLajesInteiras(vitrine);

const textos = (d: DesenhoDetalhe): string[] => d.lista.labels.map((l) => l.text);
const des = (d: DetalheElemento, id: string): DesenhoDetalhe => d.desenhos.find((x) => x.id === id)!;
interface Caixa { x0: number; y0: number; x1: number; y1: number }
const caixaDoLabel = (d: DesenhoDetalhe, l: DesenhoDetalhe['lista']['labels'][number]): Caixa => {
  const fontMm = l.papel?.fontMm ?? 2.5;
  const escala = l.papel?.escala ?? d.escala ?? 50;
  const k = escala / 1000;
  const lw = larguraTextoMm(l.text, fontMm) * k;
  const lh = fontMm * 0.8 * k * Math.max(1, l.text.split('\n').length);
  if (Math.abs((l.rotation ?? 0) - 90) < 1e-6) return { x0: l.at.x - lh / 2, x1: l.at.x + lh / 2, y0: l.at.y - lw / 2, y1: l.at.y + lw / 2 };
  const x0 = l.center ? l.at.x - lw / 2 : l.at.x;
  return { x0, x1: x0 + lw, y0: l.at.y, y1: l.at.y + lh };
};
const cruza = (a: Caixa, b: Caixa, folga = 0): boolean => a.x0 - folga < b.x1 && b.x0 - folga < a.x1 && a.y0 - folga < b.y1 && b.y0 - folga < a.y1;
const segCruzaCaixa = (a: { x: number; y: number }, b: { x: number; y: number }, c: Caixa, folga = 0): boolean => {
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  for (const [pp, qq] of [[-dx, a.x - (c.x0 - folga)], [dx, c.x1 + folga - a.x], [-dy, a.y - (c.y0 - folga)], [dy, c.y1 + folga - a.y]] as const) {
    if (Math.abs(pp) < 1e-12) {
      if (qq < 0) return false;
      continue;
    }
    const t = qq / pp;
    if (pp < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 > t1) return false;
  }
  return true;
};
const lajeMarca = (s: unknown): string => String((s as { marca?: string; mark?: string }).marca ?? (s as { mark?: string }).mark ?? '');
const lajeDeMarca = (marca: string): string => Object.values(inteira.elements).filter(isSlab).find((s) => lajeMarca(s) === marca)!.id;

describe('item 1: seta de vista da seção e largura da vista H/B', () => {
  it('pilar 20x40: a seta H (abaixo) e a vista H (largura 20) mostram a mesma face; B à direita com 40', () => {
    const d = detalharPilar(E.project, 'p1', EN);
    const s = des(d, 'secao-lance-1');
    const anel = s.lista.strokes.find((x) => x.role === 'contorno-concreto' && x.closed && x.pts.length === 4)!;
    const maxU = Math.max(...anel.pts.map((q) => q.x));
    const minV = Math.min(...anel.pts.map((q) => q.y));
    const h = s.lista.labels.find((l) => l.text === 'VIEW H')!;
    const b = s.lista.labels.find((l) => l.text === 'VIEW B')!;
    expect(h.at.y).toBeLessThan(minV);
    expect(b.at.x).toBeGreaterThan(maxU);
    const larg = (id: string): number => {
      const larguras = des(d, id).lista.fills
        .filter((x) => x.color === '#a8a8a8' && x.polygons[0]?.[0]?.length === 4)
        .map((x) => {
          const xs = x.polygons[0]![0]!.map((q) => q.x);
          return Math.max(...xs) - Math.min(...xs);
        });
      return Math.min(...larguras);
    };
    // Pilar 20x40: u = 0,20 m (face vista pela seta H) e v = 0,40 m (face vista pela seta B).
    expect(larg('vista-H')).toBeCloseTo(0.2, 6);
    expect(larg('vista-B')).toBeCloseTo(0.4, 6);
  });
});

describe('item 2: bloco sobre estacas usa o total da tabela nas duas chamadas', () => {
  it('2 estacas: FV 12 N3 e FH 82 N4; 3 estacas: FV 18 N3 e FH 123 N4; tabela, peso e comprimento coerentes', () => {
    const blocos = Object.values(vitrine.elements).filter(isFooting).filter((f) => footingShapeDims(footingTypeMap(vitrine)[f.typeId]!).shape === 'blocoEstaca');
    const de = (n: number) => blocos.find((f) => (footingTypeMap(vitrine)[f.typeId]!.piles ?? []).length === n)!;
    for (const [n, esperado] of [[2, { qtd: 82, n3: 12, peso: 25.08, comp: 102.5 }], [3, { qtd: 123, n3: 18, peso: 37.62, comp: 153.75 }]] as const) {
      const b = de(n);
      const d = detalharBloco(vitrine, b.id, PT);
      const vista = d.desenhos.find((x) => /^estaca-\d+-vista$/.test(x.id))!;
      const ts = textos(vista);
      expect(ts, `${n} estacas N3`).toContain(`FV: ${esperado.n3} N3 ø12,5 C=863`);
      expect(ts, `${n} estacas N4`).toContain(`FH: ${esperado.qtd} N4 ø6,3 c/20 C=125`);
      const pos = posicoesComBarrasDoElemento(vitrine, b.id).map((p) => p.posicao);
      const n4 = pos.find((p) => p.papel === 'estribo')!;
      expect(n4.quantidade).toBe(esperado.qtd);
      expect(n4.quantidadeTotal).toBe(esperado.qtd);
      expect(n4.comprimentoUnitarioCm).toBe(125);
      expect(n4.comprimentoTotalM).toBeCloseTo(esperado.comp, 6);
      expect(n4.pesoTotalKg).toBeCloseTo(esperado.peso, 2);
    }
    // A estaca isolada mantém a quantidade da própria tabela (uma estaca só).
    const iso = detalharEstaca(E.project, 'e1', PT);
    const vistaIso = des(iso, 'vista');
    const fh = textos(vistaIso).find((t) => t.startsWith('FH: '))!;
    const posIso = posicoesComBarrasDoElemento(E.project, 'e1').map((p) => p.posicao).find((p) => p.papel === 'estribo')!;
    expect(fh.startsWith(`FH: ${posIso.quantidade} N`)).toBe(true);
  });
});

describe('item 3: marcas agrupadas em ordem natural', () => {
  it('B1=B2=B3 e S1=S3=S6=S7=S8=S9 no título, no painel e na prancha', () => {
    expect(tituloDeIguais('B3', ['B1', 'B2'])).toBe('B1=B2=B3');
    expect(tituloDeIguais('S3', ['S1', 'S6', 'S7', 'S8', 'S9'])).toBe('S1=S3=S6=S7=S8=S9');
    const gb = gruposDePecasIguais(vitrine);
    const idB3 = Object.values(vitrine.elements).filter(isFooting).find((f) => lajeMarca(f) === 'B3')!.id;
    expect(gb.porId.get(idB3)?.marcas).toEqual(['B1', 'B2', 'B3']);
    expect(marcasIguaisDoElemento(vitrine, idB3)).toEqual(['B1', 'B2']);
    const idS1 = Object.values(vitrine.elements).filter(isFooting).find((f) => lajeMarca(f) === 'S1')!.id;
    expect(gb.porId.get(idS1)?.marcas).toEqual(['S1', 'S3', 'S6', 'S7', 'S8', 'S9']);
    const db = detalharBloco(vitrine, idB3, { ...PT, marcasIguais: marcasIguaisDoElemento(vitrine, idB3) });
    expect(db.desenhos.flatMap(textos).some((t) => t.startsWith('B1=B2=B3'))).toBe(true);
    const ds = detalharSapata(vitrine, idS1, { ...PT, marcasIguais: marcasIguaisDoElemento(vitrine, idS1) });
    expect(ds.desenhos.flatMap(textos).some((t) => t.startsWith('S1=S3=S6=S7=S8=S9'))).toBe(true);
  });
});

describe('item 4: três plantas do bloco com o nome da camada nos 7 idiomas', () => {
  it('arranque, tirante e estribo identificados na lista e no título impresso', () => {
    const blocos = Object.values(vitrine.elements).filter(isFooting).filter((f) => footingShapeDims(footingTypeMap(vitrine)[f.typeId]!).shape === 'blocoEstaca');
    const b = blocos.find((f) => {
      const d = detalharBloco(vitrine, f.id, PT);
      return d.desenhos.some((x) => x.id === 'planta-tirante') && d.desenhos.some((x) => x.id === 'planta-estribo');
    })!;
    const nomes = {
      pt: ['Arranque', 'Tirante', 'Estribo'],
      en: ['Starter bars', 'Tie', 'Stirrup'],
      es: ['Arranque', 'Tirante', 'Estribo'],
      de: ['Anschlusseisen', 'Zugband', 'Bügel'],
      fr: ['Attente', 'Tirant', 'Cadre'],
      it: ['Ripresa', 'Tirante', 'Staffa'],
      pl: ['Wypusty', 'Ściąg', 'Strzemię'],
    } as const;
    const ids = ['planta', 'planta-tirante', 'planta-estribo'];
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      const d = detalharBloco(vitrine, b.id, { lang, perfil: 'cor' });
      for (let i = 0; i < 3; i++) {
        const plano = des(d, ids[i]!);
        expect(plano.titulo, `${lang} ${ids[i]}`).toContain(nomes[lang][i]!);
        expect(textos(plano), `${lang} ${ids[i]}`).toContain(nomes[lang][i]!);
      }
    }
  });
});

describe('item 5: barras das seções com diâmetro real/mínimo legível e contorno escuro', () => {
  const raioPaperMm = (d: DesenhoDetalhe, stroke: DesenhoDetalhe['lista']['strokes'][number]): number => {
    const cx = stroke.pts.reduce((s, q) => s + q.x, 0) / stroke.pts.length;
    const cy = stroke.pts.reduce((s, q) => s + q.y, 0) / stroke.pts.length;
    const r = Math.max(...stroke.pts.map((q) => Math.hypot(q.x - cx, q.y - cy)));
    return (r * 1000) / d.escala;
  };
  it('pilar, estaca e viga: contorno escuro e diâmetro mínimo de 0,8 mm sem mudar o centro', () => {
    const pilar = des(detalharPilar(E.project, 'p1', PT), 'secao-lance-1');
    const contPilar = pilar.lista.strokes.filter((s) => s.role === 'barra' && s.closed && s.pts.length === 16);
    expect(contPilar).toHaveLength(4);
    for (const s of contPilar) {
      expect(s.color).toBe('#111111');
      expect(raioPaperMm(pilar, s)).toBeCloseTo(0.5, 5); // Ø10 a 1:10
    }
    const estaca = des(detalharEstaca(E.project, 'e1', PT), 'secao');
    const contEst = estaca.lista.strokes.filter((s) => s.role === 'barra' && s.closed && s.pts.length === 16);
    expect(contEst.length).toBeGreaterThan(0);
    for (const s of contEst) {
      expect(s.color).toBe('#111111');
      expect(raioPaperMm(estaca, s)).toBeGreaterThanOrEqual(0.4 - 1e-6);
    }
    const viga = des(detalharViga(projetoDeTeste(), 'v1', PT), 'corte-A');
    const contViga = viga.lista.strokes.filter((s) => s.role === 'barra' && s.closed && s.pts.length === 20);
    expect(contViga.length).toBeGreaterThanOrEqual(7);
    for (const s of contViga) {
      expect(s.color).toBe('#111111');
      expect(raioPaperMm(viga, s)).toBeGreaterThanOrEqual(0.4 - 1e-6);
    }
  });
});

describe('item 6: laje sem texto sobre linhas nem barra dentro do círculo', () => {
  it('LJ1/LJ5: chamadas não cruzam linhas de corte; LJ2: viga fora das cotas e da marca B; LJ4/LJ5: círculo sem barra', () => {
    for (const marca of ['LJ1', 'LJ5']) {
      const d = detalharLaje(inteira, lajeDeMarca(marca), PT);
      for (const plano of d.desenhos.filter((x) => /^planta-(positiva|negativa)-/.test(x.id))) {
        const linhas = plano.lista.strokes.filter((s) => s.role === 'simbolo-corte');
        for (const l of plano.lista.labels.filter((x) => /^\d+ N\d+ /.test(x.text))) {
          const c = caixaDoLabel(plano, l);
          for (const s of linhas) for (let i = 0; i + 1 < s.pts.length; i++) expect(segCruzaCaixa(s.pts[i]!, s.pts[i + 1]!, c), `${marca} ${plano.id} ${l.text}`).toBe(false);
        }
      }
    }
    {
      const d = detalharLaje(inteira, lajeDeMarca('LJ2'), PT);
      for (const plano of d.desenhos.filter((x) => /^planta-(positiva|negativa)-/.test(x.id))) {
        const labels = plano.lista.labels;
        for (let i = 0; i < labels.length; i++) for (let j = i + 1; j < labels.length; j++) expect(cruza(caixaDoLabel(plano, labels[i]!), caixaDoLabel(plano, labels[j]!)), `${plano.id} ${labels[i]!.text} × ${labels[j]!.text}`).toBe(false);
        for (const l of labels.filter((x) => /^V\d+ /.test(x.text))) {
          const c = caixaDoLabel(plano, l);
          for (const s of plano.lista.strokes.filter((x) => x.role === 'simbolo-corte')) for (let i = 0; i + 1 < s.pts.length; i++) expect(segCruzaCaixa(s.pts[i]!, s.pts[i + 1]!, c), `${plano.id} ${l.text}`).toBe(false);
        }
      }
    }
    for (const marca of ['LJ4', 'LJ5']) {
      const d = detalharLaje(inteira, lajeDeMarca(marca), PT);
      for (const plano of d.desenhos.filter((x) => /^planta-(positiva|negativa)-/.test(x.id))) {
        const circ = plano.lista.strokes.find((s) => s.role === 'contorno-concreto' && s.closed && s.pts.length >= 20)!;
        const cx = circ.pts.reduce((s, q) => s + q.x, 0) / circ.pts.length;
        const cy = circ.pts.reduce((s, q) => s + q.y, 0) / circ.pts.length;
        const r = Math.max(...circ.pts.map((q) => Math.hypot(q.x - cx, q.y - cy)));
        for (const s of plano.lista.strokes.filter((x) => x.role === 'barra' || x.role === 'barra-negativa')) {
          for (let i = 0; i + 1 < s.pts.length; i++) {
            const a = s.pts[i]!;
            const b = s.pts[i + 1]!;
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const l2 = dx * dx + dy * dy;
            const t = l2 < 1e-12 ? 0 : Math.max(0, Math.min(1, ((cx - a.x) * dx + (cy - a.y) * dy) / l2));
            const dmin = Math.hypot(cx - (a.x + dx * t), cy - (a.y + dy * t));
            expect(dmin, `${marca} ${plano.id}`).toBeGreaterThan(r);
          }
        }
      }
    }
  });
});

describe('item 7: laje com barra emendada mostra as duas peças com o transpasse', () => {
  it('LJ5: 80 barras de 653 cm em 1280 cm desenham as duas metades sobrepostas', () => {
    const plano = des(detalharLaje(inteira, lajeDeMarca('LJ5'), PT), 'planta-positiva-x');
    const barras = plano.lista.strokes.filter((s) => s.role === 'barra').map((s) => s.pts.filter((q) => Math.abs(q.y - s.pts[0]!.y) < 1e-9));
    expect(barras).toHaveLength(2);
    const faixas = barras.map((pts) => ({ min: Math.min(...pts.map((q) => q.x)), max: Math.max(...pts.map((q) => q.x)) })).sort((a, b) => a.min - b.min);
    expect(faixas[0]!.min).toBeCloseTo(0.029, 3);
    expect(faixas[0]!.max).toBeCloseTo(6.56, 3);
    expect(faixas[1]!.min).toBeCloseTo(6.24, 3);
    expect(faixas[1]!.max).toBeCloseTo(12.771, 3);
    expect(faixas[0]!.max - faixas[1]!.min).toBeCloseTo(0.32, 3);
    expect(textos(plano)).toContain('80 N3 ø8,0 c/15 C=653');
    // O 3D vem das mesmas barras: duas peças por linha, sobrepostas em 40 diâmetros.
    const pecas = barrasDoElemento(inteira, lajeDeMarca('LJ5')).filter((b) => b.emenda !== undefined && Math.round(b.comprimentoM * 100) === 653);
    expect(pecas).toHaveLength(80);
    for (const emenda of new Set(pecas.map((b) => b.emenda))) {
      const [a, b] = pecas.filter((q) => q.emenda === emenda).map((q) => [Math.min(...q.pontos.map((v) => v[0])), Math.max(...q.pontos.map((v) => v[0]))]).sort((x, y) => x[0]! - y[0]!);
      expect(a![1]! - b![0]!).toBeCloseTo(0.32, 3);
    }
    expect(textos(des(detalharLaje(inteira, lajeDeMarca('LJ5'), PT), 'tabela-ferros'))).toContain('80');
  });
});

describe('item 9: escada ESC-01', () => {
  const escada = (): DetalheElemento => detalharEscada(vitrine, 'ESC-01', PT);
  it('barras longitudinais prolongam no apoio com comprimento e tabela corretos', () => {
    const pos = posicoesComBarrasDoElemento(vitrine, 'ESC-01');
    const long = pos.find((p) => p.barra && p.barra.pontos.length === 5)!;
    // Largura útil entre as barras de canto de cerca de 1,08 m: teto(1,08 / 0,15) + 1 = 9 (com 8 ficariam a 15,4 cm).
    expect(long.posicao.quantidade).toBe(9);
    expect(long.posicao.comprimentoUnitarioCm).toBe(659);
    const pts = long.barra!.pontos;
    // Saída no baldrame: trecho deitado no fundo da viga, subida e o lance inclinado.
    expect(pts[0]![1]).toBeCloseTo(7.129, 3);
    expect(pts[1]![1]).toBeCloseTo(7.049, 3);
    expect(pts[0]![2]).toBeCloseTo(-0.521, 3);
    expect(pts[1]![2]).toBeCloseTo(-0.521, 3);
    expect(pts[2]![1]).toBeCloseTo(7.049, 3);
    expect(pts[2]![2]).toBeCloseTo(-0.2707, 3);
    // Chegada na viga: a barra entra inclinada e dobra para cima dentro dela.
    expect(pts[3]![1]).toBeCloseTo(12.271, 3);
    expect(pts[4]![1]).toBeCloseTo(12.271, 3);
    expect(pts[3]![2]).toBeCloseTo(2.8304, 3);
    expect(pts[4]![2]).toBeCloseTo(3.021, 3);
    const tab = textos(des(escada(), 'tabela-ferros'));
    expect(tab).toContain('659');
  });
  it('corte A-A: degraus em concreto, uma barra contínua, N1 em pontos e cotas de piso/espelho/laje', () => {
    const c = des(escada(), 'corte-A');
    const passos = c.lista.fills.filter((f) => f.polygons[0]?.[0]?.length === 3 && f.color === '#a8a8a8');
    // 18 espelhos: o último degrau é o próprio piso de chegada.
    expect(passos).toHaveLength(17);
    const barrasLong = c.lista.strokes.filter((s) => s.role === 'barra');
    expect(barrasLong).toHaveLength(1);
    const principal = barrasLong[0]!.pts;
    expect(Math.min(...principal.map((q) => q.x))).toBeCloseTo(-0.121, 3);
    expect(Math.max(...principal.map((q) => q.x))).toBeCloseTo(5.101, 3);
    const fim = principal[principal.length - 1]!;
    const ant = principal[principal.length - 2]!;
    expect(fim.x).toBeCloseTo(ant.x, 6);
    expect(fim.y - ant.y).toBeCloseTo(0.1906, 3);
    const pontos = c.lista.fills.filter((f) => f.polygons[0]?.[0]?.length === 14 && f.color === '#e0b800');
    // 5,73 m inclinados (4,93 m em planta) a c/20: teto(5,73 / 0,20) = 29.
    expect(pontos).toHaveLength(29);
    const ts = textos(c);
    // Piso, espelho e espessura da laje; sem patamar, nenhuma cota de patamar.
    for (const v of ['29', '17,2', '20', '-5', '305']) expect(ts).toContain(v);
    const labels = c.lista.labels;
    const boxes = labels.map((l) => ({ l, c: caixaDoLabel(c, l) }));
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) expect(cruza(boxes[i]!.c, boxes[j]!.c), `${labels[i]!.text} × ${labels[j]!.text}`).toBe(false);
  });
});
