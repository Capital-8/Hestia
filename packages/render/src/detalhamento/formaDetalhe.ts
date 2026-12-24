import type { Vec2 } from '@hestia/geom';
import { barrasDoElemento, chavePosicaoBarra, posicoesComBarrasDoElemento, type ArmaduraBarra, type Id, type PosicaoBarra, type Project } from '@hestia/model';
import type { Lang } from '../i18n.ts';
import { chamadaDaPosicao, ehBloco, papelDaPosicao, temVariosPassos } from './chamadas.ts';
import { ESTILO_DESENHO_DETALHAMENTO, larguraTextoMm, textoTrecho, type PapelTraco, type PerfilCor } from './estilo.ts';
import { arcoDeAngulo, caixaDoTexto, type CaixaTexto } from './formaBarra.ts';
import { formaDaPosicao, type FormaTrechos } from './formaTrechos.ts';
import { arredondar } from './geometriaBarra.ts';
import { Pincel } from './pincel.ts';
import { anelEsquematico, desenharBarraDoCanto, estriboEsquematico, GANCHO_MIN_MM } from './formaEstribo.ts';
import { textoEscalaImpresso } from './textos.ts';
import type { DesenhoDetalhe } from './tipos.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;
const ESCALAS = [5, 10, 15, 20, 25, 30, 40, 50, 75, 100, 125, 150, 200];
const LARGURA_MAX_MM = 120;
const ALTURA_MAX_MM = 48;
/** Menor trecho legível no papel e comprimento a que um trecho longo é encurtado (com o símbolo de interrupção). */
const TRECHO_MIN_MM = 4;
const TRECHO_ROMPIDO_MM = 90;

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
export function desenharDetalheDobramento(posicao: PosicaoBarra, barra: ArmaduraBarra, lang: Lang, perfil: PerfilCor, negativa = false, variosPassos = false, tirante = false, escalaForcada?: number, mesmaForma: readonly { posicao: PosicaoBarra; soma: string }[] = []): DesenhoDetalhe | null {
  const f = formaDaPosicao(barra, posicao.comprimentoUnitarioCm);
  if (!f) return null;
  if (f.anelRaioM) return desenharAnel(posicao, barra, f, { raioM: f.anelRaioM }, lang, perfil, escalaForcada);
  if (ehEstriboComGanchos(f)) return desenharEstriboDeFechoEmU(posicao, barra, f, lang, perfil, variosPassos, escalaForcada);
  const n = f.trechos.length;
  const nome = `N${posicao.numero}`;
  const papel: PapelTraco = tirante && posicao.papel === 'malha' ? 'barra-tirante' : papelDaPosicao(posicao, barra, negativa);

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
  const real = f.trechos.map((t) => t.mm / 1000);
  // Sempre em proporção real. Cabendo inteira e legível, a barra sai toda em escala; senão os trechos longos são
  // interrompidos (ruptura) e as pernas, ganchos e dobras continuam em escala.
  const cabe = (s: number, len: readonly number[]): boolean => {
    const e = extensao(monta(len));
    return (e.w * 1000) / s <= LARGURA_MAX_MM + 0.5 && (e.h * 1000) / s <= ALTURA_MAX_MM + 0.5;
  };
  const menor = Math.min(...real);
  const legivel = (s: number): boolean => n === 1 || (menor * 1000) / s >= TRECHO_MIN_MM - 1e-6;
  const cortados = (s: number): number[] => real.map((r) => Math.min(r, (TRECHO_ROMPIDO_MM * s) / 1000));
  const forcar = typeof escalaForcada === 'number' && Number.isFinite(escalaForcada) && escalaForcada > 0;
  let escala = forcar ? escalaForcada! : ESCALAS.find((s) => cabe(s, real) && legivel(s)) ?? 0;
  let len: number[] = real;
  if (!forcar && !escala) {
    const legiveis = ESCALAS.filter(legivel);
    escala = [...legiveis].reverse().find((s) => cabe(s, cortados(s))) ?? ESCALAS.find((s) => cabe(s, cortados(s))) ?? ESCALAS[ESCALAS.length - 1]!;
    len = cortados(escala);
  }
  const p = new Pincel(escala, perfil);
  const pts = monta(len);
  const centro = { x: (Math.min(...pts.map((q) => q.x)) + Math.max(...pts.map((q) => q.x))) / 2, y: (Math.min(...pts.map((q) => q.y)) + Math.max(...pts.map((q) => q.y))) / 2 };
  const raio = barra.ganchos?.[0]?.raioDobraM ?? (barra.bitolaMm / 1000) * 2.5;
  p.linha(papel, arredondar(pts, raio));
  // Interrupção nos trechos encurtados: falha branca entre dois traços inclinados.
  for (let k = 0; k < n; k++) {
    if (len[k]! >= real[k]! - 1e-9) continue;
    const a = pts[k]!;
    const b = pts[k + 1]!;
    const L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const u = { x: (b.x - a.x) / L, y: (b.y - a.y) / L };
    const v = { x: -u.y, y: u.x };
    const q = (du: number, dv: number): Vec2 => ({ x: a.x + u.x * (L * 0.72 + p.m(du)) + v.x * p.m(dv), y: a.y + u.y * (L * 0.72 + p.m(du)) + v.y * p.m(dv) });
    p.preencher([q(-1.5, -1.6), q(0.1, -1.6), q(1.5, 1.6), q(-0.1, 1.6)], p.paleta.papel);
    p.seg('cota', q(-1.5, -1.6), q(-0.1, 1.6));
    p.seg('cota', q(0.1, -1.6), q(1.5, 1.6));
  }

  const fonte = E.texto.corpoMm;
  const folga = p.m(1.6);
  // Cota de cada trecho junto a ele, do lado de fora do esquema; trechos verticais levam o texto na vertical.
  const textosFeitos: { x: number; y: number; t: string }[] = [];
  const ocupado: CaixaTexto[] = [];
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
      // Perna curta: o arco da dobra vizinha cairia sobre a cota; a cota passa para fora dele.
      const raioArco = p.m(E.simbolo.setaMm * 1.6);
      const noArco = [k - 1, k].some((d) => {
        if (!f.dobras[d]) return false;
        const v = pts[d + 1]!;
        const de = Math.atan2(v.y - pts[d]!.y, v.x - pts[d]!.x);
        const ate = Math.atan2(pts[d + 2]!.y - v.y, pts[d + 2]!.x - v.x);
        const sx = Math.cos(de) + Math.cos(ate);
        const sy = Math.sin(de) + Math.sin(ate);
        return sx * lado > 0.3 && Math.abs(my + (Math.sign(sy) * -tw) / 2 - v.y) < raioArco + p.m(0.5);
      });
      const xv = mx + lado * (folga + p.m(fonte * 0.5) + (noArco ? raioArco : 0));
      p.textoVertical(xv, my, txt);
      ocupado.push({ x0: xv - p.m(fonte * 0.5), y0: my - tw / 2, x1: xv + p.m(fonte * 0.5), y1: my + tw / 2, texto: txt });
    } else {
      const acima = ny >= 0;
      const q = { x: mx - tw / 2, y: my + (acima ? folga : -folga - p.m(fonte * 0.75)) };
      p.texto(q, txt, { fontMm: fonte });
      ocupado.push(caixaDoTexto(p, q.x, q.y, txt, fonte));
    }
  }
  // Ângulo de cada dobra: arco do prolongamento da barra até o trecho seguinte, com o valor.
  const arcosFeitos: { x: number; y: number; g: number }[] = [];
  f.dobras.forEach((d, k) => {
    const v = pts[k + 1]!;
    if (arcosFeitos.some((q) => Math.abs(q.g - d.anguloGraus) < 1e-6 && Math.hypot(q.x - v.x, q.y - v.y) < p.m(14))) return;
    arcosFeitos.push({ x: v.x, y: v.y, g: d.anguloGraus });
    const a = pts[k]!;
    const b = pts[k + 2]!;
    const ext = { x: (v.x - a.x) / (Math.hypot(v.x - a.x, v.y - a.y) || 1), y: (v.y - a.y) / (Math.hypot(v.x - a.x, v.y - a.y) || 1) };
    const leg = { x: (b.x - v.x) / (Math.hypot(b.x - v.x, b.y - v.y) || 1), y: (b.y - v.y) / (Math.hypot(b.x - v.x, b.y - v.y) || 1) };
    arcoDeAngulo(p, v, ext, leg, d.anguloGraus, `${numeroBr(d.anguloGraus, lang, 1)}°`, ocupado);
  });

  // Legenda: chamada completa, soma dos trechos (fecha com o comprimento total) e raio da dobra.
  const cb = p.caixa();
  const soma = f.trechos.length > 1 ? `C = ${f.trechos.map((t) => textoTrecho(t.cm, lang)).join(' + ')} = ${f.totalCm} cm` : `C = ${f.totalCm} cm`;
  const raioTxt = f.dobras.some((d) => !d.desvio) ? `  R = ${numeroBr(raio * 100, lang, 1)} cm` : '';
  const xc = (cb.minX + cb.maxX) / 2;
  let y = cb.minY - p.m(2.2);
  p.texto({ x: xc, y: y - p.m(fonte * 0.75) }, chamadaDaPosicao(posicao, lang, posicao.quantidade, variosPassos ? null : posicao.espacamentoCm), { center: true });
  y -= p.m(fonte + 1.4);
  p.texto({ x: xc, y: y - p.m(E.texto.notaMm * 0.75) }, soma + raioTxt, { center: true, fontMm: E.texto.notaMm });
  // Outras posições com a mesma forma (muda o trecho longo): a chamada e os trechos de cada uma.
  for (const outra of mesmaForma) {
    y -= p.m(E.texto.notaMm + 2.4);
    p.texto({ x: xc, y: y - p.m(fonte * 0.75) }, chamadaDaPosicao(outra.posicao, lang, outra.posicao.quantidade, null), { center: true });
    y -= p.m(fonte + 1.4);
    p.texto({ x: xc, y: y - p.m(E.texto.notaMm * 0.75) }, outra.soma, { center: true, fontMm: E.texto.notaMm });
  }
  const escTxt = textoEscalaImpresso(lang, escala);
  const cb2 = p.caixa();
  const titulo = [nome, ...mesmaForma.map((q) => `N${q.posicao.numero}`)].join(' ');
  p.titulo({ x: xc, y: cb2.maxY + p.m(2) + p.m(E.texto.tituloMm + 5) }, titulo, escTxt, { center: true });
  const reta = n === 1 && f.dobras.length === 0;
  return { id: `forma-${nome}`, tipo: 'forma', titulo: nome, escala, textoEscala: escTxt, lista: p.lista(), caixa: p.caixa(), ...(reta ? { formaReta: true } : {}) };
}

/** As barras de cada posição (chave) do elemento. */
export function barrasPorPosicao(project: Project, elementoId: Id): Map<string, ArmaduraBarra[]> {
  const out = new Map<string, ArmaduraBarra[]>();
  for (const b of barrasDoElemento(project, elementoId)) {
    const k = chavePosicaoBarra(b);
    const l = out.get(k);
    if (l) l.push(b);
    else out.set(k, [b]);
  }
  return out;
}

/**
 * Um detalhe de dobramento para cada posição distinta do elemento (reta, com dobra, estribo, gancho, desvio, pé de
 * arranque), agrupado junto da tabela de ferros. A tabela de ferros do app é a fonte: nada é recalculado aqui.
 */
export function desenhosDeDobramento(project: Project, elementoId: Id, lang: Lang, perfil: PerfilCor, negativas?: ReadonlySet<string>, escalaForma?: number): DesenhoDetalhe[] {
  const out: DesenhoDetalhe[] = [];
  const porChave = barrasPorPosicao(project, elementoId);
  for (const { posicao, barra } of posicoesComBarrasDoElemento(project, elementoId)) {
    if (!barra) continue;
    const d = desenharDetalheDobramento(posicao, barra, lang, perfil, negativas?.has(posicao.chave), temVariosPassos(porChave.get(posicao.chave) ?? []), ehBloco(project, elementoId), escalaForma);
    if (d) out.push(d);
  }
  return out;
}

export type { FormaTrechos };


/** Estribo retangular fechado por dois ganchos: ponta, quatro lados e ponta, com os ganchos a 135° ou 180°. */
export function ehEstriboComGanchos(f: FormaTrechos): boolean {
  return f.trechos.length === 6 && f.dobras.length === 5 && f.dobras[0]!.anguloGraus >= 125 && f.dobras[4]!.anguloGraus >= 125 && f.dobras.slice(1, 4).every((d) => Math.abs(d.anguloGraus - 90) < 3);
}

/**
 * Detalhe do estribo: forma esquemática com os lados em escala e os dois ganchos dobrando em volta da barra do canto
 * (U de pernas paralelas, legível mesmo em estribo grande), a cota de cada lado e da ponta, o ângulo e a soma que fecha
 * com o comprimento unitário.
 */
function desenharEstriboDeFechoEmU(posicao: PosicaoBarra, barra: ArmaduraBarra, f: FormaTrechos, lang: Lang, perfil: PerfilCor, variosPassos: boolean, escalaForcada?: number): DesenhoDetalhe {
  const nome = `N${posicao.numero}`;
  const lados = f.trechos.slice(1, 5);
  // lados opostos alternam: o par maior fica na horizontal
  const par = lados[0]!.mm + lados[2]!.mm >= lados[1]!.mm + lados[3]!.mm;
  const horiz = (par ? [lados[0]!, lados[2]!] : [lados[1]!, lados[3]!]);
  const vert = (par ? [lados[1]!, lados[3]!] : [lados[0]!, lados[2]!]);
  const larg = (horiz[0]!.mm + horiz[1]!.mm) / 2000;
  const alt = (vert[0]!.mm + vert[1]!.mm) / 2000;
  const forcar = typeof escalaForcada === 'number' && Number.isFinite(escalaForcada) && escalaForcada > 0;
  const escala = forcar ? escalaForcada! : ESCALAS.find((s) => (larg * 1000) / s <= LARGURA_MAX_MM * 0.75 && (alt * 1000) / s <= ALTURA_MAX_MM) ?? ESCALAS[ESCALAS.length - 1]!;
  const p = new Pincel(escala, perfil);
  const gancho = barra.ganchos?.[0];
  const raioM = gancho?.raioDobraM ?? (barra.bitolaMm / 1000) * 2.5;
  // tamanho mínimo no papel da forma (o que é curto demais no estribo real fica maior só aqui; as cotas são as reais)
  const W = Math.max(larg / 2, p.m(9));
  const H = Math.max(alt / 2, p.m(9));
  const e = estriboEsquematico(W, H, raioM, gancho?.comprimentoRetoM ?? 0.05, p.m(GANCHO_MIN_MM.raio), p.m(GANCHO_MIN_MM.ponta), 3, f.dobras[0]!.anguloGraus);
  desenharBarraDoCanto(p, e.canto.c, e.canto.r);
  p.linha(papelDaPosicao(posicao, barra, false), e.pts);
  const fonte = E.texto.corpoMm;
  const folga = p.m(1.8);
  const cota = (cm: number): string => textoTrecho(cm, lang);
  const centrado = (x: number, y: number, t: string): void => p.texto({ x: x - p.m(larguraTextoMm(t, fonte)) / 2, y }, t, { fontMm: fonte });
  centrado(0, H + folga, cota(horiz[0]!.cm));
  centrado(0, -H - folga - p.m(fonte * 0.75), cota(horiz[1]!.cm));
  p.textoVertical(W + folga + p.m(fonte * 0.5), 0, cota(vert[0]!.cm));
  p.textoVertical(-W - folga - p.m(fonte * 0.5), 0, cota(vert[1]!.cm));
  // pontas: a cota junto de cada perna do U (dentro do estribo), com o ângulo do gancho ao lado do canto
  const [e1, e2] = [e.pts[0]!, e.pts[e.pts.length - 1]!];
  const pontasCotadas: { x: number; y: number; t: string }[] = [];
  [e1, e2].forEach((q, i) => {
    const t = cota(f.trechos[i === 0 ? 0 : 5]!.cm);
    // As duas pernas do mesmo gancho ficam vizinhas: a cota igual é escrita uma só vez.
    if (pontasCotadas.some((o) => o.t === t && Math.hypot(o.x - q.x, o.y - q.y) < p.m(8))) return;
    pontasCotadas.push({ x: q.x, y: q.y, t });
    p.texto({ x: q.x + p.m(1), y: q.y - p.m(fonte * (i === 0 ? 0.2 : 1.1)) }, t, { fontMm: E.texto.notaMm });
  });
  // ângulo do gancho à direita do U, por dentro do estribo
  p.texto({ x: Math.max(e1.x, e2.x) + p.m(5), y: H - p.m(1.2 + E.texto.notaMm) }, `${numeroBr(f.dobras[0]!.anguloGraus, lang, 0)}°`, { fontMm: E.texto.notaMm });
  const cb = p.caixa();
  let y = cb.minY - p.m(2.2);
  p.texto({ x: 0, y: y - p.m(fonte * 0.75) }, chamadaDaPosicao(posicao, lang, posicao.quantidade, variosPassos ? null : posicao.espacamentoCm), { center: true });
  y -= p.m(fonte + 1.4);
  p.texto({ x: 0, y: y - p.m(E.texto.notaMm * 0.75) }, `C = ${f.trechos.map((t) => cota(t.cm)).join(' + ')} = ${f.totalCm} cm  R = ${numeroBr(raioM * 100, lang, 1)} cm`, { center: true, fontMm: E.texto.notaMm });
  const escTxt = textoEscalaImpresso(lang, escala);
  const cb2 = p.caixa();
  p.titulo({ x: 0, y: cb2.maxY + p.m(2) + p.m(E.texto.tituloMm + 5) }, nome, escTxt, { center: true });
  return { id: `forma-${nome}`, tipo: 'forma', titulo: nome, escala, textoEscala: escTxt, lista: p.lista(), caixa: p.caixa() };
}

/**
 * Estribo circular: o CAMINHO real da barra (círculo e ganchos) em verdadeira grandeza, com o diâmetro, o ângulo do
 * gancho, o comprimento de cada gancho (a sobra dividida pelas duas pontas) e a conta C = ø × π + gancho + gancho.
 */
function desenharAnel(posicao: PosicaoBarra, barra: ArmaduraBarra, f: FormaTrechos, anel: { raioM: number }, lang: Lang, perfil: PerfilCor, escalaForcada?: number): DesenhoDetalhe {
  const nome = `N${posicao.numero}`;
  const D = f.anelDiametroExternoM ?? anel.raioM * 2;
  const forcar = typeof escalaForcada === 'number' && Number.isFinite(escalaForcada) && escalaForcada > 0;
  const escala = forcar ? escalaForcada! : ESCALAS.find((s) => (D * 1000) / s <= ALTURA_MAX_MM) ?? 100;
  const p = new Pincel(escala, perfil);
  const circ = Math.round(Math.PI * D * 100);
  const sobra = f.totalCm - circ;
  const g0 = barra.ganchos?.[0];
  let pts = f.anelPontos ?? p.pontosArco({ x: 0, y: 0 }, anel.raioM, 0, 360, 72);
  if (g0) {
    const e = anelEsquematico(anel.raioM, g0.raioDobraM, g0.comprimentoRetoM, p.m(GANCHO_MIN_MM.raio), p.m(GANCHO_MIN_MM.ponta), g0.anguloGraus);
    desenharBarraDoCanto(p, e.canto.c, e.canto.r);
    pts = e.pts;
  }
  p.linha('estribo-corte', pts);
  const dTxt = `ø${numeroBr(D * 100, lang, 1)}`;
  p.cotaH(-D / 2, D / 2, -D / 2 - p.m(4), dTxt, { abaixo: true });
  const fonte = E.texto.corpoMm;
  const gancho = barra.ganchos?.[0];
  const meia = textoTrecho(Math.round(sobra * 5) / 10, lang);
  // Ângulo e comprimento junto da ponta de cada gancho, do lado de fora do anel (uma vez só quando as pontas coincidem).
  const pontas = [pts[0]!, pts[pts.length - 1]!];
  const juntas = Math.hypot(pontas[0]!.x - pontas[1]!.x, pontas[0]!.y - pontas[1]!.y) < p.m(8);
  if (sobra > 0 && (f.anelPontos || g0)) {
    pontas.slice(0, juntas ? 1 : 2).forEach((q) => {
      const r = Math.hypot(q.x, q.y) || 1;
      const dir = { x: q.x / r, y: q.y / r };
      const de = { x: dir.x * anel.raioM, y: dir.y * anel.raioM };
      const ate = { x: dir.x * (anel.raioM + p.m(6)), y: dir.y * (anel.raioM + p.m(6)) };
      const lado = dir.x >= 0 ? 1 : -1;
      p.linha('lider', [de, ate, { x: ate.x + lado * p.m(3), y: ate.y }]);
      const txt = `${juntas ? '2 × ' : ''}${meia}${gancho ? ` · ${gancho.anguloGraus}°` : ''}`;
      const w = p.m(larguraTextoMm(txt, E.texto.notaMm));
      p.texto({ x: ate.x + lado * p.m(3.8) - (lado < 0 ? w : 0), y: ate.y - p.m(E.texto.notaMm * 0.37) }, txt, { fontMm: E.texto.notaMm });
    });
  }
  const cb = p.caixa();
  const xc = 0;
  let y = cb.minY - p.m(2.2);
  p.texto({ x: xc, y: y - p.m(fonte * 0.75) }, chamadaDaPosicao(posicao, lang), { center: true });
  y -= p.m(fonte + 1.4);
  const soma = sobra > 0 ? `C = ${dTxt} × π + ${meia} + ${meia} = ${f.totalCm} cm  (${circ} + ${sobra})` : `C = ${dTxt} × π ${sobra >= 0 ? '+' : '-'} ${Math.abs(sobra)} = ${f.totalCm} cm  (${circ} + ${Math.abs(sobra)})`;
  p.texto({ x: xc, y: y - p.m(E.texto.notaMm * 0.75) }, soma, { center: true, fontMm: E.texto.notaMm });
  const escTxt = textoEscalaImpresso(lang, escala);
  const cb2 = p.caixa();
  p.titulo({ x: xc, y: cb2.maxY + p.m(2) + p.m(E.texto.tituloMm + 5) }, nome, escTxt, { center: true });
  return { id: `forma-${nome}`, tipo: 'forma', titulo: nome, escala, textoEscala: escTxt, lista: p.lista(), caixa: p.caixa() };
}
