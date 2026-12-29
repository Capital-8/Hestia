import { describe, expect, it } from 'vitest';
import {
  acertarPrimitivo, agruparPrimitivos, alinharPrimitivos, aplicarSnap, caixaDoPrimitivoDesenho, copiarPrimitivos,
  definirAncora, desagruparPrimitivos, distribuirPrimitivos, espelharPrimitivos, estilizarPrimitivos, excluirPrimitivos,
  indicesDoGrupo, linhasDeHachura, moverPrimitivos, normalizarDesenho, primitivoDeFerramenta, reordenarPrimitivos,
  removerAncora, rotacionarPrimitivos, type DesenhoSimbolo,
} from './index.ts';

const base = (primitivos: DesenhoSimbolo['primitivos']): DesenhoSimbolo => ({
  id: 'd', nome: 'D', vistas: ['planta'], plano: 'xy', primitivos,
});

describe('primitivas do editor: normalização e formas novas', () => {
  it('aceita linha, polilinha, retângulo, círculo, arco, elipse, polígono, texto, preenchimento e hachura', () => {
    const d = base([
      { tipo: 'linha', de: [0, 0], ate: [10, 0], traco: 0.35, cor: 'vermelho-preventivo', camada: 2 },
      { tipo: 'polilinha', pontos: [[0, 0], [5, 0], [5, 5]], fechada: true },
      { tipo: 'retangulo', de: [0, 0], ate: [10, 20] },
      { tipo: 'circulo', centro: [1, 1], raio: 2 },
      { tipo: 'arco', centro: [0, 0], raio: 3, deGraus: 0, ateGraus: 180 },
      { tipo: 'elipse', centro: [2, 2], raioX: 4, raioY: 1, rotacaoGraus: 30 },
      { tipo: 'poligono', pontos: [[0, 0], [4, 0], [0, 4]], cor: 'destaque' },
      { tipo: 'texto', posicao: [0, 0], texto: 'A', altura: 1.4 },
      { tipo: 'preenchimento', pontos: [[0, 0], [1, 0], [0, 1]], borda: true, preenchimento: false },
      { tipo: 'hachura', pontos: [[0, 0], [10, 0], [10, 10], [0, 10]], espacamento: 2, anguloGraus: 45 },
    ]);
    const n = normalizarDesenho(d, 'd');
    expect(n).toEqual(d);
    expect(n?.primitivos[0]).toMatchObject({ traco: 0.35, cor: 'vermelho-preventivo', camada: 2 });
  });

  it('recusa texto abaixo de 1,4 mm de papel, cor fora da paleta e campos malformados', () => {
    expect(normalizarDesenho(base([{ tipo: 'texto', posicao: [0, 0], texto: 'A', altura: 1.39 }]), 'd')).toBeNull();
    expect(normalizarDesenho(base([{ tipo: 'texto', posicao: [0, 0], texto: 'A', altura: 1.4 }]), 'd')).not.toBeNull();
    expect(normalizarDesenho(base([{ tipo: 'linha', de: [0, 0], ate: [1, 0], cor: 'roxo' } as never]), 'd')).toBeNull();
    expect(normalizarDesenho(base([{ tipo: 'elipse', centro: [0, 0], raioX: 0, raioY: 2 }]), 'd')).toBeNull();
    expect(normalizarDesenho(base([{ tipo: 'hachura', pontos: [[0, 0], [1, 0], [0, 1]], espacamento: 0 }]), 'd')).toBeNull();
    expect(normalizarDesenho(base([{ tipo: 'linha', de: [0, 0], ate: [1, 0], traco: 0 }]), 'd')).toBeNull();
  });

  it('cria primitivo por ferramenta a partir do arraste (retângulo, círculo, elipse, texto e hachura)', () => {
    expect(primitivoDeFerramenta('retangulo', [1, 2], [5, 7])).toEqual({ tipo: 'retangulo', de: [1, 2], ate: [5, 7] });
    expect(primitivoDeFerramenta('circulo', [0, 0], [3, 4])).toMatchObject({ tipo: 'circulo', centro: [0, 0], raio: 5 });
    expect(primitivoDeFerramenta('elipse', [0, 0], [4, 2])).toEqual({ tipo: 'elipse', centro: [0, 0], raioX: 4, raioY: 2 });
    expect(primitivoDeFerramenta('texto', [1, 1], [1, 1])).toEqual({ tipo: 'texto', posicao: [1, 1], texto: 'A', altura: 1.8 });
    expect(primitivoDeFerramenta('hachura', [0, 0], [4, 4])).toMatchObject({ tipo: 'hachura', espacamento: 1.5, anguloGraus: 45 });
  });

  it('hachura simples recorta linhas paralelas dentro do polígono', () => {
    const linhas = linhasDeHachura([[0, 0], [10, 0], [10, 10], [0, 10]], 2, 0);
    expect(linhas).toHaveLength(4);
    expect(linhas[0]).toEqual([[0, 2], [10, 2]]);
    expect(linhas[3]).toEqual([[0, 8], [10, 8]]);
  });

  it('caixa do primitivo cobre círculo, arco e elipse', () => {
    expect(caixaDoPrimitivoDesenho({ tipo: 'circulo', centro: [1, 2], raio: 3 })).toEqual({ minX: -2, minY: -1, maxX: 4, maxY: 5 });
    expect(caixaDoPrimitivoDesenho({ tipo: 'arco', centro: [0, 0], raio: 2, deGraus: 0, ateGraus: 90 })).toEqual({ minX: -2, minY: -2, maxX: 2, maxY: 2 });
    expect(caixaDoPrimitivoDesenho({ tipo: 'elipse', centro: [0, 0], raioX: 4, raioY: 2 })).toEqual({ minX: -4, minY: -4, maxX: 4, maxY: 4 });
  });
});

describe('captura e acerto no ponto', () => {
  it('grade de 0,25 mm de papel, ortogonal em relação à origem e captura no ponto', () => {
    expect(aplicarSnap([1.13, -0.37], { grade: true })).toEqual([1.25, -0.25]);
    expect(aplicarSnap([1.13, -0.37], { grade: false })).toEqual([1.13, -0.37]);
    expect(aplicarSnap([2.1, 0.4], { grade: true, ortogonal: true, origem: [0, 0] })).toEqual([2, 0]);
    expect(aplicarSnap([2.1, 0.4], { grade: false, ortogonal: true, origem: [0, 0] })).toEqual([2.1, 0]);
    expect(aplicarSnap([5.2, 4.9], { grade: true, ponto: true, referencias: [[5, 5], [20, 20]] })).toEqual([5, 5]);
  });

  it('acerta o primitivo mais acima e o grupo do primitivo clicado', () => {
    const d = agruparPrimitivos(base([
      { tipo: 'linha', de: [0, 0], ate: [10, 0] },
      { tipo: 'linha', de: [0, 5], ate: [10, 5] },
      { tipo: 'retangulo', de: [20, 20], ate: [30, 30] },
    ]), [0, 1]);
    expect(acertarPrimitivo(d.primitivos, [5, 5])).toBe(1);
    expect(acertarPrimitivo(d.primitivos, [25, 25])).toBe(2);
    expect(acertarPrimitivo(d.primitivos, [100, 100])).toBe(-1);
    expect(indicesDoGrupo(d.primitivos, 0)).toEqual([0, 1]);
    expect(indicesDoGrupo(d.primitivos, 2)).toEqual([2]);
    expect(desagruparPrimitivos(d, [0]).primitivos[0]?.grupo).toBeUndefined();
    expect(desagruparPrimitivos(d, [0]).primitivos[1]?.grupo).toBe('g1');
  });
});

describe('modificar: mover, copiar, girar, espelhar, alinhar, distribuir, camada e estilo', () => {
  const d = base([
    { tipo: 'linha', de: [0, 0], ate: [10, 0] },
    { tipo: 'linha', de: [0, 5], ate: [10, 5] },
  ]);

  it('move e copia sem mutar o original', () => {
    const movido = moverPrimitivos(d, [0], 1.5, -2);
    expect(movido.primitivos[0]).toEqual({ tipo: 'linha', de: [1.5, -2], ate: [11.5, -2] });
    expect(d.primitivos[0]).toEqual({ tipo: 'linha', de: [0, 0], ate: [10, 0] });
    const copiado = copiarPrimitivos(d, [0], 0, 10);
    expect(copiado.primitivos).toHaveLength(3);
    expect(copiado.primitivos[2]).toEqual({ tipo: 'linha', de: [0, 10], ate: [10, 10] });
    expect(d.primitivos).toHaveLength(2);
  });

  it('gira retângulo em 90° mantendo retângulo e em 45° virando polilinha fechada', () => {
    const r = base([{ tipo: 'retangulo', de: [1, 0], ate: [2, 1] }]);
    expect(rotacionarPrimitivos(r, [0], 90, [0, 0]).primitivos[0]).toEqual({ tipo: 'retangulo', de: [-1, 1], ate: [0, 2] });
    const g = rotacionarPrimitivos(r, [0], 45, [0, 0]).primitivos[0]!;
    expect(g.tipo).toBe('polilinha');
    if (g.tipo === 'polilinha') { expect(g.fechada).toBe(true); expect(g.pontos).toHaveLength(4); }
    const s = base([{ tipo: 'linha', de: [1, 0], ate: [2, 0] }]);
    expect(rotacionarPrimitivos(s, [0], 90, [0, 0]).primitivos[0]).toEqual({ tipo: 'linha', de: [0, 1], ate: [0, 2] });
  });

  it('espelha linha, arco e elipse em X e em Y', () => {
    const lin = base([{ tipo: 'linha', de: [1, 2], ate: [9, 3] }]);
    expect(espelharPrimitivos(lin, [0], 'x', 0).primitivos[0]).toEqual({ tipo: 'linha', de: [-1, 2], ate: [-9, 3] });
    expect(espelharPrimitivos(lin, [0], 'y', 0).primitivos[0]).toEqual({ tipo: 'linha', de: [1, -2], ate: [9, -3] });
    const arc = base([{ tipo: 'arco', centro: [1, 2], raio: 3, deGraus: 0, ateGraus: 90 }]);
    const mx = espelharPrimitivos(arc, [0], 'x', 0).primitivos[0]!;
    expect(mx).toMatchObject({ tipo: 'arco', centro: [-1, 2], deGraus: 90, ateGraus: 180 });
    const el = base([{ tipo: 'elipse', centro: [2, 0], raioX: 4, raioY: 1, rotacaoGraus: 30 }]);
    expect(espelharPrimitivos(el, [0], 'y', 0).primitivos[0]).toMatchObject({ centro: [2, 0], rotacaoGraus: -30 });
  });

  it('alinha e distribui pela caixa dos selecionados', () => {
    const a = base([
      { tipo: 'linha', de: [0, 0], ate: [1, 0] },
      { tipo: 'linha', de: [5, 10], ate: [7, 10] },
    ]);
    expect(alinharPrimitivos(a, [0, 1], 'esquerda').primitivos[1]).toEqual({ tipo: 'linha', de: [0, 10], ate: [2, 10] });
    expect(alinharPrimitivos(a, [0, 1], 'topo').primitivos[0]).toEqual({ tipo: 'linha', de: [0, 10], ate: [1, 10] });
    const b = base([
      { tipo: 'linha', de: [0, 0], ate: [1, 0] },
      { tipo: 'linha', de: [4, 0], ate: [5, 0] },
      { tipo: 'linha', de: [12, 0], ate: [13, 0] },
    ]);
    const dist = distribuirPrimitivos(b, [0, 1, 2], 'x');
    expect(dist.primitivos[1]).toEqual({ tipo: 'linha', de: [6, 0], ate: [7, 0] });
    expect(dist.primitivos[2]).toEqual({ tipo: 'linha', de: [12, 0], ate: [13, 0] });
  });

  it('ordem de camadas, estilo e exclusão (mantém ao menos um primitivo)', () => {
    const r = reordenarPrimitivos(d, [0], 'frente');
    expect(r.primitivos[1]).toEqual(d.primitivos[0]);
    const t = reordenarPrimitivos(d, [1], 'tras');
    expect(t.primitivos[0]).toEqual(d.primitivos[1]);
    const comCamada = estilizarPrimitivos(d, [0, 1], {});
    const c0 = estilizarPrimitivos(comCamada, [0], { camada: 0 });
    const c1 = estilizarPrimitivos(c0, [1], { camada: 1 });
    const frente = reordenarPrimitivos(c1, [0], 'frente');
    expect(frente.primitivos.map((p) => p.camada)).toEqual([0, 1]);
    expect(frente.primitivos[1]).toMatchObject({ de: [0, 0], ate: [10, 0] });
    const e = estilizarPrimitivos(d, [0], { traco: 0.5, cor: 'meio-tom', camada: 3, tracejado: true });
    expect(e.primitivos[0]).toMatchObject({ traco: 0.5, cor: 'meio-tom', camada: 3, tracejado: true });
    expect(estilizarPrimitivos(e, [0], { traco: undefined }).primitivos[0]?.traco).toBeUndefined();
    expect(excluirPrimitivos(d, [0, 1])).toBe(d);
    expect(excluirPrimitivos(d, [0]).primitivos).toHaveLength(1);
  });
});

describe('pontos de ancoragem', () => {
  it('define, altera direção e remove inserção, ligação e etiqueta', () => {
    let d = base([{ tipo: 'linha', de: [0, 0], ate: [1, 0] }]);
    d = definirAncora(d, 'insercao', [1, 2]);
    d = definirAncora(d, 'ligacao', [3, 4], 90);
    d = definirAncora(d, 'etiqueta', [5, 6]);
    expect(d.ancoras).toEqual({ insercao: [1, 2], ligacao: { ponto: [3, 4], direcaoGraus: 90 }, etiqueta: [5, 6] });
    expect(normalizarDesenho(d, 'd')).toEqual(d);
    const sem = removerAncora(d, 'insercao');
    expect(sem.ancoras).toEqual({ ligacao: { ponto: [3, 4], direcaoGraus: 90 }, etiqueta: [5, 6] });
    const vazio = removerAncora(removerAncora(sem, 'ligacao'), 'etiqueta');
    expect(vazio.ancoras).toBeUndefined();
  });
});
