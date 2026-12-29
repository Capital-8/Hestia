/**
 * Forma das barras longitudinais da escada em cada ponta do lance. Coordenadas do encontro: `u` é a distância para fora a
 * partir da ponta e `z` a cota. No canto saliente a barra faz uma dobra só; no canto reentrante (decidido pela geometria e
 * pela face) são duas barras que se cruzam e seguem retas até a face oposta. Sem cálculo nem verificação.
 */
import { vigaNoCanto, type Encontro, type NaLinha, type VigaNaLinha } from './escadaEncontros.ts';
import { linhaDosDegraus, type LanceEscada } from './escadaGeometria.ts';

export interface PontoUZ {
  u: number;
  z: number;
}

export interface DadosBarra {
  face: 'inferior' | 'superior';
  /** Cobrimento até o eixo da barra. */
  cov: number;
  /** Comprimento de ancoragem e do gancho (m). */
  ancoragem: number;
  gancho: number;
}

export interface Ponta {
  /** Continuação da barra do lance, do canto para fora (o primeiro ponto está sobre a linha do lance). */
  cauda: PontoUZ[];
  /** Segunda barra do canto reentrante: a da laje/patamar, que entra no lance. */
  extra: PontoUZ[] | null;
}

/** Recuo (m) entre os ganchos de duas barras no mesmo apoio. */
const FOLGA_M = 0.03;

/** Linhas do lance junto de uma ponta, na face pedida e na oposta. */
export function linhasDaPonta(l: LanceEscada, e: Encontro, d: DadosBarra) {
  const m = e.lado === 'ini' ? -l.tan : l.tan;
  const z0 = linhaDosDegraus(l, e.lado === 'ini' ? 0 : l.L);
  const inf = d.face === 'inferior';
  const vert = d.cov / l.cos;
  const baixo = z0 - l.tv + vert;
  const cima = z0 - vert;
  return {
    m,
    propria: (u: number): number => (inf ? baixo : cima) + m * u,
    oposta: (u: number): number => (inf ? cima : baixo) + m * u,
    uPropria: (z: number): number => (z - (inf ? baixo : cima)) / m,
    uOposta: (z: number): number => (z - (inf ? cima : baixo)) / m,
    zPropria: inf ? e.zFundo + d.cov : e.zTopo - d.cov,
    zOposta: inf ? e.zTopo - d.cov : e.zFundo + d.cov,
    /** Sentido vertical que aponta da face da barra para dentro do concreto. */
    dentro: inf ? 1 : -1,
    reentrante: inf ? m > 0 : m < 0,
  };
}

/** Acrescenta o gancho vertical ao último ponto, limitado ao concreto disponível naquele sentido. */
function comGancho(pts: PontoUZ[], sentido: number, comp: number, e: Encontro, v: VigaNaLinha | null, cov: number): PontoUZ[] {
  const fim = pts[pts.length - 1]!;
  const naViga = !!v && fim.u >= v.u0 && fim.u <= v.u1;
  const limite = sentido > 0 ? e.zTopo - cov : (naViga ? Math.min(v.z0, e.zFundo) : e.zFundo) + cov;
  const livre = Math.min(comp, sentido * (limite - fim.z));
  return livre > 0.015 ? [...pts, { u: fim.u, z: fim.z + sentido * livre }] : pts;
}

/** Ponta horizontal da laje/patamar: onde a barra acaba, partindo do canto em `u`. */
function fimNaPlaca(e: Encontro, n: NaLinha, u: number, d: DadosBarra): { u: number; viga: VigaNaLinha | null } {
  if (e.tipo === 'patamar') return { u: Math.max(n.alcance, n.longe?.u1 ?? 0) - d.cov, viga: n.longe };
  if (e.tipo === 'viga') return { u: n.longe!.u1 - d.cov, viga: n.longe };
  const viga = n.perto && n.perto.u0 <= u + d.ancoragem ? n.perto : null;
  if (viga) return { u: viga.u1 - d.cov, viga };
  return { u: Math.min(u + d.ancoragem, n.alcance - d.cov), viga: null };
}

/** Na saída a dobra que desce na viga volta um pouco para dentro da escada. */
function comVolta(pts: PontoUZ[], e: Encontro, v: VigaNaLinha | null, d: DadosBarra): PontoUZ[] {
  const fim = pts[pts.length - 1]!;
  const ant = pts[pts.length - 2];
  if (e.lado !== 'ini' || !v || !ant || Math.abs(fim.u - ant.u) > 1e-9 || fim.z > ant.z) return pts;
  const volta = Math.min(d.gancho, fim.u - v.u0 - d.cov);
  return volta > 0.015 ? [...pts, { u: fim.u - volta, z: fim.z }] : pts;
}

/**
 * Viga que começa na ponta do lance e passa acima do fundo dele: a barra de baixo sobe ainda no lance, cruza a face já
 * dentro da viga. Devolve o começo e o fim dessa subida, ou null quando não precisa.
 */
export function subidaNaViga(l: LanceEscada, e: Encontro, n: NaLinha, cov: number): [PontoUZ, PontoUZ] | null {
  const v = n.perto;
  if (e.tipo !== 'viga' || e.lado !== 'fim' || !v || v.u0 <= -cov) return null;
  const lin = linhasDaPonta(l, e, { face: 'inferior', cov, ancoragem: 0, gancho: 0 });
  const z = v.z0 + cov;
  if (!(lin.propria(0) < z - 1e-6)) return null;
  const volta = Math.max(0.1, 3 * (z - lin.propria(0)));
  return [{ u: -cov - volta, z: lin.propria(-cov - volta) }, { u: -cov, z }];
}

export function pontaDaBarra(l: LanceEscada, e: Encontro, n: NaLinha, d: DadosBarra): Ponta {
  const lin = linhasDaPonta(l, e, d);
  if (e.tipo === 'nada') {
    const base = e.lado === 'ini' && Number.isFinite(e.zFundo);
    const uFundo = base ? lin.uPropria(e.zFundo + d.cov) : Infinity;
    // Só a barra de baixo ganha o trecho no piso: a de cima termina onde chega ao fundo.
    if (d.face === 'inferior' && !l.liso && uFundo < -d.cov - 0.015) {
      // A barra chega ao fundo dentro do primeiro degrau: segue deitada até a face e sobe com a dobra.
      const z = e.zFundo + d.cov;
      const gancho = Math.min(d.gancho, l.za + l.espelho - d.cov - z);
      return { cauda: [{ u: uFundo, z }, { u: -d.cov, z }, ...(gancho > 0.015 ? [{ u: -d.cov, z: z + gancho }] : [])], extra: null };
    }
    const u = Math.min(-d.cov, uFundo);
    return { cauda: [{ u, z: lin.propria(u) }], extra: null };
  }
  if (!lin.reentrante) {
    const u = lin.uPropria(lin.zPropria);
    const cont = e.continuo;
    if (cont) return { cauda: caudaContinua(e, d, u), extra: null };
    const fim = fimNaPlaca(e, n, Math.max(0, u), d);
    const vf = fim.viga;
    // Viga logo no canto do piso/laje: a barra segue inclinada para dentro dela e desce, sem um trecho curto deitado.
    const naSaida = e.lado === 'ini' && d.face === 'inferior' && vf === vigaNoCanto(n);
    if (vf && e.tipo === 'laje' && (naSaida || (fim.u - u < 0.15 && u >= vf.u0)) && lin.propria(fim.u) > Math.min(vf.z0, e.zFundo) + d.cov + 0.015) {
      const pts = [{ u: fim.u, z: lin.propria(fim.u) }];
      return { cauda: comVolta(comGancho(pts, -lin.dentro, Math.max(d.gancho, d.ancoragem), e, vf, d.cov), e, vf, d), extra: null };
    }
    if (u < fim.u - 1e-6) {
      const pts = [{ u, z: lin.zPropria }, { u: fim.u, z: lin.zPropria }];
      return { cauda: comGancho(pts, lin.dentro, d.gancho, e, fim.viga, d.cov), extra: null };
    }
    // O concreto acaba antes da dobra: a barra termina inclinada, com o gancho no apoio.
    const uF = fim.u;
    const pts = [{ u: uF, z: lin.propria(uF) }];
    return { cauda: comVolta(comGancho(pts, -lin.dentro, d.gancho, e, fim.viga, d.cov), e, fim.viga, d), extra: null };
  }
  // Canto reentrante. Barra do lance: segue reta até a face oposta da laje/patamar e ancora.
  const apoioA = n.perto;
  const longeA = e.tipo === 'viga' ? apoioA!.u1 : Math.max(n.alcance, n.longe?.u1 ?? 0);
  const uB = lin.uPropria(lin.zOposta);
  const limiteA = apoioA && apoioA.u1 - d.cov < uB ? apoioA.u1 - d.cov : longeA - d.cov;
  let cauda: PontoUZ[];
  if (uB < limiteA - 1e-6) {
    const pts = [{ u: uB, z: lin.zOposta }, { u: Math.min(limiteA, uB + d.ancoragem), z: lin.zOposta }];
    cauda = comGancho(pts, -lin.dentro, d.gancho, e, n.longe, d.cov);
  } else {
    // Só a viga além da ponta (sem laje) e acima do fundo do lance: a barra sobe antes de sair do concreto.
    const porBaixo = e.tipo === 'viga' && !!apoioA && lin.dentro > 0 && lin.propria(0) < apoioA.z0 + d.cov - 1e-6;
    const subida = subidaNaViga(l, e, n, d.cov);
    if (subida) {
      const pts = [...subida, { u: limiteA, z: subida[1]!.z }];
      cauda = comGancho(pts, lin.dentro, Math.max(d.gancho, d.ancoragem), e, apoioA, d.cov);
    } else {
      const uA = porBaixo ? -d.cov : limiteA;
      cauda = comGancho([{ u: uA, z: lin.propria(uA) }], lin.dentro, Math.max(d.gancho, d.ancoragem), e, apoioA, d.cov);
    }
  }
  // Escada reta com patamar: a barra da laje do patamar é a própria barra do lance do outro lado.
  // Com viga na ponta o lance morre nela: a armadura da laje de cima é da laje, não sai uma barra dela para o lance.
  if (e.tipo === 'viga' || e.continuo || (e.tipo === 'laje' && vigaNoCanto(n))) return { cauda, extra: null };
  const uC = lin.uOposta(lin.zPropria);
  const fim = fimNaPlaca(e, n, Math.max(0, uC), d);
  const uQuina = Math.min(uC, fim.u);
  const uDentro = uQuina - d.ancoragem * l.cos;
  const reta = [{ u: fim.u, z: lin.zPropria }, { u: uQuina, z: lin.zPropria }];
  const desce = !!fim.viga && e.tipo === 'laje' && fim.u - uQuina < 0.15;
  const comFim = comGancho(reta.slice(0, 1), desce ? -lin.dentro : lin.dentro, d.gancho, e, fim.viga, d.cov).slice(1).reverse();
  const dentro = { u: uDentro, z: lin.oposta(uDentro) };
  // O apoio acaba antes de a barra chegar ao fundo da laje: ela entra inclinada na viga e termina com o gancho.
  if (uC > fim.u - FOLGA_M) {
    // Recuada do fundo do apoio, para não coincidir com o gancho da barra do lance.
    const u = fim.u - FOLGA_M;
    const entrada = [{ u, z: lin.oposta(u) }];
    const gancho = comGancho(entrada, -lin.dentro, d.gancho, e, fim.viga, d.cov).slice(1);
    return { cauda, extra: [...gancho, ...entrada, dentro] };
  }
  const extra = [...comFim, ...reta, dentro];
  return { cauda, extra };
}

/** Escada reta com patamar: a barra do canto saliente atravessa o patamar e entra no lance do outro lado. */
function caudaContinua(e: Encontro, d: DadosBarra, u: number): PontoUZ[] {
  const { lance, vao } = e.continuo!;
  const outro: Encontro = { ...e, lado: e.lado === 'ini' ? 'fim' : 'ini', continuo: null };
  const lin = linhasDaPonta(lance, outro, d);
  const uC = Math.min(lin.uOposta(lin.zPropria), vao - u);
  const uDentro = uC - d.ancoragem * lance.cos;
  return [
    { u, z: lin.zPropria },
    { u: vao - uC, z: lin.zPropria },
    { u: vao - uDentro, z: lin.oposta(uDentro) },
  ];
}
