import type { Vec2 } from '@hestia/geom';
import { posicoesComBarrasDoElemento, type ArmaduraBarra, type Id, type PosicaoBarra, type Project } from '@hestia/model';
import type { Lang } from '../i18n.ts';
import { chamadaDaPosicao, papelDaPosicao } from './chamadas.ts';
import { ESTILO_DESENHO_DETALHAMENTO, larguraTextoMm, textoTrecho, type PapelTraco, type PerfilCor } from './estilo.ts';
import { arcoDeAngulo } from './formaBarra.ts';
import { formaDaPosicao, type FormaTrechos } from './formaTrechos.ts';
import { arredondar } from './geometriaBarra.ts';
import { Pincel } from './pincel.ts';
import { textoEscalaImpresso, tx } from './textos.ts';
import type { DesenhoDetalhe } from './tipos.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;
const ESCALAS = [5, 10, 15, 20, 25, 30, 40, 50, 75, 100];
const LARGURA_MAX_MM = 120;
const ALTURA_MAX_MM = 48;
const TRECHO_MIN_MM = 5;

const numeroBr = (v: number, lang: Lang, casas = 1): string => {
  const t = (Math.round(v * 10 ** casas) / 10 ** casas).toFixed(casas).replace(/\.0+$/, '');
  return lang === 'pt' || lang === 'es' || lang === 'fr' || lang === 'it' || lang === 'de' || lang === 'pl' ? t.replace('.', ',') : t;
};

/**
 * Detalhe de dobramento de UMA posição de armadura: a barra desenvolvida no plano da dobra, em verdadeira grandeza
 * (nunca a projeção de uma vista), com a cota de cada trecho em cm, o ângulo de cada dobra, o raio, e embaixo a soma
 * dos trechos que fecha com o comprimento total. Em escala própria quando os trechos curtos ainda ficam legíveis; senão
 * os comprimentos são comprimidos (SEM ESCALA) e só os ângulos são reais.
 */
export function desenharDetalheDobramento(posicao: PosicaoBarra, barra: ArmaduraBarra, lang: Lang, perfil: PerfilCor, negativa = false): DesenhoDetalhe | null {
  const f = formaDaPosicao(barra, posicao.comprimentoUnitarioCm);
  if (!f) return null;
  if (f.anelRaioM) return desenharAnel(posicao, f, { raioM: f.anelRaioM }, lang, perfil);
  const n = f.trechos.length;
  const nome = `N${posicao.numero}`;
  const papel: PapelTraco = papelDaPosicao(posicao, barra, negativa);

  // Direção de cada trecho no plano desdobrado (vem dos vértices da forma); o comprimento de exibição depende da escala.
  const angs = f.trechos.map((_, k) => Math.atan2(f.vertices[k + 1]!.y - f.vertices[k]!.y, f.vertices[k + 1]!.x - f.vertices[k]!.x));
  const monta = (len: readonly number[]): Vec2[] => {
    const pts: Vec2[] = [{ x: 0, y: 0 }];
    for (let k = 0; k < n; k++) {
      const q = pts[pts.length - 1]!;
      pts.push({ x: q.x + Math.cos(angs[k]!) * len[k]!, y: q.y + Math.sin(angs[k]!) * len[k]! });
    }
    return pts;
  };
  const extensao = (pts: readonly Vec2[]): { w: number; h: number } => ({
    w: Math.max(...pts.map((q) => q.x)) - Math.min(...pts.map((q) => q.x)),
    h: Math.max(...pts.map((q) => q.y)) - Math.min(...pts.map((q) => q.y)),
  });
  let escala = 0;
  const real = f.trechos.map((t) => t.mm / 1000);
  for (const s of ESCALAS) {
    const e = extensao(monta(real));
    const menor = Math.min(...real) * (1000 / s);
    if ((e.w * 1000) / s <= LARGURA_MAX_MM && (e.h * 1000) / s <= ALTURA_MAX_MM && (n === 1 || menor >= TRECHO_MIN_MM)) {
      escala = s;
      break;
    }
  }
  const semEscala = escala === 0;
  if (semEscala) escala = 10;
  const p = new Pincel(escala, perfil);
  const maxReal = Math.max(...real);
  const len = semEscala ? real.map((r) => p.m(14 + 50 * Math.sqrt(r / maxReal))) : real;
  const pts = monta(len);
  const centro = { x: (Math.min(...pts.map((q) => q.x)) + Math.max(...pts.map((q) => q.x))) / 2, y: (Math.min(...pts.map((q) => q.y)) + Math.max(...pts.map((q) => q.y))) / 2 };
  const raio = barra.ganchos?.[0]?.raioDobraM ?? (barra.bitolaMm / 1000) * 2.5;
  p.linha(papel, arredondar(pts, semEscala ? p.m(Math.max(1.2, barra.bitolaMm * 0.12)) : raio), { mm: perfil === 'mono' ? undefined : undefined });

  const fonte = E.texto.corpoMm;
  const folga = p.m(1.6);
  // Cota de cada trecho junto a ele, do lado de fora do esquema; trechos verticais levam o texto na vertical.
  const textosFeitos: { x: number; y: number; t: string }[] = [];
  for (let k = 0; k < n; k++) {
    const a = pts[k]!;
    const b = pts[k + 1]!;
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const L = Math.hypot(dx, dy) || 1;
    let nx = -dy / L;
    let ny = dx / L;
    if (n === 1) {
      nx = 0;
      ny = 1;
    } else if ((mx - centro.x) * nx + (my - centro.y) * ny < 0) {
      nx = -nx;
      ny = -ny;
    }
    const txt = textoTrecho(f.trechos[k]!.cm, lang);
    // Dois ganchos iguais sobrepostos (estribo): a cota é escrita uma só vez.
    if (textosFeitos.some((q) => q.t === txt && Math.hypot(q.x - mx, q.y - my) < p.m(8))) continue;
    textosFeitos.push({ x: mx, y: my, t: txt });
    const tw = p.m(larguraTextoMm(txt, fonte));
    const vertical = Math.abs(dy) > Math.abs(dx) * 1.5;
    if (vertical) {
      const lado = nx >= 0 ? 1 : -1;
      p.textoVertical(mx + lado * (folga + p.m(fonte * 0.5)), my, txt);
    } else {
      const acima = ny >= 0;
      p.texto({ x: mx - tw / 2, y: my + (acima ? folga : -folga - p.m(fonte * 0.75)) }, txt, { fontMm: fonte });
    }
  }
  // Ângulo de cada dobra: arco do prolongamento da barra até o trecho seguinte, com o valor.
  const arcosFeitos: { x: number; y: number; g: number }[] = [];
  f.dobras.forEach((d, k) => {
    const v = pts[k + 1]!;
    if (arcosFeitos.some((q) => q.g === d.anguloGraus && Math.hypot(q.x - v.x, q.y - v.y) < p.m(9))) return;
    arcosFeitos.push({ x: v.x, y: v.y, g: d.anguloGraus });
    const a = pts[k]!;
    const b = pts[k + 2]!;
    const ext = { x: (v.x - a.x) / (Math.hypot(v.x - a.x, v.y - a.y) || 1), y: (v.y - a.y) / (Math.hypot(v.x - a.x, v.y - a.y) || 1) };
    const leg = { x: (b.x - v.x) / (Math.hypot(b.x - v.x, b.y - v.y) || 1), y: (b.y - v.y) / (Math.hypot(b.x - v.x, b.y - v.y) || 1) };
    arcoDeAngulo(p, v, ext, leg, d.anguloGraus, `${numeroBr(d.anguloGraus, lang, 1)}°`);
  });

  // Legenda: chamada completa, soma dos trechos (fecha com o comprimento total) e raio da dobra.
  const cb = p.caixa();
  const soma = `C = ${f.trechos.map((t) => textoTrecho(t.cm, lang)).join(' + ')} = ${f.totalCm} cm`;
  const raioTxt = f.dobras.some((d) => !d.desvio) ? `  R = ${numeroBr(raio * 100, lang, 1)} cm` : '';
  const xc = (cb.minX + cb.maxX) / 2;
  let y = cb.minY - p.m(2.2);
  p.texto({ x: xc, y: y - p.m(fonte * 0.75) }, chamadaDaPosicao(posicao, lang), { center: true });
  y -= p.m(fonte + 1.4);
  p.texto({ x: xc, y: y - p.m(E.texto.notaMm * 0.75) }, soma + raioTxt, { center: true, fontMm: E.texto.notaMm });
  const escTxt = semEscala ? tx(lang, 'semEscala') : textoEscalaImpresso(lang, escala);
  const cb2 = p.caixa();
  p.titulo({ x: xc, y: cb2.maxY + p.m(2) + p.m(E.texto.tituloMm + 5) }, nome, escTxt, { center: true });
  return { id: `forma-${nome}`, tipo: 'forma', titulo: nome, escala, textoEscala: escTxt, lista: p.lista(), caixa: p.caixa() };
}

/**
 * Um detalhe de dobramento para cada posição distinta do elemento (reta, com dobra, estribo, gancho, desvio, pé de
 * arranque), agrupado junto da tabela de ferros. A tabela de ferros do app é a fonte: nada é recalculado aqui.
 */
export function desenhosDeDobramento(project: Project, elementoId: Id, lang: Lang, perfil: PerfilCor, negativas?: ReadonlySet<string>): DesenhoDetalhe[] {
  const out: DesenhoDetalhe[] = [];
  for (const { posicao, barra } of posicoesComBarrasDoElemento(project, elementoId)) {
    if (!barra) continue;
    const d = desenharDetalheDobramento(posicao, barra, lang, perfil, negativas?.has(posicao.chave));
    if (d) out.push(d);
  }
  return out;
}

export type { FormaTrechos };


/** Detalhe de dobramento de uma barra em anel: o círculo em verdadeira grandeza, o diâmetro e C = ø × π + sobra (transpasse/ganchos). */
function desenharAnel(posicao: PosicaoBarra, f: FormaTrechos, anel: { raioM: number }, lang: Lang, perfil: PerfilCor): DesenhoDetalhe {
  const nome = `N${posicao.numero}`;
  const D = anel.raioM * 2;
  const escala = ESCALAS.find((s) => (D * 1000) / s <= ALTURA_MAX_MM) ?? 100;
  const p = new Pincel(escala, perfil);
  const circ = Math.round(Math.PI * D * 100);
  const sobra = f.totalCm - circ;
  p.linha('estribo-corte', p.pontosArco({ x: 0, y: 0 }, anel.raioM, 0, 360, 72), { closed: true });
  const dTxt = `ø${numeroBr(D * 100, lang, 1)}`;
  p.cotaH(-anel.raioM, anel.raioM, -anel.raioM - p.m(4), dTxt, { abaixo: true });
  const fonte = E.texto.corpoMm;
  const cb = p.caixa();
  const xc = (cb.minX + cb.maxX) / 2;
  let y = cb.minY - p.m(2.2);
  p.texto({ x: xc, y: y - p.m(fonte * 0.75) }, chamadaDaPosicao(posicao, lang), { center: true });
  y -= p.m(fonte + 1.4);
  const soma = `C = ${dTxt} × π ${sobra >= 0 ? '+' : '-'} ${Math.abs(sobra)} = ${f.totalCm} cm  (${circ} + ${Math.abs(sobra)})`;
  p.texto({ x: xc, y: y - p.m(E.texto.notaMm * 0.75) }, soma, { center: true, fontMm: E.texto.notaMm });
  const escTxt = textoEscalaImpresso(lang, escala);
  const cb2 = p.caixa();
  p.titulo({ x: xc, y: cb2.maxY + p.m(2) + p.m(E.texto.tituloMm + 5) }, nome, escTxt, { center: true });
  return { id: `forma-${nome}`, tipo: 'forma', titulo: nome, escala, textoEscala: escTxt, lista: p.lista(), caixa: p.caixa() };
}
