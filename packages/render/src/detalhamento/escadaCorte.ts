import type { Vec2 } from '@hestia/geom';
import { marcasDeExibicao } from './marcas.ts';
import {
  cotaDeNivel,
  cotaDistribuicao,
  desenharDesdobradas,
  desenharTransversalDesdobrada,
  segmentosDe,
  textoCotaDecimal,
  cruzaCaixa,
  tracosDesenhados,
  type BarraDesdobrada,
  type Segmento,
} from './escadaDesdobrada.ts';
import type { Lang } from '../i18n.ts';
import {
  barrasDoElemento,
  chavePosicaoBarra,
  encontroDoLance,
  posicoesComBarrasDoElemento,
  stairBaseZ,
  type ArmaduraBarra,
  type LanceEscada,
  type Project,
  type Stair,
  type StairType,
  type VizinhosEscada,
} from '@hestia/model';
import { chamadaDaPosicao } from './chamadas.ts';
import { ESTILO_DESENHO_DETALHAMENTO, textoCota, larguraTextoMm } from './estilo.ts';
import { concretoDoCorte, encontroNoCorte, type ConcretoDoCorte, type EncontroNoCorte } from './escadaConcreto.ts';
import { caixaDoTexto, caixasSeCruzam, Pincel } from './pincel.ts';
import { textoEscalaImpresso, tx } from './textos.ts';
import type { DesenhoDetalhe, OpcoesDetalhe } from './tipos.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;

interface Local {
  s: number;
  n: number;
  z: number;
}

/** Trecho da barra dentro de `[s0, s1]` no comprimento e `[n0, n1]` na largura, ou vazio. */
function recortarNaFaixa(pts: readonly Local[], s0: number, s1: number, n0: number, n1: number): Local[] {
  const out: Local[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    let t0 = 0;
    let t1 = 1;
    for (const [ini, fim, min, max] of [[a.s, b.s, s0, s1], [a.n, b.n, n0, n1]] as const) {
      const d = fim - ini;
      if (Math.abs(d) < 1e-9) {
        if (ini < min || ini > max) t1 = -1;
      } else {
        const u = (min - ini) / d;
        const v = (max - ini) / d;
        t0 = Math.max(t0, Math.min(u, v));
        t1 = Math.min(t1, Math.max(u, v));
      }
    }
    if (t1 <= t0) continue;
    const em = (t: number): Local => ({ s: a.s + (b.s - a.s) * t, n: a.n + (b.n - a.n) * t, z: a.z + (b.z - a.z) * t });
    const p = em(t0);
    const ult = out[out.length - 1];
    if (!ult || Math.hypot(ult.s - p.s, ult.z - p.z) > 1e-9) out.push(p);
    out.push(em(t1));
  }
  return out;
}

const longa = (i: { pts: Local[] }): boolean => Math.max(...i.pts.map((q) => q.s)) - Math.min(...i.pts.map((q) => q.s)) > 0.04;

/** Centro do ponto transversal encostado por dentro na barra mais próxima, inteiro (sem ficar por baixo da linha). */
function encostar(q: Vec2, distancia: number, trechos: readonly [Vec2, Vec2][]): Vec2 {
  let melhor: { d: number; pe: Vec2; a: Vec2; b: Vec2 } | null = null;
  for (const [a, b] of trechos) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    const pe = { x: a.x + dx * t, y: a.y + dy * t };
    const d = Math.hypot(q.x - pe.x, q.y - pe.y);
    if (!melhor || d < melhor.d) melhor = { d, pe, a, b };
  }
  if (!melhor || melhor.d > 0.03) return q;
  // Normal da barra, do lado em que a transversal está.
  let n = { x: -(melhor.b.y - melhor.a.y), y: melhor.b.x - melhor.a.x };
  const len = Math.hypot(n.x, n.y) || 1;
  const lado = (q.x - melhor.pe.x) * n.x + (q.y - melhor.pe.y) * n.y;
  const sinal = Math.abs(lado) > 1e-9 ? Math.sign(lado) : Math.sign(n.y) || 1;
  n = { x: (n.x / len) * sinal, y: (n.y / len) * sinal };
  return { x: melhor.pe.x + n.x * distancia, y: melhor.pe.y + n.y * distancia };
}

export function desenharCorteEscada(
  project: Project,
  stair: Stair,
  tipo: StairType,
  marca: string,
  opcoes: OpcoesDetalhe,
  l: LanceEscada,
  lances: readonly LanceEscada[],
  viz: VizinhosEscada,
): DesenhoDetalhe {
  const lang = opcoes.lang ?? project.lang ?? 'pt';
  const perfil = opcoes.perfil ?? 'mono';
  const escala = opcoes.escalaCorte ?? 25;
  const z0 = stairBaseZ(project, stair);
  const letra = String.fromCharCode(65 + (l.indice % 26));
  const p = new Pincel(escala, perfil);
  const paraLocal = (q: readonly [number, number, number]): Local => {
    const dx = q[0] - l.origem.x;
    const dy = q[1] - l.origem.y;
    return { s: dx * l.eixo.x + dy * l.eixo.y, n: -dx * l.eixo.y + dy * l.eixo.x, z: q[2] - z0 };
  };
  const todas = barrasDoElemento(project, stair.id).map((b) => ({ b, pts: b.pontos.map((q) => paraLocal(q)) }));
  const proprias = todas.filter(({ b }) => b.lanceIndice === undefined || b.lanceIndice === l.indice);
  const alemDe = (lado: 'ini' | 'fim'): number =>
    Math.max(0, ...proprias.flatMap(({ pts }) => pts.map((q) => (lado === 'ini' ? -q.s : q.s - l.L))));
  const ini = encontroNoCorte(encontroDoLance(stair, tipo, lances, viz, l, 'ini'), alemDe('ini'));
  const fim = encontroNoCorte(encontroDoLance(stair, tipo, lances, viz, l, 'fim'), alemDe('fim'));
  const c = concretoDoCorte(l, ini, fim, z0, marcasDeExibicao(project));
  desenharConcreto(p, l, c, z0);

  // Barras do lance e, de outros lances, o trecho que passa pela faixa deste corte.
  const lado = l.ponto(0, 1);
  const n1 = paraLocal([lado.x, lado.y, 0]).n;
  const meioN = n1 / 2;
  const janela = todas.map(({ b, pts }) => {
    if (b.lanceIndice === undefined || b.lanceIndice === l.indice) return { b, pts };
    // Barra que cruza o plano em viés (nem ao longo do lance, nem atravessada): só o ponto onde é cortada.
    const inclinada = pts.slice(1).some((q, i) => {
      const ds = Math.abs(q.s - pts[i]!.s);
      const dn = Math.abs(q.n - pts[i]!.n);
      return dn > 0.05 && ds > 0.05 && Math.min(ds, dn) > 0.1 * Math.max(ds, dn);
    });
    if (inclinada) {
      const furo = pts.slice(1).flatMap((q, i) => {
        const a = pts[i]!;
        if ((a.n - meioN) * (q.n - meioN) > 0 || Math.abs(q.n - a.n) < 1e-9) return [];
        const t = (meioN - a.n) / (q.n - a.n);
        const s = a.s + (q.s - a.s) * t;
        return s > c.minS + 0.02 && s < c.maxS - 0.02 ? [{ s, z: a.z + (q.z - a.z) * t }] : [];
      })[0];
      return { b, pts: furo ? [{ s: furo.s, n: meioN - 0.02, z: furo.z }, { s: furo.s, n: meioN + 0.02, z: furo.z }] : [] };
    }
    const corte = recortarNaFaixa(pts, c.minS, c.maxS, Math.min(0, n1), Math.max(0, n1));
    const nasPontas = corte.every((q) => q.s <= 0.3 || q.s >= l.L - 0.3);
    const noNivel = corte.every((q) => q.z >= c.minZ - 1e-6 && q.z <= c.maxZ + 1e-6);
    return { b, pts: (nasPontas || !!ini.e.continuo || !!fim.e.continuo) && noNivel ? corte : [] };
  });

  const porChave = new Map<string, { b: ArmaduraBarra; pts: Local[] }[]>();
  for (const item of janela) {
    if (item.pts.length < 2) continue;
    const k = chavePosicaoBarra(item.b);
    const lista = porChave.get(k);
    if (lista) lista.push(item);
    else porChave.set(k, [item]);
  }
  interface Alvo {
    texto: string;
    ponto: Vec2;
    inclinado: boolean;
  }
  const alvos: Alvo[] = [];
  const vistas = new Set<string>();
  const usados: number[] = [];
  // Os pontos só entram depois de todas as linhas, para saber em qual barra cada um encosta.
  const transversais: { q: Vec2; raio: number; cor: string; pontos: Vec2[]; chave: string; propria: boolean }[] = [];
  const longitudinais: [Vec2, Vec2][] = [];
  const posicoes = posicoesComBarrasDoElemento(project, stair.id);
  const emOrdem = [...posicoes].sort((a, b) => Number(!porChave.get(a.posicao.chave)?.some(longa)) - Number(!porChave.get(b.posicao.chave)?.some(longa)));
  const escritas = new Map<string, { pontos: Vec2[]; trechos: [Vec2, Vec2][] }>();
  const desdobradas: BarraDesdobrada[] = [];
  for (const { posicao } of emOrdem) {
    const lista = porChave.get(posicao.chave) ?? [];
    if (lista.length === 0) continue;
    const ehEstribo = posicao.papel === 'estribo' || posicao.papel === 'estriboVertical';
    const pontos: Vec2[] = [];
    const trechos: [Vec2, Vec2][] = [];
    for (const { b, pts } of lista) {
      const face = b.face ?? 'inferior';
      const cor = ehEstribo ? p.paleta.estriboCorte : face === 'superior' ? p.paleta.negativa : p.paleta.barra;
      // Barra atravessada com pernas: o ponto é o do trecho que cruza a largura.
      const trechoLargo = pts.slice(1).map((q, i) => [pts[i]!, q] as const).sort((u, v) => Math.abs(v[1].n - v[0].n) - Math.abs(u[1].n - u[0].n))[0]!;
      const cruza = Math.abs(trechoLargo[1].n - trechoLargo[0].n) > 0.5 * (Math.max(...pts.map((q) => q.n)) - Math.min(...pts.map((q) => q.n)));
      const vista = cruza && Math.abs(trechoLargo[1].s - trechoLargo[0].s) < 0.04 ? [...trechoLargo] : pts;
      const ss = vista.map((q) => q.s);
      const ns = vista.map((q) => q.n);
      const ds = Math.max(...ss) - Math.min(...ss);
      const dn = Math.max(...ns) - Math.min(...ns);
      if (dn > 0.03 && ds <= Math.max(dn * 0.5, 0.04)) {
        const q = { x: (Math.max(...ss) + Math.min(...ss)) / 2, y: vista.reduce((a, v) => a + v.z, 0) / vista.length };
        transversais.push({ q, raio: Math.max(b.raioM ?? b.bitolaMm / 2000, p.m(E.simbolo.pontoMinMm)), cor, pontos, chave: posicao.chave, propria: b.lanceIndice === l.indice });
        continue;
      }
      const caminho: Vec2[] = [];
      for (const q of pts) {
        const ult = caminho[caminho.length - 1];
        if (!ult || Math.hypot(q.s - ult.x, q.z - ult.y) > 1e-9) caminho.push({ x: q.s, y: q.z });
      }
      if (caminho.length < 2) continue;
      const chave = `${face}|${caminho.map((q) => `${q.x.toFixed(3)},${q.y.toFixed(3)}`).join(';')}`;
      if (vistas.has(chave)) continue;
      vistas.add(chave);
      p.linha(ehEstribo ? 'estribo-corte' : face === 'superior' ? 'barra-negativa' : 'barra', caminho);
      for (let i = 0; i + 1 < caminho.length; i++) trechos.push([caminho[i]!, caminho[i + 1]!]);
      if (b.lanceIndice === l.indice && !desdobradas.some((d) => d.posicao.chave === posicao.chave)) desdobradas.push({ posicao, barra: b, caminho });
    }
    longitudinais.push(...trechos);
    escritas.set(posicao.chave, { pontos, trechos });
  }
  for (const t of transversais) {
    const c2 = encostar(t.q, t.raio + p.m(E.linhaMm.barra) / 2, longitudinais);
    p.ponto(c2, t.raio, t.cor);
    t.pontos.push(c2);
  }
  for (const { posicao } of posicoes) {
    const item = escritas.get(posicao.chave);
    // Desdobrada ou cotada aqui embaixo dispensa a chamada sobre o concreto.
    if (!item || desdobradas.some((d) => d.posicao.chave === posicao.chave) || transversais.some((t) => t.chave === posicao.chave && t.propria)) continue;
    const { pontos, trechos } = item;
    // Chamada no maior trecho (ou num ponto), em posições do lance ainda livres.
    const inclinados = trechos.filter(([a, b]) => Math.abs(b.y - a.y) > 0.05 && Math.abs(b.x - a.x) > 0.3);
    const escolha = (inclinados.length ? inclinados : trechos).sort((u, v) => Math.hypot(v[1].x - v[0].x, v[1].y - v[0].y) - Math.hypot(u[1].x - u[0].x, u[1].y - u[0].y))[0];
    let ponto: Vec2 | null = null;
    let inclinado = false;
    const fracao = [0.62, 0.84, 0.42, 0.24][usados.length % 4]!;
    if (escolha) {
      const [a, b] = escolha;
      inclinado = Math.abs(b.y - a.y) > 0.05;
      const [esq, dir] = a.x <= b.x ? [a, b] : [b, a];
      const t = inclinado ? fracao : 0.6;
      ponto = { x: esq.x + (dir.x - esq.x) * t, y: esq.y + (dir.y - esq.y) * t };
    } else if (pontos.length) {
      ponto = pontos[Math.min(pontos.length - 1, Math.floor(pontos.length * fracao))]!;
      inclinado = true;
    }
    if (!ponto) continue;
    if (inclinado) usados.push(ponto.x);
    alvos.push({ texto: chamadaDaPosicao(posicao, lang, posicao.quantidade), ponto, inclinado });
  }

  const fundo = acompanhamento(p, l, c, transversais, desdobradas, posicoes, todas, z0, lang);
  cotas(p, l, c, [ini, fim], z0, fundo, lang);
  niveis(p, l, [ini, fim], z0, lang);
  nomesDasVigas(p, l, c);
  // Chamadas abaixo da laje: o líder sai perpendicular ao lance (ou para baixo, no trecho horizontal).
  const sen = l.tan * l.cos;
  for (const a of alvos.sort((u, v) => u.ponto.x - v.ponto.x)) {
    const dir = a.inclinado ? { x: sen, y: -l.cos } : { x: 0.35, y: -0.94 };
    const cands: Vec2[] = [13, 19, 26, 33, 41, 50, 58, 66, 74, 82, 90, 98].flatMap((d) =>
      [0, 14, -14, 28, -28].map((dx) => ({ x: a.ponto.x + dir.x * p.m(d) + p.m(dx), y: a.ponto.y + dir.y * p.m(d) })),
    );
    // Folga entre as chamadas e fora das vigas em seção e dos nomes delas.
    const folga = p.m(1.5);
    const livres = cands.filter((q) => {
      const cx = caixaDoTexto(p, q, a.texto);
      return !p.colideTexto(cx, folga) && !c.vigas.some((v) => caixasSeCruzam(cx, { x0: v.s0, y0: v.z0, x1: v.s1, y1: v.z1 }, folga));
    });
    const caixa = p.textoEmLugar(a.texto, livres.length ? livres : cands, {});
    p.linha('lider', [a.ponto, { x: caixa.x0 - p.m(2), y: (caixa.y0 + caixa.y1) / 2 }, { x: caixa.x0 - p.m(0.8), y: (caixa.y0 + caixa.y1) / 2 }]);
  }

  const nome = `${marca} ${tx(lang, 'corte')} ${letra}-${letra}`;
  // Título embaixo do desenho, como na prancha de obra.
  const cb = p.caixa();
  const titulo = `${tx(lang, 'corteTitulo')} ${letra}-${letra} (${tx(lang, 'lanceSigla')}${l.ci + 1})`;
  p.titulo({ x: (cb.minX + cb.maxX) / 2, y: cb.minY - p.m(5) }, titulo, textoEscalaImpresso(lang, escala), { center: true, elemento: true });
  return {
    id: `corte-${letra}`,
    tipo: 'corte',
    titulo: nome,
    escala,
    textoEscala: textoEscalaImpresso(lang, escala),
    lista: p.lista(),
    caixa: p.caixa(),
  };
}

function desenharConcreto(p: Pincel, l: LanceEscada, c: ConcretoDoCorte, z0: number): void {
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
function nomesDasVigas(p: Pincel, l: LanceEscada, c: ConcretoDoCorte): void {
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
function cotas(p: Pincel, l: LanceEscada, c: ConcretoDoCorte, encontros: readonly EncontroNoCorte[], z0: number, fundo: number, lang: Lang): void {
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
  const s = l.s0 + l.passo * Math.max(1, Math.round(l.n * 0.3)) + l.passo * 0.5;
  const normal = { x: -l.tan * l.cos, y: l.cos };
  const a = { x: s, y: za + (s - l.s0) * l.tan - l.tv };
  const em = (d: number): Vec2 => ({ x: a.x + normal.x * d, y: a.y + normal.y * d });
  p.linha('cota', [em(-p.m(8)), em(l.esp)]);
  p.tique(a);
  p.tique(em(l.esp));
  p.textoGirado(em(-p.m(11)), (Math.atan(l.tan) * 180) / Math.PI, textoCota(l.esp));
  for (const q of encontros) {
    if (q.e.tipo !== 'patamar') continue;
    const ponta = q.e.lado === 'ini' ? 0 : l.L;
    const fora = ponta + (q.e.lado === 'ini' ? -q.ext : q.ext);
    const zt = q.e.zTopo - z0;
    p.cotaH(Math.min(ponta, fora), Math.max(ponta, fora), zt + p.m(9), textoCota(q.ext), { yRef: zt });
  }
}

interface PontoTransversal {
  q: Vec2;
  chave: string;
  propria: boolean;
}

/** Abaixo do corte: a distribuição das transversais, as barras desdobradas e a transversal. Devolve a cota mais baixa. */
function acompanhamento(
  p: Pincel,
  l: LanceEscada,
  c: ConcretoDoCorte,
  transversais: readonly PontoTransversal[],
  desdobradas: readonly BarraDesdobrada[],
  posicoes: ReturnType<typeof posicoesComBarrasDoElemento>,
  todas: readonly { b: ArmaduraBarra }[],
  z0: number,
  lang: Lang,
): number {
  let obstaculos: Segmento[] = [...c.aneis.flatMap((a) => segmentosDe(a, true)), ...c.vigas.flatMap((v) => segmentosDe([{ x: v.s0, y: v.z0 }, { x: v.s1, y: v.z0 }], false))];
  const chaves = [...new Set(transversais.filter((t) => t.propria).map((t) => t.chave))];
  for (const chave of chaves) {
    const posicao = posicoes.find((x) => x.posicao.chave === chave)!.posicao;
    const pontos = transversais.filter((t) => t.chave === chave && t.propria).map((t) => t.q).sort((a, b) => a.x - b.x);
    const esp = posicao.espacamentoCm ? ` c/${posicao.espacamentoCm}` : '';
    // No lance, a cota acompanha a inclinação; nos patamares, fica na horizontal.
    const trechos = [pontos.filter((q) => q.x < -1e-6), pontos.filter((q) => q.x >= -1e-6 && q.x <= l.L + 1e-6), pontos.filter((q) => q.x > l.L + 1e-6)];
    trechos.forEach((t, i) => {
      if (t.length < 2) return;
      const [a, b] = [t[0]!, t[t.length - 1]!];
      const naFace = (q: Vec2): Vec2 => ({ x: q.x, y: i === 1 ? Math.min(q.y, fundoDaLaje(l, q.x, z0)) : q.y });
      obstaculos = [...obstaculos, ...cotaDistribuicao(p, naFace(a), naFace(b), `${t.length} N${posicao.numero}${esp}`)];
    });
  }
  obstaculos = desenharDesdobradas(p, desdobradas, obstaculos, lang);
  let fundo = Math.min(c.minZ, ...obstaculos.flatMap(([a, b]) => [a.y, b.y]));
  for (const chave of chaves) {
    const item = posicoes.find((x) => x.posicao.chave === chave)!;
    const quantas = todas.filter(({ b }) => b.lanceIndice === l.indice && chavePosicaoBarra(b) === chave).length;
    if (item.barra) fundo = desenharTransversalDesdobrada(p, item.posicao, item.barra, quantas, c.minS + (c.maxS - c.minS) * 0.72, fundo, lang);
  }
  return fundo;
}

/** Face de baixo da laje inclinada na posição `s`. */
const fundoDaLaje = (l: LanceEscada, s: number, z0: number): number => l.za - z0 + (s - l.s0) * l.tan - l.tv;

/** Cota de nível no piso de saída, nos patamares e na chegada. */
function niveis(p: Pincel, l: LanceEscada, encontros: readonly EncontroNoCorte[], z0: number, lang: Lang): void {
  for (const q of encontros) {
    const ini = q.e.lado === 'ini';
    const ponta = ini ? 0 : l.L;
    const vao = temPlacaNaPonta(q) ? q.ext : 0.45;
    const topo = temPlacaNaPonta(q) ? q.e.zTopo : ini ? l.za : l.zb;
    const x = ponta + (ini ? -1 : 1) * vao * 0.7 - (ini ? 0 : p.m(4));
    cotaDeNivel(p, x, topo - z0, textoCotaDecimal(topo, lang));
  }
}

const temPlacaNaPonta = (q: EncontroNoCorte): boolean => q.e.tipo === 'patamar' || q.e.tipo === 'laje';
