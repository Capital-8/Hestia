import type { Vec2 } from '@hestia/geom';
import { chamadaDaPosicao } from './chamadas.ts';
import { ESTILO_DESENHO_DETALHAMENTO, larguraTextoMm, textoCota } from './estilo.ts';
import { Pincel } from './pincel.ts';
import { marcaNivel } from './simbolos.ts';
import { textoEscalaImpresso, tx } from './textos.ts';
import type { DesenhoDetalhe } from './tipos.ts';
import type { ContextoSapata } from './sapataContexto.ts';
import { LinhasUnicas } from './linhasUnicas.ts';
import { ALTURA_PILAR_M, cortarEmZ } from './sapataCorte.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;
/** Trecho da estaca desenhado abaixo do bloco (m); o resto vai por ruptura, com a cota real escrita. */
const ESTACA_VISIVEL_M = 0.5;

/** Corta uma polilinha (a, z) para ficar acima de `zMin`. */
function cortarAbaixo(pts: readonly Vec2[], zMin: number): Vec2[] {
  const out: Vec2[] = [];
  for (let i = 0; i < pts.length; i++) {
    const q = pts[i]!;
    const a = pts[i - 1];
    if (q.y >= zMin) {
      if (a && a.y < zMin) out.push({ x: a.x + ((q.x - a.x) * (zMin - a.y)) / (q.y - a.y), y: zMin });
      out.push(q);
    } else if (a && a.y >= zMin) out.push({ x: a.x + ((q.x - a.x) * (zMin - a.y)) / (q.y - a.y), y: zMin });
  }
  return out;
}

/** Corte A (pelo eixo u) ou B (pelo eixo v) do bloco: bloco, cabeça e fuste das estacas, armadura do bloco, arrasamento e cotas. */
export function desenharCorteBloco(c: ContextoSapata, letra: 'A' | 'B'): DesenhoDetalhe {
  const { lang, perfil } = c.base;
  const eixo = letra === 'A' ? 'u' : 'v';
  const p = new Pincel(c.escalaCorte, perfil);
  const T = c.espessura;
  const larg = letra === 'A' ? c.larguraU : c.larguraV;
  const x0 = -larg / 2;
  const x1 = larg / 2;
  const corpo: Vec2[] = [{ x: x0, y: 0 }, { x: x1, y: 0 }, { x: x1, y: T }, { x: x0, y: T }];
  // Estacas cortadas pelo plano (a que está na linha de corte, a menos de 1 cm do centro).
  const naLinha = c.estacas.filter((e) => Math.abs(letra === 'A' ? e.v : e.u) < e.raio * 0.99);
  const maxAbaixo = Math.min(ESTACA_VISIVEL_M, Math.max(0, ...c.estacas.map((e) => e.abaixoM)));
  const zMin = -maxAbaixo;
  for (const e of naLinha) {
    const ex = letra === 'A' ? e.u : e.v;
    const baixo = -Math.min(e.abaixoM, ESTACA_VISIVEL_M);
    const fuste: Vec2[] = [{ x: ex - e.raio, y: 0 }, { x: ex - e.raio, y: baixo }, { x: ex + e.raio, y: baixo }, { x: ex + e.raio, y: 0 }];
    p.preencher(fuste, p.paleta.concreto);
    p.linha('contorno-concreto', fuste);
    if (e.abaixoM > ESTACA_VISIVEL_M) p.ruptura(ex - e.raio - p.m(1), ex + e.raio + p.m(1), baixo);
  }
  // Estacas fora do plano do corte: aparecem em vista, só o contorno fino do fuste (como as de trás no corte B-B).
  const vistas = new Set<string>();
  for (const e of c.estacas) {
    if (naLinha.includes(e)) continue;
    const ex = letra === 'A' ? e.u : e.v;
    const chave = `${ex.toFixed(3)}|${e.raio.toFixed(3)}`;
    if (vistas.has(chave)) continue;
    vistas.add(chave);
    const baixo = -Math.min(e.abaixoM, ESTACA_VISIVEL_M);
    p.preencher([{ x: ex - e.raio, y: 0 }, { x: ex - e.raio, y: baixo }, { x: ex + e.raio, y: baixo }, { x: ex + e.raio, y: 0 }], p.paleta.concreto);
    p.linha('lider', [{ x: ex - e.raio, y: 0 }, { x: ex - e.raio, y: baixo }, { x: ex + e.raio, y: baixo }, { x: ex + e.raio, y: 0 }]);
    if (e.abaixoM > ESTACA_VISIVEL_M) p.ruptura(ex - e.raio - p.m(1), ex + e.raio + p.m(1), baixo);
  }
  p.preencher(corpo, p.paleta.concreto);
  p.linha('contorno-concreto', corpo, { closed: true });
  for (const e of naLinha) {
    const ex = letra === 'A' ? e.u : e.v;
    // Cabeça da estaca dentro do bloco: linhas finas até a penetração.
    p.linha('lider', [{ x: ex - e.raio, y: 0 }, { x: ex - e.raio, y: e.penetracaoM }, { x: ex + e.raio, y: e.penetracaoM }, { x: ex + e.raio, y: 0 }]);
  }

  // Pilar sobre o bloco, interrompido por ruptura, e as vigas que chegam (arestas tracejadas).
  const zPilar = T + ALTURA_PILAR_M;
  if (c.colunaPoly) {
    const as = c.colunaPoly.map((q) => (letra === 'A' ? q.x : q.y));
    const a0 = Math.min(...as);
    const a1 = Math.max(...as);
    const pil = [{ x: a0, y: T }, { x: a0, y: zPilar }, { x: a1, y: zPilar }, { x: a1, y: T }];
    p.preencher(pil, p.paleta.concreto);
    p.linha('contorno-concreto', [pil[0]!, pil[1]!]);
    p.linha('contorno-concreto', [pil[3]!, pil[2]!]);
    p.ruptura(a0 - p.m(1), a1 + p.m(1), zPilar);
  }

  // Barras e estribos projetados no plano do corte (a, z).
  const unicas = new LinhasUnicas(p);
  const rotulados = new Set<number>();
  const rotulosCorte: { texto: string; ancora: Vec2; cor: string }[] = [];
  for (const g of c.base.grupos) {
    const papel = g.posicao.papel;
    for (const b of g.barras) {
      const linhaPts: Vec2[] = b.pts.map((q) => ({ x: q[eixo], y: q.z }));
      const abaixoOk = cortarAbaixo(linhaPts, zMin);
      const cortada = papel === 'arranque' ? cortarEmZ(abaixoOk, zPilar - p.m(1)) : abaixoOk;
      if (cortada.length < 2) continue;
      if (papel === 'longitudinal' || papel === 'malha') unicas.linha(papel === 'malha' ? 'barra-tirante' : 'barra', cortada);
      else if (papel === 'arranque') {
        unicas.linha('barra-arranque', cortada);
        if (!rotulados.has(g.posicao.numero)) {
          rotulados.add(g.posicao.numero);
          const alto = cortada.reduce((m, q) => (q.y > m.y ? q : m), cortada[0]!);
          rotulosCorte.push({ texto: `N${g.posicao.numero}`, ancora: alto, cor: p.paleta.arranque });
        }
      }
      else {
        unicas.linha('estribo-corte', cortada);
        // Marca onde cada posição de estribo entra no corte: o número junto da primeira barra cortada.
        if (!rotulados.has(g.posicao.numero)) {
          rotulados.add(g.posicao.numero);
          const alto = cortada.reduce((m, q) => (q.y > m.y ? q : m), cortada[0]!);
          rotulosCorte.push({ texto: `N${g.posicao.numero}`, ancora: alto, cor: p.paleta.estriboCorte });
        }
      }
    }
  }

  // Cotas: espessura e largura do bloco, distância entre eixos de estacas, trecho abaixo e cota de arrasamento.
  p.cotaV(0, T, x0 - p.m(6), textoCota(T), { lado: 'esq' });
  p.cotaH(x0, x1, zMin - p.m(16), textoCota(larg), { yRef: zMin, abaixo: true });
  const eixos = naLinha.map((e) => (letra === 'A' ? e.u : e.v)).sort((a, b) => a - b);
  for (let i = 0; i + 1 < eixos.length; i++) p.cotaH(eixos[i]!, eixos[i + 1]!, zMin - p.m(8), textoCota(eixos[i + 1]! - eixos[i]!), { yRef: zMin, abaixo: true });
  const nv = (z: number): string => String(Math.round(z * 100));
  marcaNivel(p, x0 - p.m(30), x0, T, nv(c.zTopo), -1);
  marcaNivel(p, x0 - p.m(30), x0, 0, nv(c.zBase), -1);
  if (naLinha[0]) {
    const e = naLinha[0];
    const xa = (letra === 'A' ? e.u : e.v) + e.raio + p.m(3);
    p.seg('lider', { x: xa, y: e.penetracaoM }, { x: x1 + p.m(4), y: e.penetracaoM });
    p.texto({ x: x1 + p.m(5), y: e.penetracaoM - p.m(E.texto.corpoMm * 0.4) }, `${tx(lang, 'arrasamento').slice(0, 2)}: ${nv(c.zBase + e.penetracaoM)}`);
    if (e.abaixoM > 0) p.cotaV(zMin, 0, x1 + p.m(8), textoCota(e.abaixoM), { xRef: x1 });
  }

  // Rótulos N das posições de estribo/arranque por último, desviando uns dos outros e das cotas já postas.
  const fonte = E.texto.notaMm;
  for (const r of rotulosCorte) {
    const w = p.m(larguraTextoMm(r.texto, fonte));
    const { x, y } = r.ancora;
    const cands: Vec2[] = [
      { x: x + p.m(1.2), y: y + p.m(0.6) },
      { x: x + p.m(1.2), y: y - p.m(fonte + 1) },
      { x: x - p.m(1.2) - w, y: y + p.m(0.6) },
      { x: x - p.m(1.2) - w, y: y - p.m(fonte + 1) },
      { x: x - w / 2, y: y + p.m(fonte + 1.6) },
      { x: x - w / 2, y: y - p.m(fonte * 2 + 1.6) },
      { x: x + p.m(3), y: y + p.m(fonte * 2 + 1.6) },
      { x: x - p.m(3) - w, y: y + p.m(fonte * 2 + 1.6) },
      { x: x + p.m(3), y: y - p.m(fonte * 2 + 1.6) },
      { x: x - p.m(3) - w, y: y - p.m(fonte * 2 + 1.6) },
    ];
    p.textoEmLugar(r.texto, cands, { fontMm: fonte, cor: r.cor });
  }
  const nome = `${tx(lang, 'corte')} ${letra}-${letra}`;
  const cb = p.caixa();
  p.titulo({ x: x0, y: cb.maxY + p.m(E.texto.subtituloMm + 6) }, nome.toUpperCase(), textoEscalaImpresso(lang, c.escalaCorte));
  void chamadaDaPosicao;
  return { id: `corte-${letra}`, tipo: 'corte', titulo: `${c.base.marca} ${nome}`, escala: c.escalaCorte, textoEscala: textoEscalaImpresso(lang, c.escalaCorte), lista: p.lista(), caixa: p.caixa() };
}
