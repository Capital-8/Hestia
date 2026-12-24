import { pointInRing, type Vec2 } from '@hestia/geom';
import { marcasDeExibicao } from './marcas.ts';
import {
  cotaDistribuicao,
  desenharDesdobradas,
  desenharTransversalDesdobrada,
  segmentosDe,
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
import { ESTILO_DESENHO_DETALHAMENTO } from './estilo.ts';
import { colocarChamadas, type Alvo } from './escadaChamadas.ts';
import { concretoDoCorte, encontroNoCorte, type ConcretoDoCorte } from './escadaConcreto.ts';
import { Pincel } from './pincel.ts';
import { cotas, desenharConcreto, niveis, nomesDasVigas } from './escadaCorteCotas.ts';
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

/** Ponto em cima da perna vertical de um gancho sai para o lado em que está, para aparecer inteiro por dentro dele. */
function aoLadoDoGancho(q: Vec2, distancia: number, trechos: readonly [Vec2, Vec2][]): Vec2 {
  const perna = trechos.find(([a, b]) => Math.abs(b.x - a.x) < 1e-6 && Math.abs(q.x - a.x) < distancia && q.y > Math.min(a.y, b.y) - distancia && q.y < Math.max(a.y, b.y) + distancia);
  return perna ? { x: perna[0].x + (q.x < perna[0].x ? -distancia : distancia), y: q.y } : q;
}

/** Centro do ponto transversal encostado por dentro na barra mais próxima, inteiro (sem ficar por baixo da linha). */
function encostar(q: Vec2, distancia: number, trechos: readonly [Vec2, Vec2][], porBaixo = false): Vec2 {
  let melhor: { d: number; pe: Vec2; a: Vec2; b: Vec2 } | null = null;
  for (const [a, b] of trechos) {
    if (Math.abs(b.x - a.x) < 1e-6) continue;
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
  const sinal = porBaixo ? -Math.sign(n.y) || -1 : Math.abs(lado) > 1e-9 ? Math.sign(lado) : Math.sign(n.y) || 1;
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
  // Posição de comprimento variável: vale a barra mais perto do plano de corte (o meio da largura do lance).
  const meio = l.ponto(0, 0.5);
  const meioN = paraLocal([meio.x, meio.y, 0]).n;
  const doPlano = new Map<string, (typeof proprias)[number]>();
  // O comprimento é o do plano: entre as barras, a mais próxima que não passa da borda cortada (patamar ou viga).
  const eIni = encontroDoLance(stair, tipo, lances, viz, l, 'ini');
  const eFim = encontroDoLance(stair, tipo, lances, viz, l, 'fim');
  const borda = (e: typeof eIni): number => {
    const n = e.naLinha(0.5);
    if (e.tipo === 'patamar') return n.alcance - 0.02;
    const viga = n.longe ?? n.perto;
    return viga ? viga.u1 - 0.0285 : Infinity;
  };
  const [bIni, bFim] = [borda(eIni), borda(eFim)];
  const longe = (i: (typeof proprias)[number]): number => {
    const sobra = Math.max(0, ...i.pts.map((q) => -q.s - bIni), ...i.pts.map((q) => q.s - l.L - bFim));
    return (sobra > 1e-6 ? 1000 + sobra : 0) + Math.abs(i.pts.reduce((s, q) => s + q.n, 0) / i.pts.length - meioN);
  };
  for (const item of proprias) {
    if (!item.b.variavel || !longa(item)) continue;
    const atual = doPlano.get(item.b.variavel.chave);
    if (!atual || longe(item) < longe(atual)) doPlano.set(item.b.variavel.chave, item);
  }
  const noPlano = proprias.filter((i) => !i.b.variavel || !longa(i) || doPlano.get(i.b.variavel.chave) === i);
  // Borda em viés: a barra variável mais próxima ainda fica ao lado do plano; no corte a ponta vai até onde chega a barra
  // que passa nele, com o mesmo recuo da face.
  const lateral = l.ponto(0, 1);
  const larguraN = paraLocal([lateral.x, lateral.y, 0]).n;
  const noPlanoDoCorte = (b: ArmaduraBarra, pts: Local[]): Local[] => {
    if (!b.variavel || !longa({ pts })) return pts;
    const f = pts.reduce((s, q) => s + q.n, 0) / pts.length / larguraN;
    let out = pts;
    for (const [e, fora] of [[eIni, (q: Local) => -q.s], [eFim, (q: Local) => q.s - l.L]] as const) {
      const aqui = e.naLinha(f);
      const la = e.naLinha(0.5);
      const face = (n: typeof aqui): number => (e.tipo === 'patamar' ? n.alcance : ((n.longe ?? n.perto)?.u1 ?? Infinity));
      const ponta = Math.max(...out.map(fora));
      const d = face(la) - face(aqui);
      if (!Number.isFinite(d) || Math.abs(d) < 0.002 || ponta <= 0 || face(aqui) - ponta > 0.06) continue;
      const sinal = e === eIni ? -1 : 1;
      out = out.map((q) => (fora(q) > ponta - 1e-6 ? { ...q, s: q.s + sinal * d } : q));
    }
    return out;
  };
  const alemDe = (lado: 'ini' | 'fim'): number =>
    Math.max(0, ...noPlano.flatMap(({ pts }) => pts.map((q) => (lado === 'ini' ? -q.s : q.s - l.L))));
  const ini = encontroNoCorte(eIni, alemDe('ini'));
  const fim = encontroNoCorte(eFim, alemDe('fim'));
  const c = concretoDoCorte(l, ini, fim, z0, marcasDeExibicao(project));
  desenharConcreto(p, l, c, z0);
  // Apoio em viés: a barra vizinha passa milímetros da face cortada; no plano ela para na face.
  const noApoio = (q: Local, i: number, pts: readonly Local[]): Local => {
    const s = q.s < -bIni && q.s > -bIni - 0.03 ? -bIni : q.s > l.L + bFim && q.s < l.L + bFim + 0.03 ? l.L + bFim : q.s;
    if (s === q.s) return q;
    // A ponta do trecho inclinado anda sobre ele, sem mudar a inclinação (nem o cobrimento).
    const v = [pts[i - 1], pts[i + 1]].find((o) => o && Math.abs(o.s - q.s) > 0.05);
    return { ...q, s, z: v ? q.z + ((v.z - q.z) / (v.s - q.s)) * (s - q.s) : q.z };
  };

  // Barras do lance e, de outros lances, o trecho que passa pela faixa deste corte.
  const lado = l.ponto(0, 1);
  const n1 = paraLocal([lado.x, lado.y, 0]).n;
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
      const naPeca = furo && c.aneis.some((anel) => pointInRing({ x: furo.s, y: furo.z }, anel));
      return { b, pts: furo && naPeca ? [{ s: furo.s, n: meioN - 0.02, z: furo.z }, { s: furo.s, n: meioN + 0.02, z: furo.z }] : [] };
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
  const alvos: Alvo[] = [];
  const usados: number[] = [];
  // Os pontos só entram depois de todas as linhas, para saber em qual barra cada um encosta.
  const transversais: { q: Vec2; raio: number; cor: string; pontos: Vec2[]; chave: string; grupo: string; negativa: boolean; propria: boolean }[] = [];
  const longitudinais: [Vec2, Vec2][] = [];
  const deBaixo: [Vec2, Vec2][] = [];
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
    // Da mesma posição, o corte desenha a barra que passa no plano; as vizinhas quase sobrepostas não se repetem.
    const desenhadas: { face: string; caminho: Vec2[] }[] = [];
    for (const { b, pts } of [...lista].sort((u, v) => longe(u) - longe(v))) {
      if (b.variavel && longa({ pts }) && doPlano.get(b.variavel.chave)?.b !== b) continue;
      const face = b.face ?? 'inferior';
      const cor = ehEstribo ? p.paleta.estriboCorte : face === 'superior' ? p.paleta.negativa : p.paleta.barra;
      // Barra atravessada com pernas: o ponto é o do trecho que cruza a largura.
      const trechoLargo = pts.slice(1).map((q, i) => [pts[i]!, q] as const).sort((u, v) => Math.abs(v[1].n - v[0].n) - Math.abs(u[1].n - u[0].n))[0]!;
      const cruza = Math.abs(trechoLargo[1].n - trechoLargo[0].n) > 0.5 * (Math.max(...pts.map((q) => q.n)) - Math.min(...pts.map((q) => q.n)));
      const vista = cruza && Math.abs(trechoLargo[1].s - trechoLargo[0].s) < 0.04 ? [...trechoLargo] : pts.map(noApoio);
      const ss = vista.map((q) => q.s);
      const ns = vista.map((q) => q.n);
      const ds = Math.max(...ss) - Math.min(...ss);
      const dn = Math.max(...ns) - Math.min(...ns);
      if (dn > 0.03 && ds <= Math.max(dn * 0.5, 0.04)) {
        // Ponto só onde o plano de corte passa pela barra.
        if (Math.min(...ns) > meioN + 0.01 || Math.max(...ns) < meioN - 0.01) continue;
        const q = { x: (Math.max(...ss) + Math.min(...ss)) / 2, y: vista.reduce((a, v) => a + v.z, 0) / vista.length };
        transversais.push({ q, raio: Math.max(b.raioM ?? b.bitolaMm / 2000, p.m(E.simbolo.pontoMinMm)), cor, pontos, chave: posicao.chave, grupo: `${posicao.chave}|${b.negativaApoio ?? ''}`, negativa: !!b.negativaApoio, propria: b.lanceIndice === l.indice });
        continue;
      }
      const emCorte = (lista: readonly Local[]): Vec2[] => {
        const out: Vec2[] = [];
        for (const q of lista.map(noApoio)) {
          const ult = out[out.length - 1];
          if (!ult || Math.hypot(q.s - ult.x, q.z - ult.y) > 1e-9) out.push({ x: q.s, y: q.z });
        }
        return out;
      };
      const caminho = emCorte(noPlanoDoCorte(b, pts));
      if (caminho.length < 2) continue;
      const igual = (d: { face: string; caminho: Vec2[] }): boolean =>
        d.face === face && d.caminho.length === caminho.length && d.caminho.every((q, i) => Math.hypot(q.x - caminho[i]!.x, q.y - caminho[i]!.y) < 0.03);
      if (desenhadas.some(igual)) continue;
      desenhadas.push({ face, caminho });
      p.linha(ehEstribo ? 'estribo-corte' : face === 'superior' ? 'barra-negativa' : 'barra', caminho);
      for (let i = 0; i + 1 < caminho.length; i++) trechos.push([caminho[i]!, caminho[i + 1]!]);
      if (!b.negativaApoio) for (let i = 0; i + 1 < caminho.length; i++) deBaixo.push([caminho[i]!, caminho[i + 1]!]);
      if (b.lanceIndice === l.indice && !desdobradas.some((d) => d.posicao.chave === posicao.chave)) desdobradas.push({ posicao, barra: b, caminho });
    }
    longitudinais.push(...trechos);
    escritas.set(posicao.chave, { pontos, trechos });
  }
  // Na rampa as barras de cima e de baixo passam perto: cada transversal encosta só nas suas, e a de cima por baixo.
  const juntos = transversais.map((t) => encostar(t.q, t.raio + p.m(E.linhaMm.barra) / 2, l.liso && !t.negativa ? deBaixo : longitudinais, !!l.liso && t.negativa));
  const postos = transversais.map((t, i) => {
    // Mesma posição na mesma cota: todos sobem o mesmo tanto e nenhum sai do lugar em planta.
    const iguais = juntos.filter((_, k) => transversais[k]!.chave === t.chave && Math.abs(transversais[k]!.q.y - t.q.y) < 0.002);
    const sobe = iguais.length > 1 ? iguais.map((q) => q.y - t.q.y).reduce((a, d) => (Math.abs(d) > Math.abs(a) ? d : a), 0) : 0;
    const junto = iguais.length > 1 ? { x: t.q.x, y: t.q.y + sobe } : juntos[i]!;
    const c2 = aoLadoDoGancho(c.aneis.some((anel) => pointInRing(junto, anel)) ? junto : t.q, t.raio + p.m(E.linhaMm.barra) / 2, longitudinais);
    return { ...c2 };
  });
  // Na rampa as duas camadas passam perto: o ponto de cima que tocaria um de baixo sai para o lado.
  if (l.liso) {
    transversais.forEach((t, i) => {
      if (!t.negativa) return;
      transversais.forEach((u, k) => {
        const [a, b] = [postos[i]!, postos[k]!];
        const min = t.raio + u.raio + 0.004;
        if (!u.negativa && Math.hypot(a.x - b.x, a.y - b.y) < min) a.x = b.x + (a.x < b.x ? -1 : 1) * Math.sqrt(min ** 2 - (a.y - b.y) ** 2);
      });
    });
  }
  transversais.forEach((t, i) => {
    p.ponto(postos[i]!, t.raio, t.cor);
    t.pontos.push(postos[i]!);
  });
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
  colocarChamadas(p, alvos, l, c);

  const nome = `${marca} ${tx(lang, 'corte')} ${letra}-${letra}`;
  // Título embaixo do desenho, como na prancha de obra.
  const cb = p.caixa();
  const titulo = `${tx(lang, 'corteTitulo')} ${letra}-${letra} (${tx(lang, l.liso ? 'lanceSiglaRampa' : 'lanceSigla')}${l.ci + 1})`;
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

interface PontoTransversal {
  q: Vec2;
  chave: string;
  /** Posição e apoio: a mesma posição na saída e na chegada é distribuída em separado. */
  grupo: string;
  negativa: boolean;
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
  // As da armadura superior vêm depois, numa linha de cota mais abaixo que a das outras.
  const grupos = [...new Map(transversais.filter((t) => t.propria).map((t) => [t.grupo, t])).values()].sort((a, b) => Number(a.negativa) - Number(b.negativa));
  for (const { grupo, chave, negativa } of grupos) {
    const posicao = posicoes.find((x) => x.posicao.chave === chave)!.posicao;
    const pontos = transversais.filter((t) => t.grupo === grupo && t.propria).map((t) => t.q).sort((a, b) => a.x - b.x);
    const esp = posicao.espacamentoCm ? ` c/${posicao.espacamentoCm}` : '';
    // No lance, a cota acompanha a inclinação; nos patamares, fica na horizontal.
    const trechos = [pontos.filter((q) => q.x < -1e-6), pontos.filter((q) => q.x >= -1e-6 && q.x <= l.L + 1e-6), pontos.filter((q) => q.x > l.L + 1e-6)];
    // Posição cotada num trecho só: a chamada traz o total dela no lance, mesmo que o plano não cruze todas.
    const unico = trechos.filter((t) => t.length > 1).length === 1;
    const total = todas.filter(({ b }) => b.lanceIndice === l.indice && chavePosicaoBarra(b) === chave && `${chave}|${b.negativaApoio ?? ''}` === grupo).length;
    trechos.forEach((t, i) => {
      if (t.length < 2) return;
      const [a, b] = [t[0]!, t[t.length - 1]!];
      // Fora do lance a cota é horizontal, na altura do ponto mais baixo (laje e viga juntas não a entortam).
      const naFace = (q: Vec2): Vec2 => ({ x: q.x, y: i === 1 ? Math.min(q.y, fundoDaLaje(l, q.x, z0)) : Math.min(a.y, b.y) });
      obstaculos = [...obstaculos, ...cotaDistribuicao(p, naFace(a), naFace(b), `${unico && total > 0 ? total : t.length} N${posicao.numero}${esp}`, negativa ? 12 : 0)];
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
