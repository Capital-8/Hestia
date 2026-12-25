/** Concreto, cotas, níveis e nomes das vigas do corte da escada. */
import type { Vec2 } from '@hestia/geom';
import { formatRampPercent, type LanceEscada } from '@hestia/model';
import { nivelDaPonta } from './escadaRecorte.ts';
import { cruzaCaixa, textoCotaDecimal, tracosDesenhados, cotaDeNivel } from './escadaDesdobrada.ts';
import type { ConcretoDoCorte, EncontroNoCorte } from './escadaConcreto.ts';
import { ESTILO_DESENHO_DETALHAMENTO, textoCota, larguraTextoMm } from './estilo.ts';
import { caixaDoTexto, type Pincel } from './pincel.ts';
import type { Lang } from '../i18n.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;

export function desenharConcreto(p: Pincel, l: LanceEscada, c: ConcretoDoCorte, z0: number): void {
  for (const anel of c.aneis) p.preencher(anel, p.paleta.concreto);
  for (let k = 0; k < l.n; k++) {
    const sA = l.s0 + k * l.passo;
    const zA = l.za - z0 + k * l.espelho;
    if (sA + l.passo > l.L + 1e-6) break;
    p.preencher([{ x: sA, y: zA }, { x: sA, y: zA + l.espelho }, { x: sA + l.passo, y: zA + l.espelho }], p.paleta.concreto);
  }
  for (const anel of c.aneis) p.linha('contorno-concreto', anel, { closed: true });
  for (const v of c.vigas) {
    p.linha('contorno-concreto', [{ x: v.s0, y: v.z0 }, { x: v.s1, y: v.z0 }, { x: v.s1, y: v.z1 }, { x: v.s0, y: v.z1 }], { closed: true });
  }
  for (const q of c.quebras) p.linha('cota', [{ x: q.s, y: q.z0 - p.m(2) }, { x: q.s, y: q.z1 + p.m(2) }]);
}

/** Nome abaixo de cada viga, crescendo para fora da escada, onde nenhum traço nem texto passe. */
export function nomesDasVigas(p: Pincel, l: LanceEscada, c: ConcretoDoCorte): void {
  const linhas = tracosDesenhados(p);
  for (const v of c.vigas) {
    const texto = `${v.nome} ${v.secao}`;
    const meia = p.m(larguraTextoMm(texto, E.texto.notaMm)) / 2;
    const fora = (v.s0 + v.s1) / 2 > l.L / 2 ? 1 : -1;
    const x = fora > 0 ? v.s0 + meia : v.s1 - meia;
    const candidatos = [5, 8, 12, 16].flatMap((d) => [0, 1, 2].map((k) => ({ x: x + fora * k * meia, y: v.z0 - p.m(d) })));
    const livre = candidatos.filter((q) => {
      const cx = caixaDoTexto(p, q, texto, { fontMm: E.texto.notaMm, center: true });
      return !linhas.some((s) => cruzaCaixa(s, cx));
    });
    p.textoEmLugar(texto, livre.length ? livre : candidatos, { fontMm: E.texto.notaMm, center: true });
  }
}

/** Cotas gerais, dos patamares, de um piso e um espelho e da espessura medida perpendicular à laje. */
export function cotas(p: Pincel, l: LanceEscada, c: ConcretoDoCorte, encontros: readonly EncontroNoCorte[], z0: number, fundo: number, lang: Lang): void {
  p.cotaH(c.minS, c.maxS, Math.min(c.minZ - p.m(14), fundo - p.m(8)), textoCota(c.maxS - c.minS), { abaixo: true });
  // Altura do lance mostrado, não a da escada inteira.
  p.cotaV(l.za - z0, l.zb - z0, c.minS - p.m(9), textoCota(l.zb - l.za), { lado: 'esq' });
  const za = l.za - z0;
  // Um piso e um espelho junto do primeiro degrau; saindo de um patamar, mais acima, longe da cota dele.
  if (l.n > 2) {
    const k = l.n > 4 && encontros.some((q) => q.e.tipo === 'patamar' && q.e.lado === 'ini') ? 3 : 1;
    const sA = l.s0 + k * l.passo;
    const zA = za + k * l.espelho;
    const zB = zA + l.espelho;
    p.cotaH(sA, sA + l.passo, zB + p.m(5), textoCota(l.passo), { yRef: zB });
    p.cotaV(zA, zB, sA - p.m(5), textoCotaDecimal(l.espelho, lang), { lado: 'esq', xRef: sA });
  }
  // Espessura: cota alinhada com a normal da laje, com o texto fora do concreto.
  const s = l.liso ? l.L * 0.3 : l.s0 + l.passo * Math.max(1, Math.round(l.n * 0.3)) + l.passo * 0.5;
  const normal = { x: -l.tan * l.cos, y: l.cos };
  const a = { x: s, y: za + (s - l.s0) * l.tan - l.tv };
  const em = (d: number): Vec2 => ({ x: a.x + normal.x * d, y: a.y + normal.y * d });
  // A cota encosta nas duas faces da laje, medida na normal, sem trecho solto fora do concreto.
  p.linha('cota', [a, em(l.esp)]);
  p.tique(a);
  p.tique(em(l.esp));
  p.textoGirado(em(-p.m(3)), (Math.atan(l.tan) * 180) / Math.PI, textoCota(l.esp));
  // Na rampa, a inclinação sobre a face de cima, no lugar do piso e do espelho.
  if (l.liso) {
    const m = l.L * 0.55;
    p.textoGirado({ x: m - l.tan * l.cos * p.m(3), y: za + m * l.tan + l.cos * p.m(3) }, (Math.atan(l.tan) * 180) / Math.PI, `i = ${formatRampPercent(l.tan, lang)}`);
  }
  for (const q of encontros) {
    if (q.e.tipo !== 'patamar') continue;
    const ponta = q.e.lado === 'ini' ? 0 : l.L;
    const fora = ponta + (q.e.lado === 'ini' ? -q.ext : q.ext);
    const zt = q.e.zTopo - z0;
    p.cotaH(Math.min(ponta, fora), Math.max(ponta, fora), zt + p.m(9), textoCota(q.ext), { yRef: zt });
  }
}

/** Cota de nível no piso de saída, nos patamares e na chegada. */
export function niveis(p: Pincel, l: LanceEscada, encontros: readonly EncontroNoCorte[], z0: number, lang: Lang): void {
  for (const q of encontros) {
    const ini = q.e.lado === 'ini';
    const ponta = ini ? 0 : l.L;
    const vao = temPlacaNaPonta(q) ? q.ext : 0.45;
    const topo = nivelDaPonta(q.e, l);
    const x = ponta + (ini ? -1 : 1) * vao * 0.7 - (ini ? 0 : p.m(4));
    cotaDeNivel(p, x, topo - z0, textoCotaDecimal(topo, lang));
  }
}

const temPlacaNaPonta = (q: EncontroNoCorte): boolean => q.e.tipo === 'patamar' || q.e.tipo === 'laje';
