import { rotuloDaCategoria, type CategoriaPeca } from './conformidadeConexoes.ts';

/*
 * Catálogo de conexões por série de tubo (ficha catálogo). Cada série declara as peças que existem de verdade, por bitola e por
 * ângulo, e os pares de redução vendidos. É a camada que casa o encontro decidido pelo resolvedor com o que a série oferece: peça
 * única quando existe; combinação (tê + redução, ou cadeia de reduções) quando a peça inteira não é vendida; e, quando não há
 * solução, um motivo ESTRUTURADO com o nome da peça que faltou. Funções puras. Unidades: DN em mm, ângulos em graus.
 *
 * DADO EDITÁVEL, CONFERIR: as bitolas e os pares abaixo são valor típico de mercado e espelham as famílias da biblioteca (peça
 * cujas cotas o catálogo não traz fica fora). Nenhum nome de norma, programa ou empresa aqui.
 */

/** Peça de tubulação do catálogo (as mesmas categorias das regras de conexão). */
export type PecaDoCatalogo = CategoriaPeca;

/** Outra família do catálogo que atende a mesma peça em bitolas que a família principal não tem. */
export interface FamiliaAlternativaDaPeca {
  familiaId: string;
  bitolas: readonly number[];
}

/** O que a série vende de uma peça. */
export interface DefinicaoDaPeca {
  /** DN (mm) vendidos; `null` = todas as bitolas da série. */
  bitolas: readonly number[] | null;
  /** Ângulos (graus) vendidos; ausente = o ângulo próprio da peça. */
  angulos?: readonly number[];
  /** Pares [maior, menor] vendidos; só a redução usa. */
  pares?: readonly (readonly [number, number])[];
  /** `false` = a série declara que não vende esta peça (motivo `peca_inexistente`). Ausente = vende nas bitolas acima. */
  disponivel?: boolean;
  /** Famílias alternativas do catálogo para bitolas que a principal não oferece (ex.: luva roscável). */
  alternativas?: readonly FamiliaAlternativaDaPeca[];
}

/** Catálogo de uma série (a chave é a família do tubo, em `CATALOGO_DAS_SERIES`). */
export interface CatalogoDaSerie {
  /** Nome curto da série para os motivos. */
  serie: string;
  pecas: Partial<Record<PecaDoCatalogo, DefinicaoDaPeca>>;
  /**
   * Redução especial por par de bitolas (`maiorxmenor`, mm): família que substitui `regras.reducao` naquele par (ficha 031:
   * a bucha longa 50x40 da linha de esgoto). Ausente = vale `regras.reducao`.
   */
  reducaoPorPar?: Readonly<Record<string, string>>;
}

/** Código estável do motivo de peça ausente. Nunca renomear: a interface e os testes dependem dele. */
export type CodigoMotivoPeca = 'peca_inexistente' | 'bitola_fora_da_serie' | 'angulo_nao_vendido';

/** Motivo estruturado de uma peça que a série não vende, com o nome da peça que faltou. */
export interface MotivoPecaFaltante {
  codigo: CodigoMotivoPeca;
  /** Peça que faltou (categoria). */
  peca: PecaDoCatalogo;
  /** Nome da peça com o DN/ângulo, pronto para o aviso: 'joelho ou curva de 90° DN 250'. */
  nome: string;
  serie: string;
  /** DN principal (ou o maior, na redução). */
  dn?: number;
  /** DN do ramal (tê e junção) ou o menor DN da redução. */
  dn2?: number;
  angulo?: number;
  /** Ângulos vendidos, quando o motivo é o ângulo. */
  angulos?: readonly number[];
  /** Bitolas vendidas da peça, quando o motivo é a bitola. */
  bitolas?: readonly number[];
  /** Pares de redução vendidos, quando a peça é a redução. */
  pares?: readonly (readonly [number, number])[];
}

/** Peça da combinação que resolve o encontro (ex.: tê da corrida + redução do ramal). */
export interface PecaDaComposicao {
  peca: PecaDoCatalogo;
  dn: number;
  /** DN menor da redução. */
  dn2?: number;
}

/** Resultado do casamento com o catálogo. */
export type ResultadoCatalogo =
  | { status: 'ok' }
  | { status: 'composicao'; pecas: readonly PecaDaComposicao[]; motivo: string }
  | { status: 'sem_peca'; motivo: MotivoPecaFaltante };

const TOLERANCIA_DN = 0.5;
const mesmo = (a: number, b: number): boolean => Math.abs(a - b) <= TOLERANCIA_DN;
const dn = (...v: number[]): readonly number[] => v;
const par = (...p: [number, number][]): readonly (readonly [number, number])[] => p;

const CATALOGO_AGUA_FRIA_SOLDAVEL: CatalogoDaSerie = {
  serie: 'água fria soldável',
  pecas: {
    luva: { bitolas: dn(20, 25, 32, 40, 50, 60, 75, 85, 110) },
    curva90: { bitolas: dn(20, 25, 32, 40, 50, 60, 75, 85, 110), angulos: [90] },
    curva45: { bitolas: dn(20, 25, 32, 40, 50, 60, 75, 85, 110), angulos: [45] },
    te: { bitolas: dn(20, 25, 32, 40, 50, 60, 75, 85, 110), angulos: [90] },
    reducao: { bitolas: null, pares: par([25, 20], [32, 25], [40, 32], [50, 25], [60, 50], [75, 60], [110, 75]) },
    tampao: { bitolas: dn(20, 25, 32, 40, 50, 60, 75, 85, 110) },
  },
};

/** Chave: família do tubo (`regras.tubo`) → catálogo da série. */
export const CATALOGO_DAS_SERIES: Readonly<Record<string, CatalogoDaSerie>> = {
  fam_pvc_esgoto_tubo_corte: {
    serie: 'esgoto PVC',
    pecas: {
      luva: { bitolas: dn(40, 50, 75, 100, 150, 200) },
      curva90: { bitolas: dn(40, 50, 75, 100, 150, 200), angulos: [90] },
      curva45: { bitolas: dn(40, 50, 75, 100, 150, 200), angulos: [45] },
      te: { bitolas: dn(50, 75, 100, 150, 200), angulos: [90] },
      juncao45: { bitolas: dn(50, 75, 100, 150, 200), angulos: [45] },
      reducao: { bitolas: null, pares: par([50, 40], [75, 50], [100, 50], [100, 75], [200, 150]) },
      tampao: { bitolas: dn(40, 50, 75, 100, 150, 200) },
    },
    // Redução 50 x 40 é a bucha longa da linha normal (bitola composta própria).
    reducaoPorPar: { '50x40': 'fam_pvc_esgoto_bucha' },
  },
  fam_pvc_soldavel_tubo_corte: CATALOGO_AGUA_FRIA_SOLDAVEL,
  fam_pvc_soldavel_tubo: CATALOGO_AGUA_FRIA_SOLDAVEL,
  fam_tubo_agua_fria: {
    serie: 'água fria PVC soldável',
    pecas: {
      luva: { bitolas: dn(20, 25, 32, 40, 50, 60, 75, 85, 110) },
      curva90: { bitolas: dn(20, 25, 32, 40, 50, 60, 75, 85, 110), angulos: [90] },
      curva45: { bitolas: dn(20, 25, 32, 40, 50, 60, 75, 85, 110), angulos: [45] },
      te: { bitolas: dn(20, 25, 32, 40, 50, 60, 75, 85, 110), angulos: [90] },
      reducao: { bitolas: null, pares: par([25, 20], [32, 25], [40, 32], [50, 40], [75, 50], [110, 75]) },
    },
  },
  fam_eletrica_tubo_corte: {
    serie: 'eletroduto rígido',
    pecas: {
      curva90: { bitolas: dn(20, 25, 32), angulos: [90] },
      te: { bitolas: dn(20, 25, 32), angulos: [90] },
      // A luva soldável tem 20 e 25; para 32 a série usa a luva roscável do catálogo (de 3/4” a 4”).
      luva: { bitolas: dn(20, 25), alternativas: [{ familiaId: 'fam_eletrica_luva_roscavel', bitolas: dn(32) }] },
      reducao: { bitolas: null, pares: par([25, 20], [32, 20], [32, 25]) },
    },
  },
  fam_tubo_vent: {
    serie: 'ventilação PVC',
    pecas: {
      luva: { bitolas: dn(40, 50, 75, 100) },
      curva90: { bitolas: dn(40, 50, 75, 100), angulos: [90] },
      curva45: { bitolas: dn(40, 50, 75, 100), angulos: [45] },
      te: { bitolas: dn(40, 50, 75, 100), angulos: [90] },
      juncao45: { bitolas: dn(40, 50, 75, 100), angulos: [45] },
      reducao: { bitolas: null, pares: par([50, 40], [75, 50], [100, 50], [100, 75]) },
      tampao: { bitolas: dn(40, 50, 75, 100) },
    },
  },
  fam_tubo_pluvial: {
    serie: 'pluvial PVC',
    pecas: {
      luva: { bitolas: dn(50, 75, 100, 150) },
      curva90: { bitolas: dn(50, 75, 100, 150), angulos: [90] },
      curva45: { bitolas: dn(50, 75, 100, 150), angulos: [45] },
      te: { bitolas: dn(50, 75, 100, 150), angulos: [90] },
      juncao45: { bitolas: dn(50, 75, 100, 150), angulos: [45] },
      reducao: { bitolas: null, pares: par([75, 50], [100, 50], [100, 75], [150, 100]) },
      tampao: { bitolas: dn(50, 75, 100, 150) },
    },
  },
  fam_tubo_aq: {
    serie: 'água quente CPVC',
    pecas: {
      luva: { bitolas: dn(15, 22, 28, 35, 42, 54) },
      curva90: { bitolas: dn(15, 22, 28, 35, 42, 54), angulos: [90] },
      curva45: { bitolas: dn(15, 22, 28, 35, 42, 54), angulos: [45] },
      te: { bitolas: dn(15, 22, 28, 35, 42, 54), angulos: [90] },
      reducao: { bitolas: null, pares: par([22, 15], [28, 22], [35, 28], [42, 35], [54, 42]) },
    },
  },
  fam_tubo_gas: {
    serie: 'gás multicamada',
    pecas: {
      luva: { bitolas: dn(16, 20, 25, 32) },
      curva90: { bitolas: dn(16, 20, 25, 32), angulos: [90] },
      curva45: { bitolas: dn(16, 20, 25, 32), angulos: [45] },
      te: { bitolas: dn(16, 20, 25, 32), angulos: [90] },
      reducao: { bitolas: null, pares: par([20, 16], [25, 20], [32, 25]) },
    },
  },
  fam_tubo_inc: {
    serie: 'incêndio em aço',
    pecas: {
      luva: { bitolas: dn(25, 32, 40, 50, 65, 75, 100) },
      curva90: { bitolas: dn(25, 32, 40, 50, 65, 75, 100), angulos: [90] },
      curva45: { bitolas: dn(25, 32, 40, 50, 65, 75, 100), angulos: [45] },
      te: { bitolas: dn(25, 32, 40, 50, 65, 75, 100), angulos: [90] },
      reducao: { bitolas: null, pares: par([32, 25], [40, 32], [50, 40], [65, 50], [75, 65], [100, 75]) },
    },
  },
  fam_eletrocalha_reta: {
    serie: 'eletrocalha metálica',
    pecas: {
      curva90: { bitolas: null, angulos: [90] },
      te: { bitolas: null, angulos: [90] },
    },
  },
};

/** Catálogo da série do tubo `tuboId` (família do trecho); `undefined` = não restringe. */
export function catalogoDaSerie(tuboId: string | undefined): CatalogoDaSerie | undefined {
  return tuboId === undefined ? undefined : CATALOGO_DAS_SERIES[tuboId];
}

/** Famílias de redução especiais da série do tubo (por par de bitolas); vazio se não há. */
export function familiasDeReducaoEspeciais(tuboId: string | undefined): readonly string[] {
  return Object.values(catalogoDaSerie(tuboId)?.reducaoPorPar ?? {});
}

/** Famílias alternativas de peças da série (ex.: luva roscável); vazio se não há. */
export function familiasAlternativasDaSerie(tuboId: string | undefined): readonly string[] {
  const catalogo = catalogoDaSerie(tuboId);
  if (!catalogo) return [];
  const ids = new Set<string>();
  for (const def of Object.values(catalogo.pecas)) {
    for (const alt of def?.alternativas ?? []) ids.add(alt.familiaId);
  }
  return [...ids];
}

/** O que se olha de uma família para saber as medidas que ela aceita. */
interface FamiliaComMedidas {
  parametros: ReadonlyArray<{ id: string; opcoes?: ReadonlyArray<{ valor: unknown }> }>;
}

/** A família aceita a medida? Só a lista de opções de `DN`/`DN2` limita. */
export function familiaAceitaDn(
  familia: FamiliaComMedidas,
  dn: number,
  id = 'DN',
): boolean {
  const param = familia.parametros.find((p) => p.id === id);
  if (param?.opcoes && param.opcoes.length > 0) {
    return param.opcoes.some((o) => {
      const v = typeof o.valor === 'number' ? o.valor : Number(o.valor);
      return Number.isFinite(v) && mesmo(v, dn);
    });
  }
  // Sem lista de opções, a medida é livre (ou a família não tem o parâmetro): os tipos são atalhos, não limite.
  return true;
}

/**
 * Família que a conexão deve usar na bitola: a pedida quando o catálogo e a família (se conhecida) a atendem; senão a primeira
 * alternativa do catálogo compatível. `null` quando nenhuma serve (não há peça invisível: o chamador avisa).
 */
export function familiaDaPecaNoCatalogo(
  catalogo: CatalogoDaSerie | undefined,
  peca: PecaDoCatalogo,
  dns: readonly number[],
  familiaPedida: string,
  familias?: Readonly<Record<string, FamiliaComMedidas>>,
): string | null {
  if (!catalogo || peca !== 'luva') return familiaPedida;
  const def = catalogo.pecas[peca];
  if (!def) return familiaPedida;
  const principal = dns[0] ?? 0;
  const aceitaFam = (id: string): boolean => {
    const fam = familias?.[id];
    return fam === undefined || familiaAceitaDn(fam, principal);
  };
  const aceitaBitolas = (bitolas: readonly number[] | null): boolean => bitolas === null || bitolas.some((b) => mesmo(b, principal));
  if (familiaPedida !== '' && aceitaFam(familiaPedida)) {
    if (aceitaBitolas(def.bitolas)) return familiaPedida;
    const propria = (def.alternativas ?? []).find((a) => a.familiaId === familiaPedida);
    if (propria && aceitaBitolas(propria.bitolas)) return familiaPedida;
  }
  for (const alt of def.alternativas ?? []) {
    if (aceitaBitolas(alt.bitolas) && aceitaFam(alt.familiaId)) return alt.familiaId;
  }
  return null;
}

/** Nome da peça com o DN (e o ramal, no tê/junção; e o par, na redução), para os avisos do motor. */
export function nomeDaPecaNoCatalogo(peca: PecaDoCatalogo, dns: readonly number[]): string {
  const base = rotuloDaCategoria(peca);
  if (peca === 'reducao') return `${base} DN ${Math.max(...dns)} x ${Math.min(...dns)}`;
  const principal = dns[0] ?? 0;
  const ramal = dns[2];
  if ((peca === 'te' || peca === 'juncao45') && ramal !== undefined && !mesmo(ramal, principal)) return `${base} DN ${principal} x ${ramal}`;
  return `${base} DN ${principal}`;
}

const textoDePares = (pares: readonly (readonly [number, number])[]): string => pares.map(([a, b]) => `${a} x ${b}`).join(', ');

/** Motivo estruturado em texto do motor (português): nomeia a peça que faltou e o que a série vende. */
export function motivoDaPecaEmTexto(motivo: MotivoPecaFaltante): string {
  if (motivo.codigo === 'peca_inexistente') return `A série ${motivo.serie} não vende ${motivo.nome}: o encontro fica sem essa conexão.`;
  if (motivo.codigo === 'angulo_nao_vendido') {
    const angulos = (motivo.angulos ?? []).join(', ');
    return `A série ${motivo.serie} não vende ${motivo.nome} em ${motivo.angulo ?? 0}°: ângulos vendidos: ${angulos}°. O encontro fica sem essa conexão.`;
  }
  const lista = motivo.pares && motivo.pares.length > 0
    ? ` Pares vendidos: ${textoDePares(motivo.pares)}.`
    : motivo.bitolas && motivo.bitolas.length > 0
      ? ` Bitolas vendidas: ${motivo.bitolas.join(', ')}.`
      : '';
  return `A série ${motivo.serie} não vende ${motivo.nome}.${lista} O encontro fica sem essa conexão.`;
}

const semPeca = (motivo: MotivoPecaFaltante): ResultadoCatalogo => ({ status: 'sem_peca', motivo });

/**
 * Cadeia de reduções vendidas que leva de `maior` a `menor` (a mais curta, no máximo 4 peças); `null` se não existe.
 * Ex.: 150 → 50 pode ser 150 x 100 + 100 x 50.
 */
function cadeiaDeReducoes(def: DefinicaoDaPeca, maior: number, menor: number): readonly [number, number][] | null {
  const pares = def.pares ?? [];
  const achadas: [number, number][][] = [];
  const visitar = (atual: number, usados: [number, number][]): void => {
    if (usados.length >= 4) return;
    for (const [a, b] of pares) {
      if (!mesmo(a, atual) || usados.some(([x, y]) => mesmo(x, a) && mesmo(y, b))) continue;
      const passo: [number, number] = [a, b];
      if (mesmo(b, menor)) achadas.push([...usados, passo]);
      else if (b > menor) visitar(b, [...usados, passo]);
    }
  };
  visitar(maior, []);
  if (achadas.length === 0) return null;
  return achadas.sort((x, y) => x.length - y.length)[0] ?? null;
}

/** Peças de redução que levam de `maior` a `menor` (uma ou a cadeia); `null` se a série não tem o caminho. */
function reducaoPossivel(def: DefinicaoDaPeca | undefined, maior: number, menor: number): readonly PecaDaComposicao[] | null {
  if (!def) return null;
  if (def.pares === undefined) return def.bitolas === null || (def.bitolas.includes(maior) && def.bitolas.includes(menor)) ? [{ peca: 'reducao', dn: maior, dn2: menor }] : null;
  const direta = def.pares.some(([a, b]) => mesmo(a, maior) && mesmo(b, menor));
  if (direta) return [{ peca: 'reducao', dn: maior, dn2: menor }];
  const cadeia = cadeiaDeReducoes(def, maior, menor);
  return cadeia ? cadeia.map(([a, b]) => ({ peca: 'reducao' as const, dn: a, dn2: b })) : null;
}

/** Texto da combinação: 'tê DN 100 + redução DN 100 x 50'. */
const textoDaComposicao = (pecas: readonly PecaDaComposicao[]): string => pecas.map((p) => nomeDaPecaNoCatalogo(p.peca, p.dn2 === undefined ? [p.dn] : [p.dn, p.dn2])).join(' + ');

/** O encontro pode ser montado com uma combinação de peças? Devolve a composição ou `null`. */
export function comporPecaNoCatalogo(catalogo: CatalogoDaSerie | undefined, peca: PecaDoCatalogo, dns: readonly number[]): readonly PecaDaComposicao[] | null {
  if (!catalogo) return null;
  if (peca === 'reducao') return reducaoPossivel(catalogo.pecas.reducao, Math.max(...dns), Math.min(...dns));
  if (peca === 'te' || peca === 'juncao45') {
    const principal = dns[0] ?? 0;
    const ramal = dns[2] ?? principal;
    if (mesmo(principal, ramal)) return null;
    const reducoes = reducaoPossivel(catalogo.pecas.reducao, Math.max(principal, ramal), Math.min(principal, ramal));
    return reducoes ? [{ peca, dn: principal }, ...reducoes] : null;
  }
  return null;
}

/**
 * Casa a peça decidida pelo resolvedor com o catálogo da série: `ok` (a peça existe), `composicao` (a peça inteira não é
 * vendida, mas a combinação é) ou `sem_peca` (motivo estruturado). Catálogo ausente ou peça não declarada = `ok` (não restringe):
 * o catálogo não sobrepõe uma família que o usuário acrescentou ao tipo, só descreve o que a série vende.
 */
export function avaliarPecaNoCatalogo(catalogo: CatalogoDaSerie | undefined, peca: PecaDoCatalogo, dns: readonly number[], angulo?: number): ResultadoCatalogo {
  if (!catalogo) return { status: 'ok' };
  const def = catalogo.pecas[peca];
  if (!def) return { status: 'ok' };
  if (def.disponivel === false) return semPeca({ codigo: 'peca_inexistente', peca, nome: nomeDaPecaNoCatalogo(peca, dns), serie: catalogo.serie });
  if (def.angulos !== undefined && angulo !== undefined && !def.angulos.some((a) => mesmo(a, angulo))) {
    return semPeca({ codigo: 'angulo_nao_vendido', peca, nome: nomeDaPecaNoCatalogo(peca, dns), serie: catalogo.serie, angulo, angulos: def.angulos });
  }
  if (peca === 'reducao') return avaliarReducao(catalogo, def, dns);
  const principal = dns[0] ?? 0;
  const ehDerivacao = peca === 'te' || peca === 'juncao45';
  const ramal = ehDerivacao ? (dns[2] ?? principal) : principal;
  const alternativaAtende = (def.alternativas ?? []).some((a) => a.bitolas.some((b) => mesmo(b, principal)));
  if (def.bitolas !== null && !def.bitolas.includes(principal) && !alternativaAtende) {
    const vendidas = [...new Set([...def.bitolas, ...(def.alternativas ?? []).flatMap((a) => a.bitolas)])].sort((a, b) => a - b);
    return semPeca({ codigo: 'bitola_fora_da_serie', peca, nome: nomeDaPecaNoCatalogo(peca, dns), serie: catalogo.serie, dn: principal, dn2: ehDerivacao && !mesmo(ramal, principal) ? ramal : undefined, bitolas: vendidas });
  }
  if (ehDerivacao && !mesmo(ramal, principal)) {
    const composicao = comporPecaNoCatalogo(catalogo, peca, dns);
    if (composicao) return { status: 'composicao', pecas: composicao, motivo: `A série ${catalogo.serie} não vende ${nomeDaPecaNoCatalogo(peca, dns)}: o encontro pode ser montado com ${textoDaComposicao(composicao)}.` };
    return semPeca({ codigo: 'bitola_fora_da_serie', peca: 'reducao', nome: nomeDaPecaNoCatalogo('reducao', [principal, ramal]), serie: catalogo.serie, dn: principal, dn2: ramal, pares: catalogo.pecas.reducao?.pares });
  }
  return { status: 'ok' };
}

function avaliarReducao(catalogo: CatalogoDaSerie, def: DefinicaoDaPeca, dns: readonly number[]): ResultadoCatalogo {
  const maior = Math.max(...dns);
  const menor = Math.min(...dns);
  const nome = nomeDaPecaNoCatalogo('reducao', [maior, menor]);
  if (def.pares === undefined) {
    const cabe = def.bitolas === null || (def.bitolas.includes(maior) && def.bitolas.includes(menor));
    return cabe ? { status: 'ok' } : semPeca({ codigo: 'bitola_fora_da_serie', peca: 'reducao', nome, serie: catalogo.serie, dn: maior, dn2: menor, bitolas: def.bitolas ?? undefined });
  }
  const pecas = reducaoPossivel(def, maior, menor);
  if (!pecas) return semPeca({ codigo: 'bitola_fora_da_serie', peca: 'reducao', nome, serie: catalogo.serie, dn: maior, dn2: menor, pares: def.pares });
  if (pecas.length === 1) return { status: 'ok' };
  return { status: 'composicao', pecas, motivo: `A série ${catalogo.serie} não vende ${nome} inteira: a combinação ${textoDaComposicao(pecas)} resolve o encontro.` };
}
