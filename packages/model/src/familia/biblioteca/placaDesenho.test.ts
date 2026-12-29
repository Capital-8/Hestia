import { describe, expect, it } from 'vitest';
import {
  CORES_PLACA,
  ambientePlaca,
  combinacoesPlaca,
  dadosPlacaDesenho,
  desenharPlacaPlanta,
  ehFamiliaPlacaParametrica,
  createEmptyProject,
  formaSimboloCodigoPlaca,
  quantitativosPlacas,
  rotuloLegendaPlaca,
  textoAnotacaoIluminadaPlaca,
  textoDimensoesPlaca,
  type Component,
  type Project,
} from '../../index.ts';
import { familiaDaBiblioteca } from './index.ts';

const familia = (id = 'fam_inc_placa_saida') => structuredClone(familiaDaBiblioteca(id)!);

function componente(id: string, extra: Partial<Component> = {}): Component {
  return {
    id, kind: 'component', familyId: 'fam_inc_placa_saida', typeId: 'p300', levelId: 'lv_0',
    order: 0, x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: id, ...extra,
  };
}

function projeto(componentes: Component[], familias = [familia(), familia('fam_inc_placa_extintor')]): Project {
  const p = createEmptyProject('Placas');
  p.componentFamilies = Object.fromEntries(familias.map((f) => [f.id, structuredClone(f)]));
  for (const c of componentes) p.elements[c.id] = c;
  return p;
}

describe('dados e parâmetros da placa para desenho', () => {
  it('lê conteúdo, textos, tecnologia, face, tamanho, altura e anotação editável', () => {
    const f = familia();
    const d = dadosPlacaDesenho(f, ambientePlaca(f, 'p300', {
      conteudo: 'extintor', texto: 'EXT', texto2: 'EXTINTOR', tecnologia: 'iluminada',
      face: 'dupla', L: 200, A: 100, hInst: 1800, fluxo: 45, potencia: 6, alturaAnot: 1.9,
    }), 'pt')!;
    expect(d.conteudo).toBe('extintor');
    expect(d.texto).toBe('EXT');
    expect(d.texto2).toBe('EXTINTOR');
    expect(d.tecnologia).toBe('iluminada');
    expect(d.face).toBe('dupla');
    expect(d.larguraMm).toBe(200);
    expect(d.alturaMm).toBe(100);
    expect(d.baseMm).toBe(1800);
    expect(d.alturaAnotacaoM).toBe(1.9);
    expect(d.fluxoLm).toBe(45);
    expect(d.potenciaW).toBe(6);
  });

  it('os parâmetros fluxo, potência e altura da anotação existem nas famílias paramétricas', () => {
    const f = familia();
    expect(ehFamiliaPlacaParametrica(f)).toBe(true);
    expect(f.parametros.find((p) => p.id === 'fluxo')?.padrao).toBe(30);
    expect(f.parametros.find((p) => p.id === 'potencia')?.padrao).toBe(3);
    expect(f.parametros.find((p) => p.id === 'alturaAnot')?.padrao).toBe(1.8);
    expect(ehFamiliaPlacaParametrica(structuredClone(familia('fam_inc_placa_extintor')))).toBe(true);
    expect(ehFamiliaPlacaParametrica(undefined)).toBe(false);
  });

  it('anotação da placa iluminada: fluxo (lm), potência (W) e altura (m), editável', () => {
    const f = familia();
    const d = dadosPlacaDesenho(f, ambientePlaca(f, 'p300', { tecnologia: 'iluminada' }), 'pt')!;
    expect(textoAnotacaoIluminadaPlaca(d)).toBe('30 lm · 3 W · 1,80 m');
    const mudado = dadosPlacaDesenho(f, ambientePlaca(f, 'p300', { tecnologia: 'iluminada', fluxo: 50, potencia: 7.5, alturaAnot: 2.5 }), 'pt')!;
    expect(textoAnotacaoIluminadaPlaca(mudado)).toBe('50 lm · 7,5 W · 2,50 m');
    expect(textoAnotacaoIluminadaPlaca({ ...mudado, lang: 'en' })).toBe('50 lm · 7.5 W · 2.50 m');
  });

  it('código e dimensões do símbolo com código', () => {
    expect(textoDimensoesPlaca(300, 150)).toBe('300 × 150 mm');
    expect(formaSimboloCodigoPlaca(2.3)).toBe('circulo'); // base >= 1,80 m
    expect(formaSimboloCodigoPlaca(1.8)).toBe('circulo');
    expect(formaSimboloCodigoPlaca(0.5)).toBe('quadrado'); // base <= 0,50 m
    expect(formaSimboloCodigoPlaca(0.51)).toBe('losango');
    expect(formaSimboloCodigoPlaca(1.79)).toBe('losango');
  });
});

describe('combinações, legenda e quantitativo das placas', () => {
  it('uma linha por combinação conteúdo + tecnologia + face + seta + tamanho; texto diferente não cria linha nova', () => {
    const p = projeto([
      componente('a', { order: 1, values: { texto: 'SAÍDA' } }),
      componente('b', { order: 2, values: { texto: 'EXIT' } }),
      componente('c', { order: 3, values: { tecnologia: 'iluminada' } }),
      componente('d', { order: 4, typeId: 'p400' }),
      componente('e', { order: 5, values: { face: 'dupla' } }),
    ]);
    const combos = combinacoesPlaca(p, { levelId: 'lv_0' });
    expect(combos).toHaveLength(4);
    expect(combos.map((c) => c.numero)).toEqual([1, 2, 3, 4]);
    const fotolum = combos.find((c) => c.tecnologia === 'fotoluminescente' && c.face === 'simples' && c.larguraMm === 300)!;
    expect(fotolum.quantidade).toBe(2);
    expect(fotolum.componentes).toEqual(['a', 'b']);
    expect(combos.filter((c) => c.tecnologia === 'iluminada')).toHaveLength(1);
    expect(combos.filter((c) => c.face === 'dupla')).toHaveLength(1);
    expect(combos.filter((c) => c.larguraMm === 400 && c.alturaMm === 200)).toHaveLength(1);
  });

  it('seta faz parte da combinação e aparece no rótulo da legenda nos sete idiomas', () => {
    const p = projeto([
      componente('dir', { order: 1, values: { conteudo: 'saida_direita' } }),
      componente('esq', { order: 2, values: { conteudo: 'saida_esquerda' } }),
    ]);
    const combos = combinacoesPlaca(p);
    expect(combos).toHaveLength(2);
    expect(combos.map((c) => c.seta).sort()).toEqual(['direita', 'esquerda']);
    expect(rotuloLegendaPlaca(combos[0]!, 'pt')).toContain('→');
    expect(rotuloLegendaPlaca(combos[0]!, 'en')).toContain('Photoluminescent');
    expect(rotuloLegendaPlaca(combos[0]!, 'es')).toContain('Fotoluminiscente');
    expect(rotuloLegendaPlaca(combos[0]!, 'de')).toContain('Nachleuchtend');
    expect(rotuloLegendaPlaca(combos[0]!, 'fr')).toContain('Photoluminescent');
    expect(rotuloLegendaPlaca(combos[0]!, 'it')).toContain('Fotoluminescente');
    expect(rotuloLegendaPlaca(combos[0]!, 'pl')).toContain('Fotoluminescencyjny');
    for (const c of combos) expect(rotuloLegendaPlaca(c, 'pt')).toMatch(/300 × 150 mm/);
  });

  it('quantitativo por combinação soma a quantidade de cada chave', () => {
    const p = projeto([
      componente('a', { order: 1, values: { conteudo: 'saida_direita' } }),
      componente('b', { order: 2, values: { conteudo: 'saida_direita' } }),
      componente('c', { order: 3, values: { conteudo: 'saida_direita', tecnologia: 'iluminada' } }),
    ]);
    const q = quantitativosPlacas(p, 'pt');
    expect(q.map((l) => [l.numero, l.quantidade])).toEqual([[1, 2], [2, 1]]);
    expect(q[0]!.rotulo).toBe('SAÍDA → · Fotoluminescente · Simples · 300 × 150 mm');
    expect(q[1]!.tecnologia).toBe('iluminada');
  });
});

describe('desenho da placa na planta (geometria pura)', () => {
  it('deitada: face com cores do facePlaca, tamanho de papel fixo, dois pontos de fixação e chamada', () => {
    const f = familia();
    const d = dadosPlacaDesenho(f, ambientePlaca(f, 'p300'), 'pt')!;
    const c = componente('p1');
    const des = desenharPlacaPlanta(c, d, { escala: 100, numero: 3 });
    expect(des.modo).toBe('deitada');
    expect(des.fills.some((q) => q.cor === CORES_PLACA.verde)).toBe(true);
    expect(des.fills.some((q) => q.cor === CORES_PLACA.claroFotoluminescente)).toBe(true);
    expect(des.fixacoes).toHaveLength(2);
    // 7,5 mm de papel a 1:100 = 0,75 m; proporção 300 × 150 = 2:1 → 0,375 m.
    expect(des.larguraModelo).toBeCloseTo(0.75, 9);
    expect(des.alturaModelo).toBeCloseTo(0.375, 9);
    const xs = des.caixa.map((q) => q[0]);
    const ys = des.caixa.map((q) => q[1]);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(0.75, 9);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(0.375, 9);
    expect(des.chamada.numero).toBe(3);
    expect(des.texts.some((t) => t.texto === '3')).toBe(true);
  });

  it('o tamanho é fixo em papel: na escala 1:50 o modelo é a metade do da 1:100', () => {
    const f = familia();
    const d = dadosPlacaDesenho(f, ambientePlaca(f, 'p300'), 'pt')!;
    const c = componente('p1');
    const e100 = desenharPlacaPlanta(c, d, { escala: 100, numero: 1 });
    const e50 = desenharPlacaPlanta(c, d, { escala: 50, numero: 1 });
    expect(e100.larguraModelo).toBeCloseTo(0.75, 9);
    expect(e50.larguraModelo).toBeCloseTo(0.375, 9);
    expect(e50.alturaModelo).toBeCloseTo(0.1875, 9);
  });

  it('placa iluminada acrescenta a anotação editável e a chamada arrastável muda de posição', () => {
    const f = familia();
    const d = dadosPlacaDesenho(f, ambientePlaca(f, 'p300', { tecnologia: 'iluminada', fluxo: 50, potencia: 7, alturaAnot: 2.4 }), 'pt')!;
    const c = componente('p1');
    const des = desenharPlacaPlanta(c, d, { escala: 100, numero: 2 });
    expect(des.chamada.textoIluminada?.texto).toBe('50 lm · 7 W · 2,40 m');
    expect(des.texts.some((t) => t.texto === '50 lm · 7 W · 2,40 m')).toBe(true);
    const movido = desenharPlacaPlanta({ ...c, chamadaPlaca: { x: 5, y: 6 } }, d, { escala: 100, numero: 2 });
    expect(movido.chamada.centro).toEqual([5, 6]);
    expect(movido.texts.find((t) => t.texto === '2')?.at).toEqual([5, 6]);
    expect(des.chamada.centro).not.toEqual([5, 6]);
  });

  it('símbolo com código: forma dividida na horizontal, código em cima, mm embaixo e forma pela altura da base', () => {
    const f = familia();
    const d2300 = dadosPlacaDesenho(f, ambientePlaca(f, 'p300', { hInst: 2300 }), 'pt')!;
    const c = componente('p1');
    const circ = desenharPlacaPlanta(c, d2300, { escala: 100, modo: 'codigo', numero: 1 });
    expect(circ.fills[0]!.anel).toHaveLength(24); // círculo
    expect(circ.texts.map((t) => t.texto)).toEqual(['SAÍDA', '300 × 150 mm', '1']);
    // linha divisória horizontal no meio
    expect(circ.strokes.some((s) => !s.fechado && s.pts.length === 2)).toBe(true);

    const d500 = dadosPlacaDesenho(f, ambientePlaca(f, 'p300', { hInst: 500 }), 'pt')!;
    const quad = desenharPlacaPlanta(c, d500, { escala: 100, modo: 'codigo', numero: 1 });
    expect(quad.fills[0]!.anel).toHaveLength(4); // quadrado
    const d1000 = dadosPlacaDesenho(f, ambientePlaca(f, 'p300', { hInst: 1000 }), 'pt')!;
    const los = desenharPlacaPlanta(c, d1000, { escala: 100, modo: 'codigo', numero: 1 });
    expect(los.fills[0]!.anel).toHaveLength(4); // losango
    // losango tem um vértice no topo (y maior que os demais); quadrado tem dois vértices no topo.
    const ysQuad = quad.fills[0]!.anel.map((p) => p[1]);
    const ysLos = los.fills[0]!.anel.map((p) => p[1]);
    expect(ysQuad.filter((y) => Math.abs(y - Math.max(...ysQuad)) < 1e-9)).toHaveLength(2);
    expect(ysLos.filter((y) => Math.abs(y - Math.max(...ysLos)) < 1e-9)).toHaveLength(1);
  });
});
