import { cortesDaFachada, criarFamiliaCaixaria, dividirVao, type Familia } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import {
  contextoDaFachada,
  corteSobPonto,
  eixoDoCorteNovo,
  opcoesDaPorta,
  opcoesDoGesto,
  receitaCriarCorte,
  receitaDesenharPorta,
  receitaMoverCorte,
  receitaRemoverCorte,
  retanguloDaPortaNoGesto,
  textoCotaCorte,
  textoCotaPorta,
} from './fachadaGestoNucleo.ts';

const tt = (k: string, a?: Record<string, string | number>): string => `${k}${a === undefined ? '' : JSON.stringify(a)}`;

function movel(): Familia {
  const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560 });
  expect(dividirVao(f, 'raiz', 'z', 'proporcional', 0.5)).toBeNull();
  return f;
}

describe('núcleo dos gestos da fachada (compartilhado entre o 3D e a vista frontal)', () => {
  it('contexto: grade em mm com as faces da prateleira e medidas do ambiente', () => {
    const c = contextoDaFachada(movel(), {})!;
    expect(c.grade).toEqual({ xs: [0, 800], zs: [0, 351, 369, 720] });
    expect(c.medidas).toEqual({ L: 800, A: 720, esp: 18 });
    expect(contextoDaFachada({ ...movel(), caixaria: undefined }, {})).toBeNull();
  });

  it('Alt desliga o snap; Shift é 1 mm só ao desenhar a porta', () => {
    expect(opcoesDoGesto({ altKey: false, shiftKey: false }, 'fachada_porta')).toEqual({ snap: true, fino: false });
    expect(opcoesDoGesto({ altKey: true, shiftKey: false }, 'fachada_porta')).toEqual({ snap: false, fino: false });
    expect(opcoesDoGesto({ altKey: false, shiftKey: true }, 'fachada_porta')).toEqual({ snap: true, fino: true });
    expect(opcoesDoGesto({ altKey: false, shiftKey: true }, 'fachada_dividir')).toEqual({ snap: true, fino: false });
  });

  it('opções da porta vêm do estado; sobreposição e folga só entram quando escolhidas', () => {
    expect(opcoesDaPorta({ folhasDesenho: 2, ladoDesenho: 'direita', sobreposicaoDesenho: null, folgaDesenho: null })).toEqual({ folhas: 2, abre: 'direita' });
    expect(opcoesDaPorta({ folhasDesenho: 1, ladoDesenho: 'esquerda', sobreposicaoDesenho: 'meia', folgaDesenho: 3 })).toEqual({ folhas: 1, abre: 'esquerda', sobreposicao: 'meia', folga: 3 });
  });

  it('eixo do corte novo: o do painel, invertido com Shift', () => {
    expect(eixoDoCorteNovo('z', false)).toBe('z');
    expect(eixoDoCorteNovo('z', true)).toBe('x');
    expect(eixoDoCorteNovo('x', false)).toBe('x');
    expect(eixoDoCorteNovo('x', true)).toBe('z');
  });

  it('corte sob o ponto: o mais perto entre os dois eixos, dentro da tolerância', () => {
    const cortes = [{ id: 'a', eixo: 'x' as const, posMm: 400 }, { id: 'b', eixo: 'z' as const, posMm: 200 }];
    expect(corteSobPonto(cortes, { xMm: 405, zMm: 500 })?.id).toBe('a');
    expect(corteSobPonto(cortes, { xMm: 100, zMm: 203 })?.id).toBe('b');
    expect(corteSobPonto(cortes, { xMm: 404, zMm: 201 })?.id).toBe('b');
    expect(corteSobPonto(cortes, { xMm: 100, zMm: 100 })).toBeNull();
    expect(corteSobPonto(cortes, { xMm: 100, zMm: 190 }, 5)).toBeNull();
  });

  it('retângulo da porta no gesto: testa numa cópia e devolve o motivo; a caixaria não muda', () => {
    const f = movel();
    const c = contextoDaFachada(f, {})!;
    const antes = JSON.stringify(f.caixaria);
    const bom = retanguloDaPortaNoGesto(c, { xMm: 100, zMm: 100 }, { xMm: 697, zMm: 603 }, { altKey: false, shiftKey: false }, { folhas: 1 });
    expect(bom).toEqual({ ret: { x0: 100, x1: 700, z0: 100, z1: 600 }, erro: null });
    const ruim = retanguloDaPortaNoGesto(c, { xMm: 100, zMm: 100 }, { xMm: 110, zMm: 110 }, { altKey: false, shiftKey: false }, { folhas: 1 });
    expect(ruim.erro).not.toBeNull();
    expect(JSON.stringify(f.caixaria)).toBe(antes);
  });

  it('textos de cota usam as chaves do 3D', () => {
    const c = contextoDaFachada(movel(), {})!;
    const p = textoCotaPorta(tt, { x0: 100, x1: 700, z0: 100, z1: 600 }, c.grade);
    expect(p).toBe('famf_fach_cota_porta{"l":600,"a":500,"x":100,"z":100,"d":100,"tp":120}');
    expect(textoCotaCorte(tt, 'z', 200, c.grade, false)).toBe('famf_fach_cota_corte_z{"pos":200,"a":200,"b":151}');
    expect(textoCotaCorte(tt, 'x', 100, c.grade, true)).toBe('famf_fach_cota_corte_x{"pos":100,"a":100,"b":700} · famf_fach_arraste_mover');
  });

  it('receitas de corte: criar, mover e remover gravam na família e devolvem o motivo quando recusam', () => {
    const f = movel();
    const c = contextoDaFachada(f, {})!;
    expect(receitaCriarCorte('z', 200, c.medidas)(f)).toBeNull();
    const corte = cortesDaFachada(f.caixaria!, c.medidas).find((x) => x.eixo === 'z' && x.posMm === 200)!;
    expect(receitaMoverCorte(corte.id, 5000, c.medidas)(f)).toBe('o corte não pode passar por outra linha');
    expect(receitaMoverCorte(corte.id, 250, c.medidas)(f)).toBeNull();
    expect(cortesDaFachada(f.caixaria!, c.medidas).map((x) => x.posMm)).toEqual([250]);
    expect(receitaRemoverCorte(corte.id, c.medidas)(f)).toBeNull();
    expect(cortesDaFachada(f.caixaria!, c.medidas)).toEqual([]);
    expect(receitaCriarCorte('z', 200, c.medidas)({ ...f, caixaria: undefined })).toBe('família sem caixaria');
  });

  it('receita da porta: grava e entrega o id da porta criada; recusa retângulo pequeno sem mudar nada', () => {
    const f = movel();
    const c = contextoDaFachada(f, {})!;
    let id: string | undefined;
    expect(receitaDesenharPorta({ x0: 0, x1: 800, z0: 0, z1: 351 }, { folhas: 1 }, c.medidas, (novo) => { id = novo; })(f)).toBeNull();
    expect(id).toBeDefined();
    expect(f.caixaria!.frentes!.frentes.map((x) => x.id)).toEqual([id]);
    const antes = JSON.stringify(f.caixaria);
    expect(receitaDesenharPorta({ x0: 0, x1: 5, z0: 0, z1: 5 }, { folhas: 1 }, c.medidas)(f)).toBe('o retângulo é pequeno demais: mínimo de 40 × 40 mm');
    expect(JSON.stringify(f.caixaria)).toBe(antes);
  });
});
