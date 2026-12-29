import { familiaDaBiblioteca, isComponent, PARAM_ORIENTACAO_CAIXA, tamanhoCaixaEmbutida, type Component, type Familia, type Id, type Project } from '@hestia/model';
import { valorDaFamilia } from './alturasPontos.ts';
import { faceDaParede, poseNaFace, type FaceDaParede } from './paredeEletrica.ts';

/*
 * Encaixe de caixa e peça elétrica de parede ao inserir pelo Componente (ficha elet-caixa-encaixe). Quando a peça
 * (tomada/interruptor com caixa embutida) ou a caixa avulsa é colocada perto de uma contraparte na mesma parede e face,
 * a peça nova copia centro, altura, orientação e pose da contraparte: mesmo centro em planta e em cota, sem atravessar a
 * parede. Puro e barato: lê só posições e valores já gravados, sem resolver famílias.
 */

export interface EncaixeComponenteEletrico {
  componente: Component;
  contraparte?: { id: Id; tipo: 'caixa' | 'peca' };
}

const RAIO_ENCAIXE_MM = 150;

function orientacaoEfetiva(p: Project, c: Component, f: Familia): 'em_pe' | 'deitada' {
  const alvoId = c.caixaId ?? (c.hospedeiro?.tipo === 'componente' ? c.hospedeiro.id : undefined);
  if (alvoId !== undefined) {
    const alvo = p.elements[alvoId];
    if (isComponent(alvo)) {
      const fa = p.componentFamilies?.[alvo.familyId] ?? familiaDaBiblioteca(alvo.familyId);
      if (fa?.parametros.some((q) => q.id === PARAM_ORIENTACAO_CAIXA)) {
        const tipoA = fa.tipos.find((t) => t.id === (alvo.typeId ?? fa.tipoPadrao));
        const v = alvo.values?.[PARAM_ORIENTACAO_CAIXA] ?? tipoA?.valores[PARAM_ORIENTACAO_CAIXA] ?? fa.parametros.find((q) => q.id === PARAM_ORIENTACAO_CAIXA)?.padrao;
        if (v === 'deitada' || v === 'em_pe') return v;
      }
    }
  }
  const tipo = f.tipos.find((t) => t.id === (c.typeId ?? f.tipoPadrao));
  const v = c.values?.[PARAM_ORIENTACAO_CAIXA] ?? tipo?.valores[PARAM_ORIENTACAO_CAIXA] ?? f.parametros.find((q) => q.id === PARAM_ORIENTACAO_CAIXA)?.padrao;
  return v === 'deitada' ? 'deitada' : 'em_pe';
}

function alvoDoFamilia(f: Familia, typeId?: string | null): { tipo: 'caixa' | 'peca'; tamanho: '4x2' | '4x4' } | null {
  if (f.id === 'fam_caixa_4x2') return { tipo: 'caixa', tamanho: '4x2' };
  if (f.id === 'fam_caixa_4x4') return { tipo: 'caixa', tamanho: '4x4' };
  if (f.caixaEmbutida === undefined) return null;
  const L = valorDaFamilia(f, typeId ?? null, 'L', 80);
  const tamanho = tamanhoCaixaEmbutida(f, L);
  return tamanho === null ? null : { tipo: 'peca', tamanho };
}

/**
 * Ajusta o rascunho elétrico ao encaixe com a contraparte mais próxima (caixa avulsa ou peça com caixa embutida) na
 * mesma parede/face. Sem contraparte perto, devolve o próprio componente.
 */
export function encaixarComponenteEletrico(p: Project, c: Component, familia: Familia): EncaixeComponenteEletrico {
  const alvo = alvoDoFamilia(familia, c.typeId);
  if (!alvo) return { componente: c };
  if (c.hospedeiro?.tipo !== 'parede') return { componente: c };
  const rf = faceDaParede(p, c.hospedeiro.id, c.levelId, c.hospedeiro.lado);
  if (!rf.ok) return { componente: c };
  const face: FaceDaParede = rf.face;
  const Ld = valorDaFamilia(familia, c.typeId, 'L', 80);
  const Ad = valorDaFamilia(familia, c.typeId, 'A', 80);
  const centroD = (c.values?.hInst as number | undefined ?? valorDaFamilia(familia, c.typeId, 'hInst', 300)) + Ad / 2;
  const alvoAlong = c.hospedeiro.aoLongo;
  let melhor: { cand: Component; f: Familia; along: number; centro: number; orientacao: 'em_pe' | 'deitada'; custo: number } | null = null;
  for (const cand of Object.values(p.elements)) {
    if (!isComponent(cand) || cand.id === c.id || cand.levelId !== c.levelId) continue;
    const f = p.componentFamilies?.[cand.familyId] ?? familiaDaBiblioteca(cand.familyId);
    if (!f) continue;
    const alvoCand = alvoDoFamilia(f, cand.typeId);
    if (!alvoCand || alvoCand.tipo === alvo.tipo) continue;
    const Lc = valorDaFamilia(f, cand.typeId, 'L', 80);
    const Ac = valorDaFamilia(f, cand.typeId, 'A', 80);
    const s = aoLongoNaFace(face, cand, Lc);
    if (s === null) continue;
    const hC = typeof cand.values?.hInst === 'number' ? cand.values.hInst : valorDaFamilia(f, cand.typeId, 'hInst', 300);
    const centroC = cand.z * 1000 + hC + Ac / 2;
    const dAlong = Math.abs(s - alvoAlong) * 1000;
    const dAlt = Math.abs(centroC - centroD);
    if (dAlong > RAIO_ENCAIXE_MM || dAlt > RAIO_ENCAIXE_MM) continue;
    const custo = Math.hypot(dAlong, dAlt) + (alvoCand.tamanho === alvo.tamanho ? 0 : 25);
    if (!melhor || custo < melhor.custo) melhor = { cand, f, along: s, centro: centroC, orientacao: orientacaoEfetiva(p, cand, f), custo };
  }
  if (!melhor) return { componente: c };
  const orient = melhor.orientacao;
  const pose = poseNaFace(face, melhor.along, Ld);
  const valores: Record<string, number | string | boolean> = { ...(c.values ?? {}), hInst: Math.max(0, melhor.centro - Ad / 2) };
  if (orient === 'deitada') valores[PARAM_ORIENTACAO_CAIXA] = 'deitada';
  else delete valores[PARAM_ORIENTACAO_CAIXA];
  const componente: Component = {
    ...c,
    ...pose,
    values: valores,
    hospedeiro: { tipo: 'parede', id: c.hospedeiro.id, lado: c.hospedeiro.lado, aoLongo: melhor.along, profundidadeMm: 0 },
  };
  return { componente, contraparte: { id: melhor.cand.id, tipo: alvoDoFamilia(melhor.f, melhor.cand.typeId)!.tipo } };
}

/** Inverso local do `aoLongoDaPeca` para uma face já resolvida; `null` quando rotação/afastamento não batem. */
function aoLongoNaFace(face: FaceDaParede, peca: { x: number; y: number; rotation: number }, larguraMm: number): number | null {
  const rot = Math.atan2(-face.df.y, -face.df.x);
  const dif = Math.abs(Math.atan2(Math.sin(peca.rotation - rot), Math.cos(peca.rotation - rot)));
  if (dif > 1e-3) return null;
  const meia = larguraMm / 2000;
  const cx = peca.x - face.df.x * meia;
  const cy = peca.y - face.df.y * meia;
  const rx = cx - face.parede.a.x;
  const ry = cy - face.parede.a.y;
  const normal = rx * face.nf.x + ry * face.nf.y;
  if (Math.abs(normal - face.meia) > 0.03) return null;
  const s = rx * face.d.x + ry * face.d.y;
  if (s < -0.05 || s > face.comprimento + 0.05) return null;
  return s;
}
