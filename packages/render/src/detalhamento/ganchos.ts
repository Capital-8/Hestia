import type { Vec2 } from '@hestia/geom';
import { comprimentoRetoGanchoM } from '@hestia/model';
import { ESTILO_DESENHO_DETALHAMENTO, textoBitola, textoCotaMm, larguraTextoMm, type PerfilCor } from './estilo.ts';
import { arredondar, contornoDaBarra } from './geometriaBarra.ts';
import type { Lang } from '../i18n.ts';
import { Pincel } from './pincel.ts';
import { textoEscalaImpresso, tx } from './textos.ts';
import type { DesenhoDetalhe } from './tipos.ts';
import type { ContextoViga } from './vigaContexto.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;
const ESCALA_GANCHOS = 5;

/** Bitolas distintas usadas na viga, em ordem crescente. */
export function bitolasDaViga(c: ContextoViga): number[] {
  const s = new Set<number>();
  for (const l of c.linhas) s.add(l.posicao.bitolaMm);
  for (const e of c.estribos) s.add(e.posicao.bitolaMm);
  return [...s].sort((a, b) => a - b);
}

/** Um gancho típico em linha dupla: barra horizontal que gira `angulo` graus, com a perna reta de comprimento `perna`. */
function ganchoTipico(p: Pincel, o: Vec2, angulo: number, bitolaM: number, perna: number, rotulo: string, nota: string | null, lang: Lang): void {
  const reto = 0.22;
  const raio = Math.max(bitolaM * 2.5, 0.012);
  const rad = (angulo * Math.PI) / 180;
  const fim = { x: o.x + reto, y: o.y };
  let eixo: Vec2[];
  if (angulo >= 180) {
    const folga = 2 * raio + bitolaM;
    eixo = [{ x: o.x, y: o.y }, { x: fim.x, y: o.y }, { x: fim.x, y: o.y + folga }, { x: fim.x - perna, y: o.y + folga }];
  } else {
    eixo = [{ x: o.x, y: o.y }, fim, { x: fim.x + Math.cos(rad) * perna, y: o.y + Math.sin(rad) * perna }];
  }
  const suave = arredondar(eixo, raio, 10);
  p.linha('forma', contornoDaBarra(suave, bitolaM), { closed: true, mm: 0.25 });
  const topo = eixo[eixo.length - 1]!;
  // Cota da perna reta.
  const dir = { x: topo.x - eixo[eixo.length - 2]!.x, y: topo.y - eixo[eixo.length - 2]!.y };
  const dl = Math.hypot(dir.x, dir.y) || 1;
  const nx = -dir.y / dl;
  const ny = dir.x / dl;
  const off = p.m(3);
  const a = { x: eixo[eixo.length - 2]!.x + nx * off, y: eixo[eixo.length - 2]!.y + ny * off };
  const b = { x: topo.x + nx * off, y: topo.y + ny * off };
  p.seg('cota', a, b);
  p.tique(a);
  p.tique(b);
  p.texto({ x: (a.x + b.x) / 2 + nx * p.m(2.2) - p.m(1.2), y: (a.y + b.y) / 2 + ny * p.m(2.2) - p.m(1) }, rotulo, { fontMm: E.texto.notaMm });
  // Ângulo (arco a partir do prolongamento da barra).
  const rMm = E.simbolo.setaMm * 2.2;
  const r = p.m(rMm);
  p.seg('cota', fim, { x: fim.x + r * 1.5, y: fim.y });
  p.arcoAngular(fim, rMm, 0, angulo >= 180 ? 175 : angulo);
  p.texto({ x: fim.x + r * 1.2 + p.m(1.5), y: fim.y + p.m(1.4) }, `${angulo}°`, { fontMm: E.texto.notaMm });
  // Marca da bitola na ponta reta da barra.
  const lid = { x: o.x + p.m(1.5), y: o.y - bitolaM / 2 - p.m(2.5) };
  p.linha('lider', [{ x: o.x + p.m(0.8), y: o.y - bitolaM / 2 }, lid, { x: lid.x + p.m(5), y: lid.y }]);
  p.texto({ x: lid.x + p.m(5.6), y: lid.y - p.m(E.texto.notaMm * 0.37) }, textoBitola(bitolaM * 1000, lang), { fontMm: E.texto.notaMm });
  if (nota) p.texto({ x: o.x, y: o.y - p.m(8.5) }, nota, { fontMm: E.texto.notaMm });
}

/** Detalhe típico dos ganchos de 90, 135 e 180 graus com a tabela de comprimentos retos por bitola usada na viga. */
export function desenharGanchos(c: ContextoViga): DesenhoDetalhe {
  return desenharGanchosDe(bitolasDaViga(c), { lang: c.lang, perfil: c.perfil, escala: c.escalaGanchos });
}

/** O mesmo detalhe para qualquer elemento: bitolas usadas, idioma, perfil de cor e, se pedido, a escala do detalhe. */
export function desenharGanchosDe(bitolas: readonly number[], c: { lang: Lang; perfil: PerfilCor; escala?: number }): DesenhoDetalhe {
  const escala = typeof c.escala === 'number' && Number.isFinite(c.escala) && c.escala > 0 ? c.escala : ESCALA_GANCHOS;
  const p = new Pincel(escala, c.perfil);
  const ref = (bitolas[bitolas.length - 1] ?? 10) / 1000;
  const ganchos: Array<[number, string, string | null]> = [
    [90, 'a', tx(c.lang, 'ganchoEstriboCircular')],
    [135, 'b', tx(c.lang, 'ganchoEstribo')],
    [180, 'c', tx(c.lang, 'ganchoLaje')],
  ];
  let y = 0;
  for (const [ang, letra, nota] of ganchos) {
    ganchoTipico(p, { x: 0, y }, ang, ref, comprimentoRetoGanchoM(ref * 1000, ang), letra, nota, c.lang);
    // Antes do gancho de 180° entra a volta dele, que sobe mais quanto maior a bitola.
    y -= p.m(ang === 180 ? 28 : 34) + (ang === 135 ? 2 * Math.max(ref * 2.5, 0.012) + ref : 0);
  }
  // Tabela: bitola x comprimento da perna reta (cm) de cada gancho.
  const x0 = p.m(62);
  const colW = p.m(15);
  const rowH = p.m(5.5);
  const cab = ['ø (mm)', 'a 90°', 'b 135°', 'c 180°'];
  const linhas = bitolas.map((b) => [textoCotaMm(b * 10, c.lang), ...[90, 135, 180].map((a) => textoCotaMm(comprimentoRetoGanchoM(b, a) * 1000, c.lang))]);
  const todas = [cab, ...linhas];
  const yTab = p.m(50);
  todas.forEach((lin, i) => {
    const yy = yTab - i * rowH;
    lin.forEach((cel, j) => {
      p.texto({ x: x0 + j * colW + colW / 2, y: yy - rowH + p.m(1.6) }, cel, { fontMm: E.texto.notaMm, center: true });
    });
    p.seg('tabela', { x: x0, y: yy }, { x: x0 + 4 * colW, y: yy });
  });
  const yFim = yTab - todas.length * rowH;
  p.seg('tabela', { x: x0, y: yFim }, { x: x0 + 4 * colW, y: yFim });
  // a, b, c são só o trecho reto depois da curva; a cota de trecho de cada posição inclui a curva (detalhe de dobramento).
  p.texto({ x: x0, y: yFim - p.m(E.texto.notaMm + 1.6) }, tx(c.lang, 'ganchoTrechoReto'), { fontMm: E.texto.notaMm });
  for (let j = 0; j <= 4; j++) p.seg('tabela', { x: x0 + j * colW, y: yTab }, { x: x0 + j * colW, y: yFim });
  void larguraTextoMm;
  const cb = p.caixa();
  const nome = tx(c.lang, 'ganchos');
  p.titulo({ x: cb.minX, y: cb.maxY + p.m(E.texto.tituloMm + 8) }, nome, textoEscalaImpresso(c.lang, escala));
  return { id: 'ganchos', tipo: 'ganchos', titulo: nome, escala, textoEscala: textoEscalaImpresso(c.lang, escala), lista: p.lista(), caixa: p.caixa() };
}
