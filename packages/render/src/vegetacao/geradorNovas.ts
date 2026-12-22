import type { EspecieVegetacao } from './catalogoTipos.ts';
import { hashSeed, mulberry32, type GeometriaMalhaVegetacao } from './geradorBase.ts';
import { ConstrutorNovas, type Lod } from './geradorNovasBase.ts';
import { construirCopa, type PerfilCopa } from './geradorNovasCopa.ts';
import {
  construirAraucaria,
  construirChorao,
  construirCipreste,
  construirCoqueiro,
  construirJasmimManga,
  construirPinheiro,
} from './geradorNovasFormas.ts';

type RngDe = (chave: number) => () => number;
type Construcao = (b: ConstrutorNovas, H: number, D: number, raio: number, floracao: number, rngDe: RngDe) => void;

const copa =
  (p: PerfilCopa): Construcao =>
  (b, H, D, raio, floracao, rngDe) =>
    construirCopa(b, p, H, D, raio, floracao, rngDe);

const CONSTRUTORES: Readonly<Record<string, Construcao>> = {
  araucaria: (b, H, D, raio, _f, rngDe) => construirAraucaria(b, H, D, raio, rngDe),
  pinheiro_conico: (b, H, D, raio, _f, rngDe) => construirPinheiro(b, H, D, raio, rngDe),
  cipreste_colunar: (b, H, D, raio, _f, rngDe) => construirCipreste(b, H, D, raio, rngDe),
  salgueiro_chorao: (b, H, D, raio, _f, rngDe) => construirChorao(b, H, D, raio, rngDe),
  jasmim_manga: construirJasmimManga,
  coqueiro: (b, H, D, raio, _f, rngDe) => construirCoqueiro(b, H, D, raio, rngDe),
  flamboyant: copa({
    envelope: 'guardasol', baseCopa: 0.46, garfo: 0.24, fustes: 1, torto: 0.14, primarios: 7, tufos: 92, raioTufo: 0.16, achatar: 0.42,
    cartoes: 24, comp: 0.78, larg: 0.68, elevacao: 0.05, variacaoElev: 0.5, raiz: 0.7,
    flor: { onde: 'topo', fracao: 0.62, cartoes: 14, comp: 0.62, larg: 0.62, elevacao: 0.15, fora: 1.05 },
  }),
  sibipiruna: copa({
    envelope: 'domo', baseCopa: 0.32, garfo: 0.25, fustes: 1, torto: 0.12, primarios: 7, tufos: 104, raioTufo: 0.19, achatar: 0.72,
    cartoes: 22, comp: 0.68, larg: 0.6, elevacao: 0.12, variacaoElev: 0.9,
    flor: { onde: 'topo', fracao: 0.45, cartoes: 7, comp: 0.55, larg: 0.45, elevacao: 1.3, fora: 1.08 },
  }),
  jacaranda_mimoso: copa({
    envelope: 'vaso', baseCopa: 0.38, garfo: 0.28, fustes: 1, torto: 0.2, primarios: 6, tufos: 78, raioTufo: 0.2, achatar: 0.66,
    cartoes: 20, comp: 0.72, larg: 0.6, elevacao: 0.1, variacaoElev: 0.8,
    flor: { onde: 'todo', fracao: 0.7, cartoes: 16, comp: 0.62, larg: 0.6, elevacao: 0.45, fora: 1.1 },
  }),
  carvalho: copa({
    envelope: 'irregular', baseCopa: 0.24, garfo: 0.2, fustes: 1, torto: 0.22, primarios: 8, tufos: 112, raioTufo: 0.2, achatar: 0.82,
    cartoes: 28, comp: 0.84, larg: 0.8, elevacao: 0.15, variacaoElev: 1.4, raiz: 0.7,
  }),
  eucalipto: copa({
    envelope: 'irregular', baseCopa: 0.46, garfo: 0.5, fustes: 1, torto: 0.14, primarios: 6, tufos: 62, raioTufo: 0.24, achatar: 1.2,
    cartoes: 30, comp: 0.66, larg: 0.54, elevacao: -1.15, variacaoElev: 0.6, raiz: 0.25,
  }),
  mangueira: copa({
    envelope: 'domo', baseCopa: 0.2, garfo: 0.17, fustes: 1, torto: 0.1, primarios: 8, tufos: 116, raioTufo: 0.21, achatar: 0.88,
    cartoes: 23, comp: 0.8, larg: 0.8, elevacao: -0.2, variacaoElev: 1.1,
    frutos: { quantos: 46, raio: 0.065, alongado: 1.4 },
  }),
  oliveira: copa({
    envelope: 'irregular', baseCopa: 0.34, garfo: 0.3, fustes: 2, torto: 0.42, primarios: 7, tufos: 70, raioTufo: 0.2, achatar: 0.8,
    cartoes: 24, comp: 0.4, larg: 0.36, elevacao: 0.4, variacaoElev: 1.4, raiz: 0.8,
  }),
  manaca_da_serra: copa({
    envelope: 'domo', baseCopa: 0.3, garfo: 0.24, fustes: 2, torto: 0.14, primarios: 6, tufos: 66, raioTufo: 0.2, achatar: 0.85,
    cartoes: 18, comp: 0.42, larg: 0.4, elevacao: 0.1, variacaoElev: 1.0,
    flor: { onde: 'todo', fracao: 0.92, cartoes: 13, comp: 0.46, larg: 0.46, elevacao: 0.35, fora: 1.2 },
  }),
  reseda: copa({
    envelope: 'vaso', baseCopa: 0.4, garfo: 0.14, fustes: 4, torto: 0.14, primarios: 8, tufos: 52, raioTufo: 0.21, achatar: 0.8,
    cartoes: 18, comp: 0.34, larg: 0.32, elevacao: 0.25, variacaoElev: 1.1,
    flor: { onde: 'topo', fracao: 0.95, cartoes: 9, comp: 0.54, larg: 0.48, elevacao: 0.7, fora: 1.12 },
  }),
  pitangueira: copa({
    envelope: 'domo', baseCopa: 0.18, garfo: 0.14, fustes: 4, torto: 0.2, primarios: 8, tufos: 74, raioTufo: 0.2, achatar: 0.85,
    cartoes: 20, comp: 0.3, larg: 0.3, elevacao: 0.2, variacaoElev: 1.3,
    flor: { onde: 'todo', fracao: 0.62, cartoes: 6, comp: 0.36, larg: 0.36, elevacao: -0.4, fora: 1.12 },
  }),
  pau_brasil: copa({
    envelope: 'domo', baseCopa: 0.36, garfo: 0.3, fustes: 1, torto: 0.12, primarios: 6, tufos: 62, raioTufo: 0.2, achatar: 0.75,
    cartoes: 24, comp: 0.38, larg: 0.34, elevacao: 0.05, variacaoElev: 0.8,
    flor: { onde: 'topo', fracao: 0.4, cartoes: 6, comp: 0.3, larg: 0.3, elevacao: 0.9, fora: 1.08 },
  }),
  bordo_vermelho: copa({
    envelope: 'domo', baseCopa: 0.28, garfo: 0.24, fustes: 1, torto: 0.2, primarios: 7, tufos: 82, raioTufo: 0.19, achatar: 0.55,
    cartoes: 22, comp: 0.42, larg: 0.42, elevacao: -0.05, variacaoElev: 0.55,
  }),
};

export function ehEspecieNova(id: string): boolean {
  return id in CONSTRUTORES;
}

function construir(sp: EspecieVegetacao, H: number, D: number, variacao: number, lod: Lod, floracao: number): ConstrutorNovas {
  const b = new ConstrutorNovas(lod);
  const rngDe: RngDe = (chave) => mulberry32(hashSeed(sp.id, variacao, chave));
  const raio = sp.troncoDiametroM * 0.5 * Math.pow(H / sp.alturaPadraoM, 0.85);
  CONSTRUTORES[sp.id]!(b, H, D, raio, floracao, rngDe);
  return b;
}

/** Fatores que levam o desenho à altura e à copa pedidas, medidos no nível de perto. */
const FATORES = new Map<string, [number, number]>();

export function buildNovaLod(
  sp: EspecieVegetacao,
  H: number,
  D: number,
  variacao: number,
  lod: Lod,
  floracao: number,
): GeometriaMalhaVegetacao {
  const b = construir(sp, H, D, variacao, lod, floracao);
  const chave = `${sp.id}|${H}|${D}|${variacao}|${floracao}`;
  let f = FATORES.get(chave);
  if (!f) {
    const perto = (lod === 0 ? b : construir(sp, H, D, variacao, 0, floracao)).caixa();
    f = [D / Math.max(0.1, perto.largura), H / Math.max(0.1, perto.topo)];
    if (FATORES.size > 64) FATORES.clear();
    FATORES.set(chave, f);
  }
  b.ajustar(f[0], f[1]);
  return b.build();
}
