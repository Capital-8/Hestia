// Grade de eixos verticais por face externa.
// Para cada face: (1) coleta os trechos de parede externa e os cômodos que encostam nela,
// (2) cria uma demanda de janela por cômodo (centro do trecho), (3) funde demandas de
// pavimentos diferentes cujos trechos se sobrepõem num único eixo (alinhamento vertical),
// (4) regulariza as posições numa grade de módulo, sem sair do trecho viável de cada cômodo.
import {
  FACES, GEOM_EPS, TIPOS_SEM_JANELA, TIPOS_JANELA_SEMPRE, ID_MODULO, PADRAO_MODULO,
  ID_JANELA_MEIA_LARGURA, PADRAO_JANELA_MEIA_LARGURA, valorOu, arredonda,
} from './constantes.js';

const ehNum = (v) => typeof v === 'number' && Number.isFinite(v);

export function validarLayout(layout) {
  if (!layout || typeof layout !== 'object') throw new Error('layout inválido: objeto esperado');
  for (const campo of ['pavimentos', 'comodos', 'paredes']) {
    if (!Array.isArray(layout[campo])) throw new Error(`layout inválido: "${campo}" deve ser uma lista`);
  }
  for (const c of layout.comodos) {
    if (!c || ![c.x, c.y, c.largura, c.profundidade].every(ehNum) || !Number.isInteger(c.pavimento)) {
      throw new Error(`layout inválido: cômodo ${c?.id ?? '?'} com geometria incompleta`);
    }
  }
}

/** Paredes externas normalizadas: { id, pav, face, dir:'x'|'y', c, lo, hi, esp }. */
export function paredesExternas(layout) {
  const saida = [];
  for (const p of layout.paredes) {
    if (p.papel !== 'externa') continue;
    if (!FACES.includes(p.orientacao)) throw new Error(`layout inválido: parede externa ${p.id} sem orientação N/S/L/O`);
    const ok = Array.isArray(p.a) && Array.isArray(p.b) && [...p.a, ...p.b].every(ehNum) && p.a.length === 2 && p.b.length === 2;
    if (!ok) throw new Error(`layout inválido: parede ${p.id} com pontos inválidos`);
    const [ax, ay] = p.a; const [bx, by] = p.b;
    let dir;
    if (Math.abs(ay - by) < GEOM_EPS) dir = 'x';
    else if (Math.abs(ax - bx) < GEOM_EPS) dir = 'y';
    else throw new Error(`layout fora da v1: parede ${p.id} não é ortogonal`);
    const c = dir === 'x' ? ay : ax;
    const [u, v] = dir === 'x' ? [ax, bx] : [ay, by];
    saida.push({ id: p.id, pav: p.pavimento, face: p.orientacao, dir, c, lo: Math.min(u, v), hi: Math.max(u, v), esp: ehNum(p.espessura) ? p.espessura : 0 });
  }
  return saida;
}

/** Cômodos que encostam na parede: [{ comodo, ini, fim }] (trecho ao longo da face). */
export function comodosNaParede(layout, parede, tol) {
  const achados = [];
  for (const c of layout.comodos) {
    if (c.pavimento !== parede.pav) continue;
    const [perp0, perp1, r0, r1] = parede.dir === 'x'
      ? [c.y, c.y + c.profundidade, c.x, c.x + c.largura]
      : [c.x, c.x + c.largura, c.y, c.y + c.profundidade];
    const limite = parede.esp / 2 + tol;
    if (Math.abs(perp0 - parede.c) > limite && Math.abs(perp1 - parede.c) > limite) continue;
    const ini = Math.max(parede.lo, r0);
    const fim = Math.min(parede.hi, r1);
    if (fim - ini <= GEOM_EPS) continue;
    achados.push({ comodo: c, ini, fim, parede });
  }
  return achados;
}

function exigeJanela(tipo, janelaExigida) {
  if (TIPOS_SEM_JANELA.includes(tipo)) return false;
  return janelaExigida ? true : TIPOS_JANELA_SEMPRE.includes(tipo);
}

/**
 * Calcula a grade. Devolve { eixos, porFace } onde porFace[face] =
 * { ini, fim, trechos:[{comodo, ini, fim, pav}], eixos:[{id,face,posicao}] }.
 */
export function calcularEixos(layout, regras) {
  validarLayout(layout);
  const tol = regras.valor('fachada.janela_alinhamento_tol');
  const janelaExigida = regras.valor('comodo.janela_exigida') === true;
  const folga = regras.valor('porta.folga_canto');
  const margem = valorOu(regras, ID_JANELA_MEIA_LARGURA, PADRAO_JANELA_MEIA_LARGURA) + folga;
  const modulo = valorOu(regras, ID_MODULO, PADRAO_MODULO);

  const paredes = paredesExternas(layout);
  const porFace = {};
  const eixos = [];

  for (const face of FACES) {
    const doFace = paredes.filter((p) => p.face === face);
    if (!doFace.length) continue;
    if (new Set(doFace.map((p) => p.dir)).size > 1) {
      throw new Error(`layout inválido: face ${face} mistura paredes horizontais e verticais`);
    }
    const ini = Math.min(...doFace.map((p) => p.lo));
    const fim = Math.max(...doFace.map((p) => p.hi));

    const trechos = [];
    for (const p of doFace) {
      for (const t of comodosNaParede(layout, p, tol)) trechos.push({ ...t, pav: p.pav });
    }
    trechos.sort((a, b) => a.pav - b.pav || a.ini - b.ini || a.comodo.id.localeCompare(b.comodo.id));

    // Demandas: um trecho viável por cômodo que exige janela.
    const demandas = trechos.filter((t) => exigeJanela(t.comodo.tipo, janelaExigida)).map((t) => {
      const centro = (t.ini + t.fim) / 2;
      const folgado = t.fim - t.ini > 2 * margem;
      return { pav: t.pav, centro, a: folgado ? t.ini + margem : centro, b: folgado ? t.fim - margem : centro };
    });

    // Fusão entre pavimentos: eixo guarda o intervalo viável comum de todas as demandas.
    const grupos = [];
    for (const d of demandas) {
      let melhor = null;
      for (const g of grupos) {
        if (g.pavs.has(d.pav)) continue; // duas janelas do mesmo pavimento não dividem eixo
        const lo = Math.max(g.lo, d.a); const hi = Math.min(g.hi, d.b);
        if (lo > hi + GEOM_EPS) continue;
        const pos = Math.min(Math.max(g.pos, lo), hi);
        const custo = Math.abs(pos - d.centro);
        if (!melhor || custo < melhor.custo - GEOM_EPS) melhor = { g, lo, hi, pos, custo };
      }
      if (melhor) {
        Object.assign(melhor.g, { lo: melhor.lo, hi: melhor.hi, pos: melhor.pos });
        melhor.g.pavs.add(d.pav);
      } else {
        grupos.push({ lo: d.a, hi: d.b, pos: d.centro, pavs: new Set([d.pav]) });
      }
    }
    grupos.sort((x, y) => x.pos - y.pos);

    // Regularização: encaixa na grade de módulo (ancorada no início da face) se couber no viável.
    let anterior = -Infinity;
    for (const g of grupos) {
      const k = Math.round((g.pos - ini) / modulo);
      let alvo = null;
      for (const kk of [k, k - 1, k + 1]) {
        const cand = ini + kk * modulo;
        if (cand < g.lo - GEOM_EPS || cand > g.hi + GEOM_EPS) continue;
        if (alvo === null || Math.abs(cand - g.pos) < Math.abs(alvo - g.pos) - GEOM_EPS) alvo = cand;
      }
      if (alvo !== null && alvo - anterior >= tol) g.pos = alvo;
      anterior = g.pos;
    }

    const lista = grupos.map((g, i) => ({ id: `${face}${i + 1}`, face, posicao: arredonda(Math.min(Math.max(g.pos, ini), fim)) }));
    eixos.push(...lista);
    porFace[face] = { ini, fim, trechos, eixos: lista };
  }
  return { eixos, porFace, margem, tol };
}
