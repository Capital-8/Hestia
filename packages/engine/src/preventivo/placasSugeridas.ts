import type { Vec2 } from '@hestia/geom';
import { familiaDaBiblioteca, modoPadraoDaPlaca, type Component, type ConteudoPlaca, type Familia, type HospedeiroDePeca, type Id, type ModoFace, type MontagemPlaca, type Project } from '@hestia/model';
import {
  alturaBasePlacaMm,
  conteudoSetaParaDirecao,
  planejarPlacaNaParede,
  planejarPlacaSobrePorta,
  type PlacaPosicionada,
} from '../componentes/placaPosicionamento.ts';
import { notaPreventivo } from './notas.ts';
import { portasDoNivel } from './portas.ts';
import { comprimentoDaPolilinhaMm, pontosDaRotaEmMetros } from './rotaFuga.ts';

/*
 * PLACAS SUGERIDAS (ficha M98 + posicionamento): a ÚNICA sugestão automática do preventivo, porque placa de sinalização não é
 * ponto elétrico. Uma placa de saída acima da porta de saída, no vão (montagem 'sobre_porta') e setas a cada
 * `incendio.fuga.distanciaMax / 2` ao longo da rota e em cada mudança de direção, na parede mais próxima (montagem 'parede').
 * O tamanho sai da distância de visualização (comprimento percorrido desde o início da rota, pior caso na saída) e a seta aponta
 * no sentido da rota. Só DEVOLVE a sugestão (nunca grava); aplicar é outra ação. Nunca devolve luminária, tomada nem bloco de emergência.
 */

export const FAMILIA_SUGERIDA_SAIDA = 'fam_inc_placa_saida';
export const FAMILIA_SUGERIDA_SETA = 'fam_inc_placa_seta';
/** Mudança de direção (graus) a partir da qual o vértice ganha uma seta. */
const ANGULO_CURVA_GRAUS = 20;
/** Distância máxima (m) do ponto da rota até a parede que recebe a seta. */
const ALCANCE_PAREDE = 3;
/** Duas sugestões mais próximas que isto (m) viram uma só. */
const DISTANCIA_MINIMA = 1;

/** Tamanhos de placa e a distância máxima de visualização correspondente (m): valor típico de mercado (conferir). */
export const TAMANHOS_VISUALIZACAO_PLACA = [
  { largura: 200, altura: 100, distanciaM: 6.3 },
  { largura: 240, altura: 120, distanciaM: 7.6 },
  { largura: 300, altura: 150, distanciaM: 9.5 },
  { largura: 400, altura: 200, distanciaM: 12.6 },
  { largura: 600, altura: 300, distanciaM: 19 },
  { largura: 700, altura: 350, distanciaM: 22.1 },
  { largura: 1000, altura: 500, distanciaM: 31.6 },
] as const;

/** Menor tamanho padrão que atende à distância de visualização (m); acima do maior, usa o maior. */
export function tamanhoPlacaParaDistancia(distanciaM: number): { largura: number; altura: number } {
  for (const t of TAMANHOS_VISUALIZACAO_PLACA) {
    if (distanciaM <= t.distanciaM + 1e-9) return { largura: t.largura, altura: t.altura };
  }
  const ultimo = TAMANHOS_VISUALIZACAO_PLACA[TAMANHOS_VISUALIZACAO_PLACA.length - 1]!;
  return { largura: ultimo.largura, altura: ultimo.altura };
}

export interface PlacaSugerida {
  familiaId: string;
  /** Posição (m) da origem da instância, já na face da parede. */
  posicao: Vec2;
  /** Rotação (rad) da instância: a frente da placa olha para o lado livre. */
  rotation: number;
  /** Parede que recebe a placa. */
  parede: Id;
  /** Altura de instalação (mm) da base da placa. */
  hInstMm: number;
  montagem: MontagemPlaca;
  L: number;
  A: number;
  conteudo: ConteudoPlaca;
  /** Modo da face que a placa nova grava (padrão da família: placa de saída e seta nascem com a palavra). */
  modo: ModoFace;
  hospedeiro?: HospedeiroDePeca;
  portaId?: Id;
  naFolha?: boolean;
}

function rascunhoDe(familia: Familia, valores: Component['values']): Component {
  return {
    id: 'sugestao',
    kind: 'component',
    familyId: familia.id,
    typeId: null,
    levelId: 'lv_0',
    order: 0,
    x: 0,
    y: 0,
    z: 0,
    rotation: 0,
    mirrored: false,
    mark: '',
    ...(valores ? { values: valores } : {}),
  };
}

function familiaPlaca(familiaId: string): Familia | null {
  return familiaDaBiblioteca(familiaId) ?? null;
}

function sugeridaDe(
  familiaId: string,
  p: PlacaPosicionada,
  paredeFallback: Id,
): PlacaSugerida | null {
  if (p.x === undefined || p.y === undefined) return null;
  return {
    familiaId,
    posicao: { x: p.x, y: p.y },
    rotation: p.rotation,
    parede: p.paredeId ?? paredeFallback,
    hInstMm: p.hInstMm,
    montagem: p.montagem,
    L: p.L,
    A: p.A,
    conteudo: p.conteudo,
    modo: modoPadraoDaPlaca(familiaPlaca(familiaId) ?? undefined),
    ...(p.hospedeiro ? { hospedeiro: p.hospedeiro } : {}),
    ...(p.portaId ? { portaId: p.portaId } : {}),
    ...(p.naFolha ? { naFolha: true } : {}),
  };
}

function direcaoEntre(a: Vec2, b: Vec2): Vec2 | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const c = Math.hypot(dx, dy);
  return c > 1e-9 ? { x: dx / c, y: dy / c } : null;
}

/** Sugere as placas de uma rota de fuga. Rota inexistente, sem saída ou sem parede por perto devolve só o que couber. Não lança. */
export function sugerirPlacas(p: Project, rotaId: Id): PlacaSugerida[] {
  const out: PlacaSugerida[] = [];
  try {
    const r = p.rotasFuga?.[rotaId];
    if (!r) return out;
    const pts = pontosDaRotaEmMetros(r);
    if (pts.length === 0) return out;
    const totalMm = comprimentoDaPolilinhaMm(pts);
    const totalM = totalMm / 1000;
    const longe = (q: Vec2): boolean => out.every((s) => Math.hypot(s.posicao.x - q.x, s.posicao.y - q.y) >= DISTANCIA_MINIMA);
    const porta = r.saidaId !== undefined ? portasDoNivel(p, r.nivelId).find((x) => x.id === r.saidaId) : undefined;
    if (porta) {
      const fam = familiaPlaca(FAMILIA_SUGERIDA_SAIDA);
      if (fam) {
        const tamanho = tamanhoPlacaParaDistancia(totalM);
        const antes = pts.length >= 2 ? pts[pts.length - 2]! : null;
        const ref = antes ?? { x: porta.centro.x + porta.n.x, y: porta.centro.y + porta.n.y };
        const rasc = rascunhoDe(fam, { L: tamanho.largura, A: tamanho.altura, montagem: 'sobre_porta' });
        const pos = planejarPlacaSobrePorta(p, r.nivelId, fam, rasc, porta, ref, { montagem: 'sobre_porta' });
        if (pos) {
          const s = sugeridaDe(FAMILIA_SUGERIDA_SAIDA, pos, porta.hostId);
          if (s) out.push(s);
        }
      }
    }
    const alturaSeta = alturaBasePlacaMm(p);
    const famSeta = familiaPlaca(FAMILIA_SUGERIDA_SETA);
    const tentarSeta = (q: Vec2, direcao: Vec2, distanciaAcumuladaMm: number): void => {
      if (!famSeta) return;
      const tamanho = tamanhoPlacaParaDistancia(distanciaAcumuladaMm / 1000);
      const rasc = rascunhoDe(famSeta, { L: tamanho.largura, A: tamanho.altura, montagem: 'parede' });
      const pos = planejarPlacaNaParede(p, r.nivelId, famSeta, rasc, q, { montagem: 'parede', hInstMm: alturaSeta, alcanceM: ALCANCE_PAREDE });
      if (!pos) return;
      if (!longe({ x: pos.x, y: pos.y })) return;
      const conteudo = conteudoSetaParaDirecao(direcao, pos.rotation);
      const s = sugeridaDe(FAMILIA_SUGERIDA_SETA, { ...pos, conteudo }, pos.paredeId ?? '');
      if (s) out.push(s);
    };
    // Distância acumulada (mm) em cada vértice.
    const acumulados: number[] = [0];
    for (let i = 1; i < pts.length; i++) {
      acumulados.push(acumulados[i - 1]! + Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y) * 1000);
    }
    // Mudanças de direção nos vértices internos.
    for (let i = 1; i < pts.length - 1; i++) {
      const a = pts[i - 1]!; const b = pts[i]!; const c = pts[i + 1]!;
      const a1 = Math.atan2(b.y - a.y, b.x - a.x);
      const a2 = Math.atan2(c.y - b.y, c.x - b.x);
      let d = Math.abs(a2 - a1);
      if (d > Math.PI) d = 2 * Math.PI - d;
      const dir = direcaoEntre(b, c) ?? direcaoEntre(a, b) ?? { x: 1, y: 0 };
      if ((d * 180) / Math.PI >= ANGULO_CURVA_GRAUS) tentarSeta(b, dir, acumulados[i]!);
    }
    // A cada `passoMm` ao longo da rota.
    const passoMm = notaPreventivo(p, 'incendio.fuga.distanciaMax') / 2;
    for (let alvo = passoMm; passoMm > 0 && alvo < totalMm; alvo += passoMm) {
      let falta = alvo / 1000;
      for (let i = 1; i < pts.length; i++) {
        const c = Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y);
        if (falta <= c && c > 0) {
          const k = falta / c;
          const q = { x: pts[i - 1]!.x + (pts[i]!.x - pts[i - 1]!.x) * k, y: pts[i - 1]!.y + (pts[i]!.y - pts[i - 1]!.y) * k };
          const dir = direcaoEntre(pts[i - 1]!, pts[i]!) ?? { x: 1, y: 0 };
          tentarSeta(q, dir, alvo);
          break;
        }
        falta -= c;
      }
    }
  } catch {
    return out;
  }
  return out;
}

/** Quadrado orientado (anel em metros) para a prévia da placa sugerida: largura L ao longo da parede e 50 mm para dentro dela. */
export function anelDaPlaca(s: PlacaSugerida): Vec2[] {
  const c = Math.cos(s.rotation);
  const sn = Math.sin(s.rotation);
  const largura = (s.L ?? 300) / 1000;
  const pt = (lx: number, ly: number): Vec2 => ({ x: s.posicao.x + lx * c - ly * sn, y: s.posicao.y + lx * sn + ly * c });
  return [pt(0, 0), pt(largura, 0), pt(largura, 0.05), pt(0, 0.05)];
}
