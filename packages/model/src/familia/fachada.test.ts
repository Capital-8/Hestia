import { describe, expect, it } from 'vitest';
import { criarFamiliaCaixaria, dividirVaoEmIguais, garantirCaixaria } from './caixaria.ts';
import { preencherVao } from './caixariaEstrutura.ts';
import { sincronizarCaixaria } from './caixariaCompilar.ts';
import { compilarFrentes } from './caixariaFrentesCompilar.ts';
import { tentar } from './expressao.ts';
import {
  ajustarPortaDaFachada,
  apagarParteFachada,
  cortesDaFachada,
  desenharPortaNaFachada,
  dividirFachada,
  dividirParteFachada,
  espacosComPortaPropria,
  gavetasAtrasDePortas,
  mesclarPartesFachada,
  migrarPortasDosEspacos,
  moverCorteFachada,
  parteNaPosicao,
  removerCorteFachada,
  resolverBordaNaGrade,
  retanguloFinalDaFrente,
  snapCorteFachada,
} from './fachada.ts';
import { gradeDaCaixaria } from './frentesModulo.ts';
import { definirMedidaFinal } from './medidasFinais.ts';
import type { Familia, Peca } from './tipos.ts';
import type { Caixaria } from './tiposCaixaria.ts';

// Estante 800 × 2100 × 560 com 5 prateleiras (6 partes): grade z = [0, 347, 365, 694, 712, 1041, 1059, 1388, 1406, 1735, 1753, 2100].
// Faixas das prateleiras: 347-365, 694-712, 1041-1059, 1388-1406, 1735-1753. Armário 800 × 720 com divisória central: x = [0, 391, 409, 800].
// Todos os valores abaixo foram calculados à mão.

const P = 560;
const ESP = 18;

function estante(): { f: Familia; cx: Caixaria; m: { L: number; A: number; esp: number } } {
  const f = criarFamiliaCaixaria();
  expect(definirMedidaFinal(f, 'A', 2100)).toBeNull();
  expect(dividirVaoEmIguais(f, 'raiz', 'z', 6)).toBeNull();
  return { f, cx: garantirCaixaria(f), m: { L: 800, A: 2100, esp: ESP } };
}

function armario(): { f: Familia; cx: Caixaria; m: { L: number; A: number; esp: number } } {
  const f = criarFamiliaCaixaria();
  expect(dividirVaoEmIguais(f, 'raiz', 'x', 2)).toBeNull();
  return { f, cx: garantirCaixaria(f), m: { L: 800, A: 720, esp: ESP } };
}

const valores = (formulas: readonly string[], L: number, A: number): number[] =>
  formulas.map((src) => {
    const r = tentar(src, { L, A, P, esp: ESP });
    if (!r.ok) throw new Error(r.erro.message);
    return Number(r.valor);
  });

const doBloco = (pecas: readonly Peca[]): Peca[] => pecas.filter((p) => p.id.startsWith('cx_frente_'));

describe('snap dos cortes da fachada', () => {
  const xs = [0, 391, 409, 800];
  it('gruda na face da divisória, na borda e na grade de 10 mm', () => {
    expect(snapCorteFachada(397, xs)).toEqual({ valorMm: 391, origem: 'linha' });
    expect(snapCorteFachada(5, xs)).toEqual({ valorMm: 0, origem: 'borda' });
    expect(snapCorteFachada(204, xs)).toEqual({ valorMm: 200, origem: 'grade' });
    expect(snapCorteFachada(206, xs)).toEqual({ valorMm: 210, origem: 'grade' });
  });
  it('Alt desliga o snap (0,1 mm) e Shift usa grade de 1 mm', () => {
    expect(snapCorteFachada(204.37, xs, { snap: false })).toEqual({ valorMm: 204.4, origem: 'livre' });
    expect(snapCorteFachada(204.37, xs, { grade: 1 })).toEqual({ valorMm: 204, origem: 'grade' });
  });
});

describe('resolverBordaNaGrade', () => {
  const zs = [0, 347, 365, 694, 712, 2100];
  it('início dentro da faixa vai para a face de cima; fim vai para a face de baixo', () => {
    expect(resolverBordaNaGrade(zs, ESP, 355, 'ini')).toEqual({ indice: 2, valorMm: 365 });
    expect(resolverBordaNaGrade(zs, ESP, 355, 'fim')).toEqual({ indice: 1, valorMm: 347 });
  });
  it('início exatamente na face de baixo da faixa pula a faixa; fim na face de cima também', () => {
    expect(resolverBordaNaGrade(zs, ESP, 347, 'ini').indice).toBe(2);
    expect(resolverBordaNaGrade(zs, ESP, 365, 'fim').indice).toBe(1);
  });
  it('posição livre pede corte novo', () => {
    expect(resolverBordaNaGrade(zs, ESP, 500, 'ini')).toEqual({ indice: null, valorMm: 500 });
  });
});

describe('desenhar porta', () => {
  it('UMA porta alta cobrindo 5 prateleiras: 796 × 2096 em x 2, z 2, sem criar corte nem mexer no interior', () => {
    const { f, cx, m } = estante();
    const r = desenharPortaNaFachada(cx, { x0: 0, x1: 800, z0: 0, z1: 2100 }, { folhas: 1, abre: 'direita' }, m);
    expect(r.erro).toBeNull();
    expect(cx.frentes!.linhasExtras).toEqual([]);
    expect(cx.frentes!.frentes).toHaveLength(1);
    expect(cx.frentes!.frentes[0]).toMatchObject({ tipo: 'porta', folhas: 1, abre: 'direita', area: { c0: 0, c1: 0, r0: 0, r1: 10 } });
    sincronizarCaixaria(f);
    const portas = doBloco(f.pecas);
    expect(portas).toHaveLength(1);
    expect(valores(portas[0]!.origem, 800, 2100)).toEqual([2, -18, 2]);
    expect(valores(portas[0]!.tamanho, 800, 2100)).toEqual([796, 2096]);
    expect(f.pecas.filter((p) => p.papel === 'prateleira')).toHaveLength(5);
  });

  it('porta cobrindo 3 prateleiras (z 100 a 1400): cria 1 corte em 100; a borda em 1388 cai na face da prateleira; altura 1295', () => {
    const { f, cx, m } = estante();
    const r = desenharPortaNaFachada(cx, { x0: 0, x1: 800, z0: 100, z1: 1400 }, { folhas: 1 }, m);
    expect(r.erro).toBeNull();
    expect(cortesDaFachada(cx, m)).toEqual([{ id: 'corte-z-1', eixo: 'z', posMm: 100 }]);
    const fr = cx.frentes!.frentes[0]!;
    expect(fr.area).toMatchObject({ c0: 0, c1: 0, r0: 1, r1: 7 });
    const rf = retanguloFinalDaFrente(cx, fr, m)!;
    expect([rf.x0, rf.x1, rf.z0]).toEqual([2, 798, 101]);
    expect(rf.z1).toBeCloseTo(1396, 2);
    sincronizarCaixaria(f);
    const [porta] = doBloco(f.pecas);
    expect(valores(porta!.origem, 800, 2100)[2]).toBe(101);
    expect(valores(porta!.tamanho, 800, 2100)[0]).toBe(796);
    expect(valores(porta!.tamanho, 800, 2100)[1]).toBeCloseTo(1295, 2);
    // As 3 prateleiras de dentro (faixas 347, 694, 1041) ficam atrás da mesma porta.
    expect(fr.area.r0 <= 2 && 6 <= fr.area.r1).toBe(true);
  });

  it('2 portas numa região que atravessa a divisória (x 200 a 600, z 100 a 600): cortes em x 200 e 600, folhas de 198,5', () => {
    const { f, cx, m } = armario();
    const r = desenharPortaNaFachada(cx, { x0: 200, x1: 600, z0: 100, z1: 600 }, { folhas: 2 }, m);
    expect(r.erro).toBeNull();
    expect(cortesDaFachada(cx, m).map((c) => `${c.eixo}${c.posMm}`).sort()).toEqual(['x200', 'x600', 'z100', 'z600']);
    expect(retanguloFinalDaFrente(cx, cx.frentes!.frentes[0]!, m)).toEqual({ x0: 201, x1: 599, z0: 101, z1: 599 });
    sincronizarCaixaria(f);
    const portas = doBloco(f.pecas);
    expect(portas).toHaveLength(2);
    expect(portas.map((p) => valores(p.origem, 800, 720)[0])).toEqual([201, 400.5]);
    expect(portas.map((p) => valores(p.tamanho, 800, 720)[0])).toEqual([198.5, 198.5]);
    expect(portas.map((p) => p.nome)).toEqual(['Porta esquerda', 'Porta direita']);
  });

  it('3 folhas: cada uma com 264,667 mm numa porta de 796', () => {
    const { f, cx, m } = estante();
    expect(desenharPortaNaFachada(cx, { x0: 0, x1: 800, z0: 0, z1: 2100 }, { folhas: 3 }, m).erro).toBeNull();
    sincronizarCaixaria(f);
    const portas = doBloco(f.pecas);
    expect(portas).toHaveLength(3);
    for (const p of portas) expect(valores(p.tamanho, 800, 2100)[0]).toBeCloseTo(264.667, 2);
  });

  it('sobreposição e folga por porta: embutida com 3 mm fica em x 21 (18 + 3), y 0 e 758 de largura', () => {
    const { f, cx, m } = armario();
    const r = desenharPortaNaFachada(cx, { x0: 0, x1: 800, z0: 0, z1: 720 }, { folhas: 1, sobreposicao: 'embutida', folga: 3 }, m);
    expect(r.erro).toBeNull();
    sincronizarCaixaria(f);
    const [porta] = doBloco(f.pecas);
    expect(valores(porta!.origem, 800, 720)).toEqual([21, 0, 21]);
    expect(valores(porta!.tamanho, 800, 720)).toEqual([758, 678]);
  });

  it('meia sobreposição com a divisória: duas portas dividem a faixa ao meio, folga de 2 mm entre elas', () => {
    const { f, cx, m } = armario();
    expect(desenharPortaNaFachada(cx, { x0: 0, x1: 391, z0: 0, z1: 720 }, { sobreposicao: 'meia' }, m).erro).toBeNull();
    expect(desenharPortaNaFachada(cx, { x0: 409, x1: 800, z0: 0, z1: 720 }, { sobreposicao: 'meia' }, m).erro).toBeNull();
    sincronizarCaixaria(f);
    const [a, b] = doBloco(f.pecas);
    expect(valores(a!.origem, 800, 720)[0]).toBe(9);
    expect(valores(a!.tamanho, 800, 720)[0]).toBe(391 + 9 - 1 - 9);
    expect(valores(b!.origem, 800, 720)[0]).toBe(401);
    expect(valores(b!.tamanho, 800, 720)[0]).toBe(800 - 9 - 401);
  });

  it('retângulo muito pequeno, folha estreita e cruzar outra porta são recusados sem mudar a caixa', () => {
    const { cx, m } = armario();
    expect(desenharPortaNaFachada(cx, { x0: 0, x1: 20, z0: 0, z1: 720 }, {}, m).erro).toBe('o retângulo é pequeno demais');
    expect(desenharPortaNaFachada(cx, { x0: 0, x1: 300, z0: 0, z1: 720 }, { folhas: 3 }, m).erro).toMatch(/cada folha precisa de pelo menos 150 mm/);
    expect(cx.frentes).toBeUndefined();
    expect(desenharPortaNaFachada(cx, { x0: 0, x1: 300, z0: 0, z1: 720 }, {}, m).erro).toBeNull();
    const antes = JSON.stringify(cx.frentes);
    expect(desenharPortaNaFachada(cx, { x0: 200, x1: 600, z0: 0, z1: 720 }, {}, m).erro).toMatch(/cruza outra porta/);
    expect(JSON.stringify(cx.frentes)).toBe(antes);
  });

  it('desenhar por cima de portas inteiras as substitui', () => {
    const { cx, m } = armario();
    desenharPortaNaFachada(cx, { x0: 0, x1: 391, z0: 0, z1: 720 }, {}, m);
    desenharPortaNaFachada(cx, { x0: 409, x1: 800, z0: 0, z1: 720 }, {}, m);
    expect(cx.frentes!.frentes).toHaveLength(2);
    expect(desenharPortaNaFachada(cx, { x0: 0, x1: 800, z0: 0, z1: 720 }, { folhas: 2 }, m).erro).toBeNull();
    expect(cx.frentes!.frentes).toHaveLength(1);
    expect(cx.frentes!.frentes[0]!.folhas).toBe(2);
  });
});

describe('dividir e mesclar a fachada', () => {
  it('dividirFachada cria o corte; recusa linha repetida, faixa de prateleira e fora da frente', () => {
    const { cx, m } = estante();
    expect(dividirFachada(cx, 'z', 1000, m)).toEqual({ erro: null, id: 'corte-z-1' });
    expect(gradeDaCaixaria(cx, 800, 2100, P, ESP).zs).toContain(1000);
    expect(dividirFachada(cx, 'z', 1000, m).erro).toBe('já existe uma linha neste lugar');
    expect(dividirFachada(cx, 'z', 700, m).erro).toBe('este lugar é a espessura de uma prateleira ou divisória');
    expect(dividirFachada(cx, 'x', 0, m).erro).toBe('o corte precisa ficar dentro da frente');
  });

  it('mover e remover corte', () => {
    const { cx, m } = estante();
    dividirFachada(cx, 'x', 300, m);
    expect(moverCorteFachada(cx, 'corte-x-1', 450, m)).toBeNull();
    expect(cortesDaFachada(cx, m)).toEqual([{ id: 'corte-x-1', eixo: 'x', posMm: 450 }]);
    expect(moverCorteFachada(cx, 'corte-x-1', 800, m)).toBe('o corte não pode passar por outra linha');
    expect(removerCorteFachada(cx, 'corte-x-1', m)).toBeNull();
    expect(cortesDaFachada(cx, m)).toEqual([]);
  });

  it('dividir a parte: a porta alta vira duas, a de cima e a de baixo, com os mesmos ajustes', () => {
    const { cx, m } = estante();
    const { id } = desenharPortaNaFachada(cx, { x0: 0, x1: 800, z0: 0, z1: 2100 }, { sobreposicao: 'meia', abre: 'direita' }, m);
    const r = dividirParteFachada(cx, id!, 'z', 1000, m);
    expect(r.erro).toBeNull();
    const [a, b] = cx.frentes!.frentes;
    expect(a!.sobreposicao).toBe('meia');
    expect(b!.sobreposicao).toBe('meia');
    expect(a!.area.r1 + 1).toBe(b!.area.r0);
    expect(retanguloFinalDaFrente(cx, a!, m)!.z1).toBe(999.0);
    expect(retanguloFinalDaFrente(cx, b!, m)!.z0).toBe(1001.0);
  });

  it('dividir a parte numa prateleira separa nas duas faces dela', () => {
    const { cx, m } = estante();
    const { id } = desenharPortaNaFachada(cx, { x0: 0, x1: 800, z0: 0, z1: 2100 }, {}, m);
    expect(dividirParteFachada(cx, id!, 'z', 700, m).erro).toBeNull();
    const [a, b] = cx.frentes!.frentes;
    expect(a!.area).toMatchObject({ r0: 0, r1: 2 });
    expect(b!.area).toMatchObject({ r0: 4 });
  });

  it('mesclar duas partes devolve uma só; partes que não formam retângulo são recusadas', () => {
    const { cx, m } = estante();
    const { id } = desenharPortaNaFachada(cx, { x0: 0, x1: 800, z0: 0, z1: 2100 }, {}, m);
    const { id: idB } = dividirParteFachada(cx, id!, 'z', 1000, m);
    expect(mesclarPartesFachada(cx, id!, idB!, m).erro).toBeNull();
    expect(cx.frentes!.frentes).toHaveLength(1);
    // O corte em 1000 continua na grade (12 linhas de células): a porta junta cobre todas.
    expect(cx.frentes!.frentes[0]!.area).toMatchObject({ r0: 0, r1: 11 });
    expect(mesclarPartesFachada(cx, id!, id!, m).erro).toBe('frente não existe');
  });

  it('apagar a parte tira a frente e mantém o corte', () => {
    const { cx, m } = estante();
    const { id } = desenharPortaNaFachada(cx, { x0: 0, x1: 800, z0: 100, z1: 1400 }, {}, m);
    expect(apagarParteFachada(cx, id!)).toBeNull();
    expect(cx.frentes!.frentes).toHaveLength(0);
    expect(cortesDaFachada(cx, m)).toHaveLength(1);
  });
});

describe('parte da fachada sob o clique (simulação do hit 3D)', () => {
  it('ponto sobre uma porta devolve a porta; sobre célula aberta, a célula; na faixa da prateleira, a vizinha', () => {
    const { cx, m } = estante();
    desenharPortaNaFachada(cx, { x0: 0, x1: 800, z0: 100, z1: 1400 }, {}, m);
    const sobre = parteNaPosicao(cx, 400, 800, m)!;
    expect(sobre.frente?.tipo).toBe('porta');
    const aberta = parteNaPosicao(cx, 400, 1900, m)!;
    expect(aberta.frente).toBeNull();
    expect(aberta.retangulo).toEqual({ x0: 0, x1: 800, z0: 1753, z1: 2100 });
    const faixa = parteNaPosicao(cx, 400, 1396, m)!;
    expect(faixa.retangulo.z0 === 1406 || faixa.frente !== null).toBe(true);
    expect(parteNaPosicao(cx, 900, 800, m)).toBeNull();
  });
});

describe('migração das portas por espaço', () => {
  it('família antiga não muda sozinha: sem frentes, nenhuma peça de fachada; migrar leva a porta para a fachada com a mesma geometria', () => {
    const f = criarFamiliaCaixaria();
    expect(preencherVao(f, 'raiz', { tipo: 'porta', estilo: 'giro_2', montagem: 'sobreposta' })).toBeNull();
    sincronizarCaixaria(f);
    expect(espacosComPortaPropria(f.caixaria!)).toEqual(['raiz']);
    expect(f.caixaria!.frentes).toBeUndefined();
    expect(doBloco(f.pecas)).toHaveLength(0);
    const antes = f.pecas.filter((p) => p.papel === 'porta').map((p) => ({ x: valores(p.origem, 800, 720)[0], w: valores(p.tamanho, 800, 720)[0] }));
    expect(antes).toHaveLength(2);
    const r = migrarPortasDosEspacos(f.caixaria!, { L: 800, A: 720, esp: ESP });
    expect(r).toEqual({ migradas: 1, ignoradas: 0 });
    sincronizarCaixaria(f);
    expect(espacosComPortaPropria(f.caixaria!)).toEqual([]);
    const depois = doBloco(f.pecas).map((p) => ({ x: valores(p.origem, 800, 720)[0], w: valores(p.tamanho, 800, 720)[0] }));
    expect(depois).toHaveLength(2);
    expect(f.pecas.filter((p) => p.papel === 'porta' && !p.id.startsWith('cx_frente_'))).toHaveLength(0);
    expect(depois[0]!.x).toBeCloseTo(antes[0]!.x!, 2);
    expect(depois[0]!.w).toBeGreaterThan(300);
  });

  it('basculante fica como está (não existe na fachada)', () => {
    const f = criarFamiliaCaixaria();
    preencherVao(f, 'raiz', { tipo: 'porta', estilo: 'basculante', montagem: 'sobreposta' });
    expect(migrarPortasDosEspacos(f.caixaria!, { L: 800, A: 720, esp: ESP })).toEqual({ migradas: 0, ignoradas: 1 });
    expect(f.caixaria!.frentes).toBeUndefined();
  });
});

describe('gaveta por espaço atrás da porta da fachada', () => {
  it('avisa em vez de duplicar: a porta alta cobre a gaveta do espaço de baixo', () => {
    const f = criarFamiliaCaixaria();
    expect(dividirVaoEmIguais(f, 'raiz', 'z', 2)).toBeNull();
    const cx = garantirCaixaria(f);
    const baixo = cx.raiz.filhos![0]!.id;
    expect(preencherVao(f, baixo, { tipo: 'gavetas', quantidade: 2, montagem: 'sobreposta' })).toBeNull();
    const m = { L: 800, A: 720, esp: ESP };
    expect(gavetasAtrasDePortas(cx, m)).toEqual([]);
    expect(desenharPortaNaFachada(cx, { x0: 0, x1: 800, z0: 0, z1: 720 }, {}, m).erro).toBeNull();
    expect(gavetasAtrasDePortas(cx, m)).toEqual([baixo]);
  });
});

describe('ajustar a porta da fachada', () => {
  it('troca sobreposição e folga da porta (embutida com 3 mm: x 21) e limpar volta ao padrão do móvel (x 2)', () => {
    const { f, cx, m } = armario();
    const { id } = desenharPortaNaFachada(cx, { x0: 0, x1: 800, z0: 0, z1: 720 }, {}, m);
    expect(ajustarPortaDaFachada(cx, id!, { sobreposicao: 'embutida', folga: 3 }, m)).toBeNull();
    sincronizarCaixaria(f);
    expect(valores(doBloco(f.pecas)[0]!.origem, 800, 720)).toEqual([21, 0, 21]);
    expect(ajustarPortaDaFachada(cx, id!, {}, m, ['sobreposicao', 'folga'])).toBeNull();
    sincronizarCaixaria(f);
    expect(valores(doBloco(f.pecas)[0]!.origem, 800, 720)).toEqual([2, -18, 2]);
  });
  it('1 → 2 folhas mantém o lado nas de 1 e recusa folha estreita demais; id inexistente é recusado', () => {
    const { cx, m } = armario();
    const { id } = desenharPortaNaFachada(cx, { x0: 0, x1: 391, z0: 0, z1: 720 }, { abre: 'direita' }, m);
    expect(cx.frentes!.frentes[0]!.abre).toBe('direita');
    expect(ajustarPortaDaFachada(cx, id!, { folhas: 2 }, m)).toBeNull();
    expect(cx.frentes!.frentes[0]).toMatchObject({ folhas: 2, correr: false });
    expect(cx.frentes!.frentes[0]!.abre).toBeUndefined();
    expect(ajustarPortaDaFachada(cx, id!, { folhas: 3 }, m)).toMatch(/cada folha precisa/);
    expect(cx.frentes!.frentes[0]!.folhas).toBe(2);
    expect(ajustarPortaDaFachada(cx, 'nada', {}, m)).toBe('frente não existe');
  });
});
