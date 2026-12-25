import { isComponent, type CurvaDisjuntor, type Id, type ModuloQuadro, type TipoModuloQuadro } from '@hestia/model';
import type { Ctx } from './mapping.ts';
import { normalizarTexto } from './reconhecerEletricaRegrasTexto.ts';
import {
  ehPlaceholder,
  ehQuadroEletrico,
  minusculo,
  type EletricoReconhecido,
} from './reconhecerEletricaDados.ts';

/*
 * Quadros da importação elétrica (parte 2): disjuntores, DR e DPS listados nas propriedades viram módulos da instância
 * (`Component.modulos`) com polos, corrente e curva quando informados. Nunca cria módulo que não esteja listado nem corrente
 * que não esteja escrita nas propriedades. O módulo só recebe `circuitoId` quando a propriedade diz qual circuito é.
 */

interface EspecModulo {
  tipo: TipoModuloQuadro;
  polos: number;
  corrente: number;
  curva?: CurvaDisjuntor;
  circuitoRef?: string;
}

interface CampoExtra {
  polos?: number;
  corrente?: number;
  curva?: CurvaDisjuntor;
  circuito?: string;
}

function correnteDoTexto(texto: string): number | undefined {
  const t = minusculo(texto);
  const re = /(\d+(?:[.,]\d+)?)\s*(ma|ka|a)(?![a-z])/g;
  for (let m = re.exec(t); m; m = re.exec(t)) {
    if (m[2] !== 'a') continue;
    const n = Number(m[1]!.replace(',', '.'));
    if (Number.isFinite(n) && n > 0) return n;
  }
  return undefined;
}

function curvaDoTexto(texto: string): CurvaDisjuntor | undefined {
  const m = /\bcurva\s*([bcd])\b/.exec(minusculo(texto));
  const letra = m?.[1]?.toUpperCase();
  return letra === 'B' || letra === 'C' || letra === 'D' ? letra : undefined;
}

function polosDoTexto(texto: string): number | undefined {
  const t = minusculo(texto);
  if (/\bunipolar\b|\bmonopolar\b|\bsingle\s*pole\b|\b1\s*p\b|\b1\s*polo/.test(t)) return 1;
  if (/\bbipolar\b|\btwo\s*pole\b|\b2\s*p\b|\b2\s*polos?\b/.test(t)) return 2;
  if (/\btripolar\b|\bthree\s*pole\b|\b3\s*p\b|\b3\s*polos?\b/.test(t)) return 3;
  if (/\btetrapolar\b|\bfour\s*pole\b|\b4\s*p\b|\b4\s*polos?\b/.test(t)) return 4;
  const m = /\b(\d+)\s*p\b/.exec(t);
  if (m) {
    const n = Number(m[1]);
    if (n >= 1 && n <= 4) return n;
  }
  return undefined;
}

function circuitoDoTexto(texto: string): string | undefined {
  const t = minusculo(texto);
  const m = /\bcircuito\s*[:#-]?\s*([a-z0-9][^,;|()]*)/.exec(t);
  return m ? m[1]!.trim() : undefined;
}

function pareceModulo(texto: string): boolean {
  const t = minusculo(texto);
  return /\bdisjuntor\b|\bbreaker\b|\btermomagnetic|\bdr\b|\bdps\b|\bdiferencial\b|\bresidual\b|\brcd\b|\brcbo?\b|\bsurto\b|\bsurge\b|\bspd\b/.test(t);
}

function interpretarModulo(texto: string, extras: CampoExtra = {}): EspecModulo | null {
  if (!pareceModulo(texto)) return null;
  const t = minusculo(texto);
  const dps = /\bdps\b|contra surto|\bsurto\b|\bsurge\b|\bspd\b/.test(t);
  const dr = !dps && /\bdr\b|diferencial|residual|\brcd\b|\brcbo?\b|interruptor\s+(?:bipolar|tetrapolar|tripolar)/.test(t);
  const disj = !dps && !dr && /disjuntor|breaker|termomagnetic/.test(t);
  if (!disj && !dr && !dps) return null;

  const polos = extras.polos ?? polosDoTexto(t);
  const corrente = extras.corrente ?? correnteDoTexto(t);
  if (polos === undefined || corrente === undefined || !(corrente > 0)) return null;
  const curva = extras.curva ?? curvaDoTexto(t);
  const circuitoRef = extras.circuito ?? circuitoDoTexto(texto);
  const base = { corrente, ...(curva ? { curva } : {}), ...(circuitoRef ? { circuitoRef } : {}) };

  if (dps) {
    if (polos < 1 || polos > 4) return null;
    return { tipo: 'DPS', polos, ...base };
  }
  if (dr) {
    if (polos === 2) return { tipo: 'DR2P', polos, ...base };
    if (polos === 4) return { tipo: 'DR4P', polos, ...base };
    return null;
  }
  if (polos === 1) return { tipo: '1P', polos, ...base };
  if (polos === 2) return { tipo: '2P', polos, ...base };
  if (polos === 3) return { tipo: '3P', polos, ...base };
  return null;
}

const RE_IRMAO_POLOS = /^(?:polos?|poles?|numero de polos|number of poles)(?:\s*(\d+))?$/;
const RE_IRMAO_CORRENTE = /^(?:corrente|current|corriente|corrente nominal|nominal current)(?:\s*(\d+))?$/;
const RE_IRMAO_CURVA = /^(?:curva|curve)(?:\s*(\d+))?$/;
const RE_IRMAO_CIRCUITO = /^(?:circuito|circuit|circuito do disjuntor)(?:\s*(\d+))?$/;
const RE_DISPOSITIVO_SIMPLES = /^(?:disjuntor|breaker|dr|dps)(?:\s*(\d+))?$/;

function numeroDe(valor: unknown): number | undefined {
  if (typeof valor === 'number' && Number.isFinite(valor)) return valor;
  if (typeof valor === 'string') {
    const m = /-?\d+(?:[.,]\d+)?/.exec(valor);
    if (m) {
      const n = Number(m[0].replace(',', '.'));
      if (Number.isFinite(n)) return n;
    }
  }
  return undefined;
}

function textoDe(valor: unknown): string | undefined {
  if (typeof valor === 'string') return valor.trim() || undefined;
  if (typeof valor === 'number' || typeof valor === 'boolean') return String(valor);
  return undefined;
}

function indiceDoDispositivo(nomeNorm: string): number | null {
  const m = RE_DISPOSITIVO_SIMPLES.exec(nomeNorm);
  if (!m) return null;
  return m[1] !== undefined ? Number(m[1]) : 0;
}

function camposIrmaos(props: readonly { name: string; value: unknown }[]): {
  porIndice: Map<number, CampoExtra>;
  dpsPolos?: number;
} {
  const porIndice = new Map<number, CampoExtra>();
  const campo = (i: number): CampoExtra => {
    let c = porIndice.get(i);
    if (!c) { c = {}; porIndice.set(i, c); }
    return c;
  };
  let dpsPolos: number | undefined;
  for (const p of props) {
    const n = normalizarTexto(p.name).trim();
    if (n === 'dps quantidade' || n === 'dps quantity' || n === 'cantidad dps') {
      const v = numeroDe(p.value);
      if (v !== undefined && v >= 1 && v <= 4) dpsPolos = Math.round(v);
      continue;
    }
    const iPolos = (() => { const m = RE_IRMAO_POLOS.exec(n); return m ? (m[1] !== undefined ? Number(m[1]) : 0) : null; })();
    if (iPolos !== null) {
      const v = numeroDe(p.value);
      if (v !== undefined && v >= 1 && v <= 4) campo(iPolos).polos = Math.round(v);
      continue;
    }
    const iCor = (() => { const m = RE_IRMAO_CORRENTE.exec(n); return m ? (m[1] !== undefined ? Number(m[1]) : 0) : null; })();
    if (iCor !== null) {
      const valor = typeof p.value === 'string' ? correnteDoTexto(p.value) : numeroDe(p.value);
      if (valor !== undefined && valor > 0) campo(iCor).corrente = valor;
      continue;
    }
    const iCurva = (() => { const m = RE_IRMAO_CURVA.exec(n); return m ? (m[1] !== undefined ? Number(m[1]) : 0) : null; })();
    if (iCurva !== null) {
      const texto = textoDe(p.value);
      const c = texto ? curvaDoTexto(texto) : undefined;
      if (c) campo(iCurva).curva = c;
      continue;
    }
    const iCirc = (() => { const m = RE_IRMAO_CIRCUITO.exec(n); return m ? (m[1] !== undefined ? Number(m[1]) : 0) : null; })();
    if (iCirc !== null) {
      const texto = textoDe(p.value);
      if (texto && !ehPlaceholder(texto)) campo(iCirc).circuito = texto;
    }
  }
  return { porIndice, ...(dpsPolos !== undefined ? { dpsPolos } : {}) };
}

function extrasDoIndice(porIndice: ReadonlyMap<number, CampoExtra>, indice: number): CampoExtra {
  const proprio = porIndice.get(indice);
  const geral = porIndice.get(0);
  return { ...(geral ?? {}), ...(proprio ?? {}) };
}

function resolverCircuitoDoQuadro(ctx: Ctx, boardId: Id, ref: string | undefined): Id | undefined {
  if (!ref || ehPlaceholder(ref)) return undefined;
  const todos = Object.values(ctx.p.circuitosEletricos ?? {});
  const doQuadro = todos.filter((c) => c.quadroId === boardId);
  const base = doQuadro.length > 0 ? doQuadro : todos;
  const alvo = minusculo(ref).replace(/^circuito\s*[:#-]?\s*/, '').trim();
  if (!alvo) return undefined;
  const exato = base.find((c) => minusculo(c.nome) === alvo);
  if (exato) return exato.id;
  const numRef = /^(\d+)/.exec(alvo)?.[1];
  if (!numRef) return undefined;
  const porNumero = base.find((c) => new RegExp(`^(?:circuito\\s*)?${numRef}(?:\\D|$)`).test(minusculo(c.nome)));
  return porNumero?.id;
}

interface ColetaModulos {
  espec: EspecModulo;
  quantidade: number;
}

function coletarModulos(info: EletricoReconhecido): ColetaModulos[] {
  const props = info.props;
  const { porIndice, dpsPolos } = camposIrmaos(props);
  const out: ColetaModulos[] = [];
  for (const p of props) {
    const nomeNorm = normalizarTexto(p.name).trim();
    const indice = indiceDoDispositivo(nomeNorm);
    const valor = p.value;
    if (typeof valor === 'number') {
      if (!(Number.isFinite(valor) && valor > 0) || !pareceModulo(nomeNorm)) continue;
      const quantidade = Math.max(1, Math.round(valor));
      const extras = indice !== null ? extrasDoIndice(porIndice, indice) : {};
      const usaDpsPolos = especSemPolos(nomeNorm) && dpsPolos !== undefined && /\bdps\b|surto|surge/.test(minusculo(nomeNorm));
      const espec = interpretarModulo(nomeNorm, { ...extras, ...(usaDpsPolos ? { polos: dpsPolos! } : {}) });
      if (espec) out.push({ espec, quantidade: usaDpsPolos && quantidade <= 4 ? 1 : quantidade });
      continue;
    }
    if (typeof valor !== 'string') continue;
    const texto = `${p.name} ${valor}`;
    if (!pareceModulo(texto)) continue;
    const extras: CampoExtra = indice !== null ? extrasDoIndice(porIndice, indice) : {};
    const usaDpsPolos = especSemPolos(texto) && dpsPolos !== undefined && /\bdps\b|surto|surge/.test(minusculo(texto));
    const espec = interpretarModulo(texto, { ...extras, ...(usaDpsPolos ? { polos: dpsPolos! } : {}) });
    if (espec) out.push({ espec, quantidade: 1 });
  }
  return out;
}

function especSemPolos(texto: string): boolean {
  const t = minusculo(texto);
  return !/unipolar|bipolar|tripolar|tetrapolar|monopolar|single\s*pole|two\s*pole|three\s*pole|four\s*pole|\b\d+\s*p\b|\b\d+\s*polos?\b/.test(t);
}

/** Cria os módulos (disjuntores, DR e DPS) listados nas propriedades dos quadros reconhecidos. */
export function criarModulosDosQuadros(ctx: Ctx, reconhecidos: readonly EletricoReconhecido[]): { modulosCriados: number } {
  let criados = 0;
  for (const info of reconhecidos) {
    const comp = ctx.p.elements[info.componenteId];
    if (!isComponent(comp) || !ehQuadroEletrico(comp)) continue;
    const coletados = coletarModulos(info);
    if (coletados.length === 0) continue;
    const modulos: ModuloQuadro[] = [...(comp.modulos ?? [])];
    let n = modulos.length;
    for (const { espec, quantidade } of coletados) {
      const circuitoId = resolverCircuitoDoQuadro(ctx, comp.id, espec.circuitoRef);
      for (let k = 0; k < quantidade; k++) {
        n++;
        modulos.push({
          id: `${comp.id}_m${n}`,
          tipo: espec.tipo,
          polos: espec.polos,
          corrente: espec.corrente,
          ...(espec.curva ? { curva: espec.curva } : {}),
          ...(circuitoId !== undefined ? { circuitoId } : {}),
        });
        criados++;
      }
    }
    if (modulos.length > 0) comp.modulos = modulos;
  }
  return { modulosCriados: criados };
}
