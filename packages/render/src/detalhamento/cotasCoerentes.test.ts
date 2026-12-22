import { describe, expect, it } from 'vitest';
import { posicoesComBarrasDoElemento, type Project } from '@hestia/model';
import { chamadaDaPosicao } from './chamadas.ts';
import { detalharViga } from './viga.ts';
import { detalharSapata } from './sapata.ts';
import { detalharLaje } from './laje.ts';
import { cotasComPernas, cotasDoEstribo, formaDaPosicao } from './formaTrechos.ts';
import { malhasPorDirecao, montarContextoSapata } from './sapataContexto.ts';
import { montarContextoViga } from './vigaContexto.ts';
import { textoTrecho } from './estilo.ts';
import { projetoEstrutural } from './projetoEstrutura.helper.ts';
import { projetoDeTeste, VIGAS_TESTE } from './projetoTeste.helper.ts';
import type { DetalheElemento } from './tipos.ts';

const E = projetoEstrutural();
const V = projetoDeTeste();

const textos = (d: DetalheElemento, idDesenho: string): string[] => d.desenhos.find((x) => x.id === idDesenho)!.lista.labels.map((l) => l.text);

/** Toda posição de todo elemento: os trechos escritos somam exatamente o C da chamada. */
function conferirPosicoes(project: Project, ids: readonly string[]): number {
  let n = 0;
  for (const id of ids) {
    for (const { posicao, barra } of posicoesComBarrasDoElemento(project, id)) {
      if (!barra) continue;
      const f = formaDaPosicao(barra, posicao.comprimentoUnitarioCm)!;
      const soma = f.trechos.reduce((s, t) => s + t.cm, 0);
      expect(soma, `${id} N${posicao.numero}`).toBe(posicao.comprimentoUnitarioCm);
      expect(f.totalCm).toBe(posicao.comprimentoUnitarioCm);
      expect(chamadaDaPosicao(posicao, 'pt')).toContain(`C=${soma}`);
      const pernas = cotasComPernas(f);
      if (pernas && f.trechos.length <= 3) expect(pernas.principal + (pernas.inicio ?? 0) + (pernas.fim ?? 0), `${id} N${posicao.numero}`).toBe(soma);
      if (posicao.forma.codigo === 'estriboRetangular') {
        const c = cotasDoEstribo(f, posicao.forma.cotasMm[0] ?? 0, posicao.forma.cotasMm[1] ?? 0);
        if (c) expect([...c.larguras, ...c.alturas, ...c.ganchos].reduce((s, v) => s + v, 0), `${id} N${posicao.numero}`).toBe(soma);
      }
      n++;
    }
  }
  return n;
}

describe('cotas de trecho coerentes com o C da chamada (nada pode enganar)', () => {
  it('pilar, sapata, bloco, estaca e laje', () => {
    const n = conferirPosicoes(E.project, [...E.pilares, ...E.sapatas, ...E.blocos, ...E.estacas, ...E.lajes]);
    expect(n).toBeGreaterThan(20);
  });

  it('vigas', () => {
    expect(conferirPosicoes(V, VIGAS_TESTE.map((v) => v.id))).toBeGreaterThan(10);
  });

  it('a elevação da viga escreve os mesmos trechos do detalhe de dobramento', () => {
    for (const v of VIGAS_TESTE) {
      const c = montarContextoViga(V, v.id)!;
      const det = detalharViga(V, v.id);
      const elevacao = textos(det, 'elevacao');
      for (const l of c.linhas) {
        const f = formaDaPosicao(l.barraProj.barra, l.posicao.comprimentoUnitarioCm)!;
        if (!l.cotas) continue;
        const doDetalhe = f.trechos.map((t) => t.cm).sort((a, b) => a - b);
        const daElevacao = [l.cotas.reto, l.cotas.perna0, l.cotas.perna1].filter((x): x is number => x !== undefined).sort((a, b) => a - b);
        expect(daElevacao, `${v.marca} N${l.posicao.numero}`).toEqual(doDetalhe);
        for (const x of daElevacao) expect(elevacao).toContain(textoTrecho(x, 'pt'));
      }
    }
  });

  it('o estribo da seção usa as cotas do dobramento (mesmos números nos dois desenhos)', () => {
    const det = detalharViga(V, 'v1');
    const c = montarContextoViga(V, 'v1')!;
    const est = c.estribos[0]!;
    const forma = formaDaPosicao(est.modelo.barra, est.posicao.comprimentoUnitarioCm)!;
    const cotas = cotasDoEstribo(forma, est.posicao.forma.cotasMm[0]!, est.posicao.forma.cotasMm[1]!)!;
    const corte = textos(det, 'corte-A');
    const dobramento = textos(det, `forma-N${est.posicao.numero}`);
    for (const v of [cotas.alturas[0]!, cotas.larguras[0]!]) {
      expect(corte).toContain(textoTrecho(v, 'pt'));
      expect(dobramento).toContain(textoTrecho(v, 'pt'));
    }
    expect(corte).toContain([...new Set(cotas.ganchos)].map((v) => textoTrecho(v, 'pt')).join('/'));
  });
});

describe('quantidade por direção (a chamada não pode dobrar o total)', () => {
  it('sapata: as direções somam a quantidade da posição e cada chamada mostra a sua', () => {
    for (const id of E.sapatas) {
      const c = montarContextoSapata(E.project, id)!;
      const partes = malhasPorDirecao(c.base.grupos);
      const porPosicao = new Map<number, number>();
      for (const g of partes) porPosicao.set(g.posicao.numero, (porPosicao.get(g.posicao.numero) ?? 0) + g.barras.length);
      for (const g of partes) expect(porPosicao.get(g.posicao.numero), `${id} N${g.posicao.numero}`).toBe(g.posicao.quantidade);
      const planta = textos(detalharSapata(E.project, id), 'planta');
      for (const g of partes) expect(planta).toContain(chamadaDaPosicao(g.posicao, 'pt', g.barras.length));
    }
  });

  it('laje: cada planta mostra a quantidade da própria direção', () => {
    const det = detalharLaje(E.project, 'l1');
    const plantas = det.desenhos.filter((d) => d.id.startsWith('planta-positiva') || d.id.startsWith('planta-negativa'));
    expect(plantas.length).toBeGreaterThan(0);
    const total = new Map<string, number>();
    for (const d of plantas) {
      for (const l of d.lista.labels) {
        const m = /^(\d+) N(\d+) /.exec(l.text);
        if (m) total.set(m[2]!, (total.get(m[2]!) ?? 0) + Number(m[1]));
      }
    }
    for (const { posicao } of posicoesComBarrasDoElemento(E.project, 'l1')) {
      if (posicao.papel === 'malha') expect(total.get(String(posicao.numero)), `N${posicao.numero}`).toBe(posicao.quantidade);
    }
  });
});

describe('numeração única do conjunto pilar + sapata', () => {
  it('nenhuma posição da sapata repete um número do pilar, e o pilar cita o número que a sapata usa', () => {
    E.sapatas.forEach((sapata, i) => {
      const doPilar = posicoesComBarrasDoElemento(E.project, E.pilares[i]!).map((p) => p.posicao.numero);
      const daSapata = posicoesComBarrasDoElemento(E.project, sapata).map((p) => p.posicao.numero);
      expect(daSapata.filter((n) => doPilar.includes(n)), sapata).toEqual([]);
      expect(Math.min(...daSapata)).toBe(Math.max(...doPilar) + 1);
    });
  });
});
