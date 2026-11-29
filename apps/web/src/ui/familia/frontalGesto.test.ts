import { resolverFamilia } from '@hestia/engine';
import {
  cortesDaFachada,
  criarFamiliaCaixaria,
  desenharPortaNaFachada,
  dividirFachada,
  dividirVao,
  resolverVaosCaixaria,
  sincronizarCaixaria,
  type Familia,
} from '@hestia/model';
import { beforeEach, describe, expect, it } from 'vitest';
import { pontoComSnap, retanguloDoArrasto } from './fachadaDesenho.ts';
import { contextoDaFachada } from './fachadaGestoNucleo.ts';
import { executarPeca } from './familiaPecaAviso.ts';
import { useFamilia } from './familiaStore.ts';
import {
  ControleFrontal,
  chaveDaDicaFrontal,
  decidirCliqueFrontal,
  divisaoMovelNoPonto,
  espessuraDoAmbiente,
  ferramentaDoModo,
  moverDivisaoAte,
  posicaoDaChapaNoVao,
  previaDaInsercao,
  retanguloDeslocado,
  type EfeitoFrontal,
  type EntradaFrontal,
} from './frontalGesto.ts';
import { pecasDoFrontal } from './frontalVista.ts';
import { alvosDeSnap } from './pecaArrasto.ts';
import { gravarEspacoDaDivisao } from './pecaArrastoGravar.ts';

const estado = () => useFamilia.getState();

/** Móvel 800 × 720 × 560 com uma prateleira no meio: prateleira em z 351..369 (grade z = [0, 351, 369, 720]). */
function comPrateleira(): Familia {
  const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560 });
  expect(dividirVao(f, 'raiz', 'z', 'proporcional', 0.5)).toBeNull();
  return f;
}

function entradaDe(f: Familia, parcial: Partial<EntradaFrontal> = {}): EntradaFrontal {
  const r = resolverFamilia(f, {});
  return {
    familia: f,
    env: r.env,
    pecas: r.pecas,
    pecasF: pecasDoFrontal(r.pecas),
    vaos: f.caixaria === undefined ? [] : resolverVaosCaixaria(f, r.env),
    modo: 'selecionar',
    camada: 'caixa',
    alvoSelecao: 'peca',
    vaoSel: null,
    porta: { folhasDesenho: 1, ladoDesenho: 'esquerda', sobreposicaoDesenho: null, folgaDesenho: null },
    eixoCorte: 'z',
    partesDivisao: 1,
    recuoFrente: 0,
    tolMm: 4,
    tt: (k) => String(k),
    ...parcial,
  };
}

const idCriado = (ef: EfeitoFrontal | null): string | undefined => (ef !== null && ef.tipo === 'receita' ? ef.parteCriada?.() : undefined);

/** Grava o efeito como a tela faz (um passo de desfazer). */
function gravar(ef: EfeitoFrontal | null): string | null {
  if (ef === null) return 'sem efeito';
  if (ef.tipo === 'receita') return executarPeca(ef.rotulo, ef.receita);
  if (ef.tipo === 'mover') return gravarEspacoDaDivisao(ef.ctx, ef.espacoMm);
  return 'não grava';
}

beforeEach(() => {
  estado().novaFamilia(comPrateleira());
  estado().ocultar();
});

describe('ferramentas da vista frontal', () => {
  it('cada modo 3D vira um gesto da frontal; as ferramentas só do 3D viram so3d', () => {
    expect(ferramentaDoModo('selecionar')).toBe('selecionar');
    expect(ferramentaDoModo('fachada_porta')).toBe('porta');
    expect(ferramentaDoModo('fachada_dividir')).toBe('dividir');
    expect(ferramentaDoModo('prateleira')).toBe('prateleira');
    expect(ferramentaDoModo('divisoria')).toBe('divisoria');
    for (const m of ['gavetas', 'cabideiro', 'ripado', 'sapateira', 'tampo', 'recorte', 'tamponamento', 'porta', 'frente'] as const) {
      expect(ferramentaDoModo(m), m).toBe('so3d');
    }
  });

  it('a dica muda com a ferramenta e, no Selecionar, com a camada Interior', () => {
    expect(chaveDaDicaFrontal('selecionar', 'caixa')).toBe('famv_dica_selecionar');
    expect(chaveDaDicaFrontal('selecionar', 'interior')).toBe('famv_dica_selecionar_interior');
    expect(chaveDaDicaFrontal('porta', 'fachada')).toBe('famv_dica_porta');
    expect(chaveDaDicaFrontal('so3d', 'caixa')).toBe('famv_dica_so_3d');
  });
});

describe('prateleira e divisória novas: a mesma regra do clique no 3D', () => {
  // Espaço de 684 mm com chapa de 18: valores do teste `calcularPosicaoNoVao` do visualizador.
  it('a cota do início arredonda a 10 mm e início + chapa + fim = extensão', () => {
    for (const z of [123.4, 251.7, 400, 580, 600]) {
      const r = posicaoDaChapaNoVao(0, 684, z, 18);
      expect(r.medidaInicioMm % 10).toBe(0);
      expect(r.medidaInicioMm + 18 + r.medidaFimMm).toBe(684);
    }
    expect(posicaoDaChapaNoVao(0, 684, 251.7, 18).medidaInicioMm).toBe(240);
  });
  it('o imã do meio vence o arredondamento; passo de 1 mm não arredonda; não passa dos extremos', () => {
    expect(posicaoDaChapaNoVao(0, 684, 352, 18)).toEqual({ medidaInicioMm: 333, medidaFimMm: 333 });
    expect(posicaoDaChapaNoVao(0, 684, 251.7, 18, 1).medidaInicioMm).toBe(243);
    expect(posicaoDaChapaNoVao(0, 684, 0, 18).medidaInicioMm).toBe(0);
    const topo = posicaoDaChapaNoVao(0, 684, 684, 18);
    expect(topo.medidaInicioMm).toBeLessThanOrEqual(666);
    expect(topo.medidaFimMm).toBeGreaterThanOrEqual(0);
  });
  it('a espessura vem do ambiente (18 mm sem o parâmetro)', () => {
    expect(espessuraDoAmbiente({})).toBe(18);
    expect(espessuraDoAmbiente({ esp: 15 })).toBe(15);
    expect(espessuraDoAmbiente({ esp: -3 })).toBe(18);
  });

  it('prévia da prateleira no espaço de baixo: chapa a 170 mm do fundo do espaço', () => {
    const e = entradaDe(estado().familia());
    const ins = previaDaInsercao(e.vaos, 'z', { xMm: 400, zMm: 200 }, 18)!;
    expect(ins.posicao.medidaInicioMm).toBe(170);
    expect(ins.ret.z0).toBeCloseTo(188, 2);
    expect(ins.ret.z1).toBeCloseTo(206, 2);
    expect(ins.ret.x0).toBeCloseTo(18, 2);
    expect(ins.ret.x1).toBeCloseTo(782, 2);
  });
  it('a divisória no meio cai nas faces 391 e 409 do armário', () => {
    const e = entradaDe(estado().familia());
    const ins = previaDaInsercao(e.vaos, 'x', { xMm: 400, zMm: 200 }, 18)!;
    expect(ins.ret.x0).toBeCloseTo(391, 2);
    expect(ins.ret.x1).toBeCloseTo(409, 2);
  });
  it('fora de qualquer espaço (na faixa da prateleira) não há prévia', () => {
    const e = entradaDe(estado().familia());
    expect(previaDaInsercao(e.vaos, 'z', { xMm: 400, zMm: 360 }, 18)).toBeNull();
  });
});

describe('mover prateleira na frontal: a mesma regra do arraste no 3D', () => {
  it('só a prateleira ou divisória da caixaria aceita o arraste, e o contexto traz o espaço antes da chapa', () => {
    const e = entradaDe(estado().familia());
    const mov = divisaoMovelNoPonto(e, { xMm: 400, zMm: 360 })!;
    expect(mov.peca.id.startsWith('cx_prat_')).toBe(true);
    expect(mov.ctx.eixo).toBe('z');
    expect(mov.ctx.espacoMm).toBeCloseTo(333, 3);
    // Em cima da lateral não há divisão para mover.
    expect(divisaoMovelNoPonto(e, { xMm: 5, zMm: 360 })).toBeNull();
  });

  it('o ponteiro 100 mm acima leva o espaço a 430 (grade de 10) e Shift usa 1 mm', () => {
    const e = entradaDe(estado().familia());
    const mov = divisaoMovelNoPonto(e, { xMm: 400, zMm: 360 })!;
    const alvos = alvosDeSnap(e.pecas, e.vaos, 2, mov.peca.id);
    const normal = moverDivisaoAte(mov.ctx, alvos, 360, { xMm: 400, zMm: 460 }, { altKey: false, shiftKey: false });
    expect(normal.espacoMm).toBe(430);
    expect(normal.deltaMm).toBeCloseTo(97, 3);
    const fino = moverDivisaoAte(mov.ctx, alvos, 360, { xMm: 400, zMm: 460 }, { altKey: false, shiftKey: true });
    expect(fino.espacoMm).toBe(433);
  });

  it('nunca passa do topo do espaço (vizinhos e bordas)', () => {
    const e = entradaDe(estado().familia());
    const mov = divisaoMovelNoPonto(e, { xMm: 400, zMm: 360 })!;
    const alvos = alvosDeSnap(e.pecas, e.vaos, 2, mov.peca.id);
    const r = moverDivisaoAte(mov.ctx, alvos, 360, { xMm: 400, zMm: 5000 }, { altKey: true, shiftKey: false });
    // span 684 - esp 18 - ESPACO_MINIMO_MM (20) = 646 mm máximo abaixo da chapa
    expect(r.espacoMm).toBe(646);
  });

  it('retângulo deslocado anda só no eixo da divisão', () => {
    const r = { x0: 0, x1: 10, z0: 100, z1: 118 };
    expect(retanguloDeslocado(r, 'z', 50)).toEqual({ x0: 0, x1: 10, z0: 150, z1: 168 });
    expect(retanguloDeslocado(r, 'x', 5)).toEqual({ x0: 5, x1: 15, z0: 100, z1: 118 });
  });

  it('arrastar a prateleira na camada Interior: prévia, soltar grava num passo e desfaz', () => {
    const c = new ControleFrontal();
    const e = entradaDe(estado().familia(), { camada: 'interior', alvoSelecao: 'espaco' });
    c.descer(e, { xMm: 400, zMm: 360 }, 100, 300, {});
    const v = c.mover(e, { xMm: 400, zMm: 460 }, 100, 200, {});
    expect(v.movendo!.pecaId.startsWith('cx_prat_')).toBe(true);
    expect(v.movendo!.ret.z0).toBeCloseTo(448, 2);
    const fim = c.soltar(e, { xMm: 400, zMm: 460 }, 100, 200, {});
    expect(fim.efeito).toMatchObject({ tipo: 'mover', espacoMm: 430 });
    expect(gravar(fim.efeito)).toBeNull();
    const depois = resolverFamilia(estado().familia(), {}).pecas.find((p) => p.id.startsWith('cx_prat_'))!;
    expect(depois.origem[2]! * 1000).toBeCloseTo(448, 2);
    estado().desfazer();
    const antes = resolverFamilia(estado().familia(), {}).pecas.find((p) => p.id.startsWith('cx_prat_'))!;
    expect(antes.origem[2]! * 1000).toBeCloseTo(351, 2);
  });

  it('fora da camada Interior o clique na prateleira só seleciona (não move)', () => {
    const c = new ControleFrontal();
    const e = entradaDe(estado().familia(), { camada: 'caixa', alvoSelecao: 'peca' });
    c.descer(e, { xMm: 400, zMm: 360 }, 100, 300, {});
    const v = c.mover(e, { xMm: 400, zMm: 460 }, 100, 200, {});
    expect(v.movendo).toBeNull();
    expect(c.soltar(e, { xMm: 400, zMm: 460 }, 100, 200, {}).efeito).toBeNull();
  });
});

describe('desenhar porta na frontal = desenhar porta no 3D', () => {
  const ARRASTO = { a: { xMm: 103, zMm: 98 }, b: { xMm: 697, zMm: 603 } };

  it('o mesmo arraste (mm no plano da frente) deixa a mesma fachada que as funções do 3D', () => {
    const f0 = estado().familia();
    // O que o 3D faz: snap do início, retângulo do arraste e `desenharPortaNaFachada` com as opções do estado.
    const c = contextoDaFachada(f0, {})!;
    const inicio = pontoComSnap(ARRASTO.a, c.grade);
    const ret = retanguloDoArrasto({ xMm: inicio.xMm, zMm: inicio.zMm }, ARRASTO.b, c.grade);
    const esperado = structuredClone(f0);
    expect(desenharPortaNaFachada(esperado.caixaria!, ret, { folhas: 1, abre: 'esquerda' }, c.medidas).erro).toBeNull();
    sincronizarCaixaria(esperado);

    // O que a frontal faz: descer, mover, soltar e gravar o efeito.
    const ctl = new ControleFrontal();
    const e = entradaDe(f0, { modo: 'fachada_porta', camada: 'fachada', alvoSelecao: 'fachada' });
    ctl.descer(e, ARRASTO.a, 0, 0, {});
    const v = ctl.mover(e, ARRASTO.b, 200, 200, {});
    expect(v.fantasma).toEqual({ ret, valido: true });
    expect(v.invalido).toBe(false);
    const fim = ctl.soltar(e, ARRASTO.b, 200, 200, {});
    expect(fim.efeito).not.toBeNull();
    expect(gravar(fim.efeito)).toBeNull();
    expect(idCriado(fim.efeito)).toBeDefined();

    const gravada = estado().familia();
    expect(gravada.caixaria!.frentes).toEqual(esperado.caixaria!.frentes);
    expect(gravada.pecas.filter((p) => p.id.startsWith('cx_frente_')).map((p) => p.id)).toEqual(
      esperado.pecas.filter((p) => p.id.startsWith('cx_frente_')).map((p) => p.id),
    );
    expect(gravada.caixaria!.frentes!.origem).toBe('fachada');
    // O corte cai nos cantos do arraste com snap (grade de 10 mm): 100..600 de altura.
    expect(ret).toEqual({ x0: 100, x1: 700, z0: 100, z1: 600 });
  });

  it('um passo de desfazer volta ao móvel sem fachada; a opção de folhas do estado vale', () => {
    const f0 = estado().familia();
    const ctl = new ControleFrontal();
    const e = entradaDe(f0, { modo: 'fachada_porta', porta: { folhasDesenho: 2, ladoDesenho: 'esquerda', sobreposicaoDesenho: null, folgaDesenho: null } });
    ctl.descer(e, { xMm: 0, zMm: 0 }, 0, 0, {});
    const fim = ctl.soltar(e, { xMm: 800, zMm: 351 }, 300, 300, {});
    expect(gravar(fim.efeito)).toBeNull();
    expect(estado().familia().pecas.filter((p) => p.id.startsWith('cx_frente_'))).toHaveLength(2);
    estado().desfazer();
    expect(estado().familia().caixaria!.frentes).toBeUndefined();
    expect(estado().familia().pecas.filter((p) => p.id.startsWith('cx_frente_'))).toHaveLength(0);
  });

  it('um clique sem arrastar põe a porta na parte da frente sob o clique', () => {
    const ctl = new ControleFrontal();
    const e = entradaDe(estado().familia(), { modo: 'fachada_porta' });
    ctl.descer(e, { xMm: 400, zMm: 200 }, 50, 50, {});
    const hover = ctl.mover(e, { xMm: 400, zMm: 200 }, 51, 50, {});
    expect(hover.destaque).toMatchObject({ x0: 0, x1: 800, z0: 0 });
    const fim = ctl.soltar(e, { xMm: 400, zMm: 200 }, 51, 50, {});
    expect(gravar(fim.efeito)).toBeNull();
    const reg = estado().familia().caixaria!.frentes!;
    expect(reg.frentes).toHaveLength(1);
    expect(reg.frentes[0]!.tipo).toBe('porta');
  });

  it('retângulo pequeno demais mostra o motivo (vermelho) e não grava', () => {
    const ctl = new ControleFrontal();
    const e = entradaDe(estado().familia(), { modo: 'fachada_porta' });
    ctl.descer(e, { xMm: 100, zMm: 100 }, 0, 0, {});
    const v = ctl.mover(e, { xMm: 110, zMm: 110 }, 60, 60, {});
    expect(v.invalido).toBe(true);
    expect(v.fantasma!.valido).toBe(false);
    expect(v.texto).toBeTruthy();
    const fim = ctl.soltar(e, { xMm: 110, zMm: 110 }, 60, 60, {});
    expect(gravar(fim.efeito)).not.toBeNull();
    expect(estado().familia().caixaria!.frentes).toBeUndefined();
  });

  it('Esc cancela o gesto sem gravar', () => {
    const ctl = new ControleFrontal();
    const e = entradaDe(estado().familia(), { modo: 'fachada_porta' });
    ctl.descer(e, { xMm: 100, zMm: 100 }, 0, 0, {});
    expect(ctl.emGesto).toBe(true);
    ctl.cancelar();
    expect(ctl.emGesto).toBe(false);
    expect(ctl.soltar(e, { xMm: 700, zMm: 600 }, 300, 300, {}).efeito).toBeNull();
  });
});

describe('dividir a frente na frontal', () => {
  const cortes = () => {
    const f = estado().familia();
    return cortesDaFachada(f.caixaria!, { L: 800, A: 720, esp: 18 });
  };

  it('a guia segue o mouse com snap de 10 mm; Shift troca horizontal e vertical', () => {
    const ctl = new ControleFrontal();
    const e = entradaDe(estado().familia(), { modo: 'fachada_dividir', eixoCorte: 'z' });
    const h = ctl.mover(e, { xMm: 400, zMm: 203 }, 10, 10, {});
    expect(h.guia).toEqual({ eixo: 'z', posMm: 200, existente: false });
    const v = ctl.mover(e, { xMm: 403, zMm: 203 }, 10, 10, { shiftKey: true });
    expect(v.guia).toMatchObject({ eixo: 'x', posMm: 400 });
    // Perto da face da prateleira (351) o snap gruda nela.
    expect(ctl.mover(e, { xMm: 400, zMm: 355 }, 10, 10, {}).guia!.posMm).toBe(351);
    // Alt desliga o snap (0,1 mm).
    expect(ctl.mover(e, { xMm: 400, zMm: 203.46 }, 10, 10, { altKey: true }).guia!.posMm).toBe(203.5);
  });

  it('clicar cria o corte, arrastar o move e Delete apaga o corte sob o mouse (cada um é um passo)', () => {
    const ctl = new ControleFrontal();
    const e0 = entradaDe(estado().familia(), { modo: 'fachada_dividir' });
    ctl.descer(e0, { xMm: 400, zMm: 200 }, 5, 5, {});
    expect(gravar(ctl.soltar(e0, { xMm: 400, zMm: 200 }, 5, 5, {}).efeito)).toBeNull();
    expect(cortes().map((c) => [c.eixo, c.posMm])).toEqual([['z', 200]]);

    const e1 = entradaDe(estado().familia(), { modo: 'fachada_dividir' });
    const sob = ctl.mover(e1, { xMm: 400, zMm: 203 }, 5, 5, {});
    expect(sob.guia).toEqual({ eixo: 'z', posMm: 200, existente: true });
    ctl.descer(e1, { xMm: 400, zMm: 203 }, 5, 5, {});
    ctl.mover(e1, { xMm: 400, zMm: 260 }, 5, 60, {});
    expect(gravar(ctl.soltar(e1, { xMm: 400, zMm: 260 }, 5, 60, {}).efeito)).toBeNull();
    expect(cortes().map((c) => c.posMm)).toEqual([260]);

    const e2 = entradaDe(estado().familia(), { modo: 'fachada_dividir' });
    ctl.mover(e2, { xMm: 400, zMm: 258 }, 5, 5, {});
    expect(gravar(ctl.apagarCorteSob(e2))).toBeNull();
    expect(cortes()).toEqual([]);
    // Sem corte sob o mouse o Delete não faz nada.
    expect(ctl.apagarCorteSob(e2)).toBeNull();
    estado().desfazer();
    expect(cortes().map((c) => c.posMm)).toEqual([260]);
  });

  it('o corte da frontal é o mesmo que `dividirFachada` do 3D', () => {
    const esperado = structuredClone(estado().familia());
    expect(dividirFachada(esperado.caixaria!, 'z', 200, { L: 800, A: 720, esp: 18 }).erro).toBeNull();
    const ctl = new ControleFrontal();
    const e = entradaDe(estado().familia(), { modo: 'fachada_dividir' });
    ctl.descer(e, { xMm: 400, zMm: 202 }, 5, 5, {});
    gravar(ctl.soltar(e, { xMm: 400, zMm: 202 }, 5, 5, {}).efeito);
    expect(estado().familia().caixaria!.frentes!.linhasExtras).toEqual(esperado.caixaria!.frentes!.linhasExtras);
  });
});

describe('inserir prateleira e divisória na frontal', () => {
  it('clique grava a prateleira na cota da prévia, num passo de desfazer', () => {
    const ctl = new ControleFrontal();
    const e = entradaDe(estado().familia(), { modo: 'prateleira' });
    const v = ctl.mover(e, { xMm: 400, zMm: 200 }, 10, 10, {});
    expect(v.insercao!.ret.z0).toBeCloseTo(188, 2);
    ctl.descer(e, { xMm: 400, zMm: 200 }, 10, 10, {});
    const fim = ctl.soltar(e, { xMm: 400, zMm: 200 }, 10, 10, {});
    expect(fim.efeito).toMatchObject({ tipo: 'receita', rotulo: 'Inserir prateleira' });
    expect(gravar(fim.efeito)).toBeNull();
    const zs = resolverFamilia(estado().familia(), {}).pecas.filter((p) => p.id.startsWith('cx_prat_')).map((p) => Math.round(p.origem[2]! * 1000)).sort((a, b) => a - b);
    expect(zs).toEqual([188, 351]);
    estado().desfazer();
    expect(resolverFamilia(estado().familia(), {}).pecas.filter((p) => p.id.startsWith('cx_prat_'))).toHaveLength(1);
  });

  it('com "partes" ≥ 2 divide o espaço em partes iguais', () => {
    const ctl = new ControleFrontal();
    const e = entradaDe(estado().familia(), { modo: 'divisoria', partesDivisao: 3 });
    ctl.descer(e, { xMm: 400, zMm: 200 }, 10, 10, {});
    const fim = ctl.soltar(e, { xMm: 400, zMm: 200 }, 10, 10, {});
    expect(fim.efeito).toMatchObject({ rotulo: 'Dividir vão em 3 partes' });
    expect(gravar(fim.efeito)).toBeNull();
    expect(resolverFamilia(estado().familia(), {}).pecas.filter((p) => p.id.startsWith('cx_div_'))).toHaveLength(2);
  });

  it('fora de um espaço não há efeito', () => {
    const ctl = new ControleFrontal();
    const e = entradaDe(estado().familia(), { modo: 'prateleira' });
    ctl.descer(e, { xMm: 400, zMm: 360 }, 10, 10, {});
    expect(ctl.soltar(e, { xMm: 400, zMm: 360 }, 10, 10, {}).efeito).toBeNull();
  });
});

describe('selecionar na frontal: a mesma decisão do 3D', () => {
  it('Interior (alvo Espaço): clicar no vazio seleciona o espaço folha; clicar de novo sobe para o pai', () => {
    const e = entradaDe(estado().familia(), { camada: 'interior', alvoSelecao: 'espaco' });
    const a = decidirCliqueFrontal(e, { xMm: 400, zMm: 200 }, {});
    expect(a.decisao.tipo).toBe('espaco');
    const vaoId = a.decisao.tipo === 'espaco' ? a.decisao.vaoId : '';
    expect(vaoId).not.toBe('raiz');
    const b = decidirCliqueFrontal({ ...e, vaoSel: vaoId }, { xMm: 400, zMm: 200 }, {});
    expect(b.decisao).toEqual({ tipo: 'espaco', vaoId: 'raiz' });
  });

  it('Caixa (alvo Peça): clicar na lateral seleciona a peça; no vazio de dentro, o fundo cede ao espaço', () => {
    const e = entradaDe(estado().familia(), { camada: 'caixa', alvoSelecao: 'peca' });
    const lat = decidirCliqueFrontal(e, { xMm: 5, zMm: 300 }, {});
    expect(lat.decisao).toMatchObject({ tipo: 'peca' });
    expect(lat.peca!.id).toBe('cx_latE');
    const vazio = decidirCliqueFrontal(e, { xMm: 400, zMm: 200 }, {});
    expect(vazio.decisao.tipo).toBe('espaco');
    // Na prateleira, a peça vence o fundo.
    const prat = decidirCliqueFrontal(e, { xMm: 400, zMm: 360 }, {});
    expect(prat.decisao).toMatchObject({ tipo: 'peca' });
    expect(prat.peca!.id.startsWith('cx_prat_')).toBe(true);
  });

  it('Fachada: clicar numa parte seleciona a célula aberta e, com a porta, o id da porta', () => {
    const e0 = entradaDe(estado().familia(), { camada: 'fachada', alvoSelecao: 'fachada' });
    expect(decidirCliqueFrontal(e0, { xMm: 400, zMm: 200 }, {}).decisao).toEqual({ tipo: 'parte', id: 'area-c0-r0' });
    const ctl = new ControleFrontal();
    const eP = entradaDe(estado().familia(), { modo: 'fachada_porta' });
    ctl.descer(eP, { xMm: 400, zMm: 200 }, 5, 5, {});
    const fim = ctl.soltar(eP, { xMm: 400, zMm: 200 }, 5, 5, {});
    expect(gravar(fim.efeito)).toBeNull();
    const id = idCriado(fim.efeito)!;
    const e1 = entradaDe(estado().familia(), { camada: 'fachada', alvoSelecao: 'fachada' });
    expect(decidirCliqueFrontal(e1, { xMm: 400, zMm: 200 }, {}).decisao).toEqual({ tipo: 'parte', id });
  });

  it('na camada Fachada a prateleira (interior) não é clicável: o clique vai para a parte da frente', () => {
    const e = entradaDe(estado().familia(), { camada: 'fachada', alvoSelecao: 'peca' });
    const r = decidirCliqueFrontal(e, { xMm: 400, zMm: 360 }, {});
    expect(r.peca).toBeUndefined();
    expect(r.decisao.tipo).not.toBe('peca');
  });

  it('o controle devolve o efeito de seleção só para um clique (não para um arraste vazio)', () => {
    const ctl = new ControleFrontal();
    const e = entradaDe(estado().familia(), { camada: 'caixa', alvoSelecao: 'peca' });
    ctl.descer(e, { xMm: 5, zMm: 300 }, 10, 10, {});
    expect(ctl.soltar(e, { xMm: 5, zMm: 300 }, 11, 10, {}).efeito).toMatchObject({ tipo: 'selecionar', somar: false });
    ctl.descer(e, { xMm: 5, zMm: 300 }, 10, 10, {});
    expect(ctl.soltar(e, { xMm: 50, zMm: 300 }, 80, 10, {}).efeito).toBeNull();
  });

  it('Shift no clique soma à seleção de módulos aninhados', () => {
    const ctl = new ControleFrontal();
    const e = entradaDe(estado().familia(), { camada: 'caixa', alvoSelecao: 'peca' });
    ctl.descer(e, { xMm: 5, zMm: 300 }, 10, 10, { shiftKey: true });
    expect(ctl.soltar(e, { xMm: 5, zMm: 300 }, 10, 10, { shiftKey: true }).efeito).toMatchObject({ somar: true });
  });
});

describe('ferramentas só do 3D', () => {
  it('Gavetas, Cabideiro etc. não agem na frontal: cursor de proibido e nenhum efeito', () => {
    const ctl = new ControleFrontal();
    const e = entradaDe(estado().familia(), { modo: 'gavetas' });
    expect(ctl.mover(e, { xMm: 400, zMm: 200 }, 1, 1, {}).cursor).toBe('not-allowed');
    ctl.descer(e, { xMm: 400, zMm: 200 }, 1, 1, {});
    expect(ctl.soltar(e, { xMm: 400, zMm: 200 }, 1, 1, {}).efeito).toBeNull();
    expect(estado().historico.rotuloDesfazer).toBeFalsy();
  });
});
