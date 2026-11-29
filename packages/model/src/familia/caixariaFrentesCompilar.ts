import { FITA_CAIXARIA, addAfim, afim, avaliarAfim, formatarAfim, idUnico, limparId, scaleAfim, subAfim, type Afim } from './caixariaAfim.ts';
import {
  FOLGA_CENTRAL_GIRO,
  LIMITE_DOBRADICAS_2,
  LIMITE_DOBRADICAS_3,
  SOBREPOSICAO_CORRER,
  folgaDaFrente,
  sobreposicaoDaFrente,
  gradeAfimDaCaixaria,
  larguraDasFolhas,
  retanguloEfetivo,
  tipoDeDobradica,
  type FrenteModulo,
  type RetanguloEfetivo,
} from './frentesModulo.ts';
import { arvoreDaCaixaria, compilarCaixasDeGaveta, type ArvoreDaCaixaria } from './gavetaPlano.ts';
import type { Ferragem, Peca } from './tipos.ts';
import type { Caixaria } from './tiposCaixaria.ts';

/*
 * Compilação das FRENTES do módulo (B2, C e F1): cada `FrenteModulo` de tipo 'porta' ou 'gavetas' vira peças de frente
 * dentro do retângulo efetivo da sua área (`retanguloEfetivo`, em `frentesModulo.ts`). Frente sobreposta: y = -esp.
 * Área inválida ou tipo 'nenhuma' não gera peça (a validação fica em `definirFrente`).
 * As posições e os tamanhos são FÓRMULAS (texto) em L, A e esp: acompanham a medida final e o valor do parâmetro.
 *
 * Bordas (F1): a frente cobre a área MAIS metade da espessura de cada divisória vizinha; na face externa da caixa não
 * estende. A folga (`cx.frentes.folga`, padrão 2 mm, 0 a 10) recua cada borda e é a sobra entre frentes vizinhas.
 *
 * Porta de folha única: uma peça `cx_frente_<id>`; a dobradiça fica no lado `abre`.
 * Porta de giro duplo (`folhas` 2): duas peças `cx_frente_<id>_1` e `_2`, metade da luz útil menos 1 mm no centro.
 * Porta de correr: `folhas` peças `cx_frente_<id>_<k>` em planos alternados (y = -esp e y = -2·esp), todas DENTRO da luz
 * útil U. Cada folha tem F = (U + (N − 1) × 15) / N; passo entre origens = F − 15; a última termina em U.
 * Gavetas: `quantidade` peças `cx_frente_<id>_<k>` (padrão 3), com a folga entre elas e nas bordas. Com `caixaGaveta` (E4),
 * cada gaveta ganha também a caixa (laterais, frente interna, traseira, fundo: `cx_gav_<id>_<k>_*`) e a corrediça e o
 * puxador na lista de ferragens (`gavetaPlano.ts`); sem `caixaGaveta` é só a frente, como nos projetos antigos.
 * Ferragens das portas (`cx_fer_*`): dobradiça por folha (tipo pela vizinhança e quantidade pela altura), puxador por
 * folha e kit de correr. Sem `cx.frentes`, nada é gerado e a família não muda.
 * P só entra na caixa da gaveta (corrediça); as frentes ficam no plano y = -esp e a grade só tem divisórias em x e z.
 */

const GAVETAS_PADRAO = 3;

const FITA4 = { n: FITA_CAIXARIA, s: FITA_CAIXARIA, l: FITA_CAIXARIA, o: FITA_CAIXARIA };

/** Valores de referência (mm) e espessura, só para decidir se uma peça tem tamanho positivo. */
interface Referencia {
  L: number;
  A: number;
  esp: number;
}

/** Lado da dobradiça de uma folha. */
type Lado = 'esquerda' | 'direita';

const texto = (a: Afim, dim: 'L' | 'A'): string => formatarAfim(a, dim);
const positivo = (a: Afim, dim: 'L' | 'A', ref: Referencia): boolean =>
  avaliarAfim(a, dim === 'L' ? ref.L : ref.A, ref.esp) > 0;
const entreParenteses = (s: string): string => (/\s/.test(s) ? `(${s})` : s);

/** Quantidade de dobradiças por folha em fórmula: a mesma regra de `dobradicasPorFolha`. */
function formulaDobradicas(alturaTexto: string): string {
  const h = entreParenteses(alturaTexto);
  return `${h} <= ${LIMITE_DOBRADICAS_2} ? 2 : (${h} <= ${LIMITE_DOBRADICAS_3} ? 3 : 4)`;
}

/**
 * Vizinhas de uma folha na divisória onde fica a dobradiça. `mesmo`: outra porta com borda na mesma linha, do mesmo lado
 * da dobradiça (empilhada sobre a divisória). `oposta`: outra porta com borda na mesma linha, do outro lado.
 */
function vizinhancaDaFolha(
  portas: readonly FrenteModulo[],
  frente: FrenteModulo,
  lado: Lado,
): { mesmo: boolean; oposta: boolean } {
  const a = frente.area;
  let mesmo = false;
  let oposta = false;
  for (const outra of portas) {
    if (outra.id === frente.id) continue;
    const b = outra.area;
    if (lado === 'esquerda') {
      if (b.c0 === a.c0) mesmo = true;
      if (b.c1 + 1 === a.c0) oposta = true;
    } else {
      if (b.c1 === a.c1) mesmo = true;
      if (b.c0 === a.c1 + 1) oposta = true;
    }
  }
  return { mesmo, oposta };
}

function novaFerragem(base: string, nome: string, quantidade: string, usadas: Set<string>): Ferragem {
  return { id: idUnico(base, usadas), nome, quantidade };
}

interface PecaFrente {
  id: string;
  nome: string;
  papel: 'porta' | 'frente_gaveta';
  grupo: string;
  x: string;
  y: string;
  z: string;
  w: string;
  h: string;
  veio: 'a' | 'b';
}

function pecaDeFrente(p: PecaFrente): Peca {
  return {
    id: p.id,
    nome: p.nome,
    papel: p.papel,
    eixo: 'y',
    origem: [p.x, p.y, p.z],
    tamanho: [p.w, p.h],
    espessura: 'esp',
    material: 'mat_porta',
    fita: FITA4,
    veio: p.veio,
    grupo: p.grupo,
  };
}

/** Porta de giro (uma ou duas folhas) ou de correr, dentro do retângulo efetivo `r`. Sem espaço, não gera nada. */
function compilarPorta(
  frente: FrenteModulo,
  id: string,
  r: RetanguloEfetivo,
  ref: Referencia,
  portas: readonly FrenteModulo[],
  ferragensUsadas: Set<string>,
  pecas: Peca[],
  ferragens: Ferragem[],
  yFrente: string,
): void {
  const grupo = frente.area.id;
  const x0 = r.x0;
  const util = subAfim(r.x1, r.x0);
  const altura = subAfim(r.z1, r.z0);
  if (!positivo(util, 'L', ref) || !positivo(altura, 'A', ref)) return;
  const zTexto = texto(r.z0, 'A');
  const hTexto = texto(altura, 'A');
  const folhas = frente.folhas ?? 1;

  if (frente.correr === true) {
    const [folha] = larguraDasFolhas(frente, util);
    const passo = subAfim(folha!, afim(0, 0, SOBREPOSICAO_CORRER));
    const w = texto(folha!, 'L');
    for (let k = 0; k < folhas; k++) {
      pecas.push(
        pecaDeFrente({
          id: `cx_frente_${id}_${k + 1}`,
          nome: `Porta de correr ${k + 1}`,
          papel: 'porta',
          grupo,
          x: texto(addAfim(x0, scaleAfim(passo, k)), 'L'),
          y: k % 2 === 0 ? '-esp' : '-2 * esp',
          z: zTexto,
          w,
          h: hTexto,
          veio: 'b',
        }),
      );
    }
    ferragens.push(
      novaFerragem(`cx_fer_correr_frente_${id}`, 'Kit porta de correr', '1', ferragensUsadas),
      novaFerragem(`cx_fer_puxador_frente_${id}`, 'Puxador', String(folhas), ferragensUsadas),
    );
    return;
  }

  // Giro: folha única (dobradiça em `abre`), dupla (uma de cada lado) ou N folhas lado a lado (dobradiças nas bordas
  // externas: a primeira metade abre para a esquerda, a segunda para a direita).
  const larguras = larguraDasFolhas(frente, util);
  const [meia] = larguras;
  const passoGiro = addAfim(meia!, afim(0, 0, FOLGA_CENTRAL_GIRO));
  const folhasGiro: { sufixo: string; nome: string; x: Afim; w: Afim; lado: Lado; interna: boolean }[] =
    folhas === 2
      ? [
          { sufixo: '_1', nome: 'Porta esquerda', x: x0, w: meia!, lado: 'esquerda', interna: false },
          { sufixo: '_2', nome: 'Porta direita', x: addAfim(x0, addAfim(meia!, afim(0, 0, FOLGA_CENTRAL_GIRO))), w: meia!, lado: 'direita', interna: false },
        ]
      : folhas > 2
        ? Array.from({ length: folhas }, (_, k) => ({
            sufixo: `_${k + 1}`,
            nome: `Porta ${k + 1}`,
            x: addAfim(x0, scaleAfim(passoGiro, k)),
            w: meia!,
            lado: (k < folhas / 2 ? 'esquerda' : 'direita') as Lado,
            interna: true,
          }))
        : [{ sufixo: '', nome: 'Porta', x: x0, w: util, lado: frente.abre === 'direita' ? 'direita' : 'esquerda', interna: false }];

  for (const f of folhasGiro) {
    pecas.push(
      pecaDeFrente({
        id: `cx_frente_${id}${f.sufixo}`,
        nome: f.nome,
        papel: 'porta',
        grupo,
        x: texto(f.x, 'L'),
        y: yFrente,
        z: zTexto,
        w: texto(f.w, 'L'),
        h: hTexto,
        veio: 'b',
      }),
    );
    const vizinhos = vizinhancaDaFolha(portas, frente, f.lado);
    // Folha de uma porta de N folhas: a vizinha da própria porta, do outro lado da junta, conta como vizinha oposta.
    if (f.interna) {
      const k = Number(f.sufixo.slice(1)) - 1;
      if ((f.lado === 'esquerda' && k > 0) || (f.lado === 'direita' && k < folhas - 1)) vizinhos.oposta = true;
    }
    const tipo = tipoDeDobradica(vizinhos.mesmo, vizinhos.oposta);
    ferragens.push(
      novaFerragem(`cx_fer_dobradica_frente_${id}${f.sufixo}`, `Dobradiça ${tipo}`, formulaDobradicas(hTexto), ferragensUsadas),
    );
  }
  ferragens.push(novaFerragem(`cx_fer_puxador_frente_${id}`, 'Puxador', String(folhas), ferragensUsadas));
}

/** Gavetas da área `r`: `n` peças empilhadas, com `folga` entre elas e nas bordas (a borda já vem em `r`). */
function pecasGavetas(id: string, grupo: string, r: RetanguloEfetivo, ref: Referencia, n: number, folga: number, yFrente: string): Peca[] {
  const largura = subAfim(r.x1, r.x0);
  // Altura de cada gaveta: (altura útil − (n − 1) folgas) / n. Em fórmula, para acompanhar A e L.
  const espaco = subAfim(subAfim(r.z1, r.z0), afim(0, 0, (n - 1) * folga));
  if (!positivo(largura, 'L', ref) || !positivo(espaco, 'A', ref)) return [];
  const altura = `(${texto(espaco, 'A')}) / ${n}`;
  const passo = `(${entreParenteses(altura)} + ${folga})`;
  const primeira = texto(r.z0, 'A');
  const pecas: Peca[] = [];
  for (let k = 1; k <= n; k++) {
    const z = k === 1 ? primeira : `${primeira} + ${k - 1} * ${passo}`;
    pecas.push(
      pecaDeFrente({
        id: `cx_frente_${id}_${k}`,
        nome: `Frente de gaveta ${k}`,
        papel: 'frente_gaveta',
        grupo,
        x: texto(r.x0, 'L'),
        y: yFrente,
        z,
        w: texto(largura, 'L'),
        h: altura,
        veio: 'a',
      }),
    );
  }
  return pecas;
}

/**
 * Peças e ferragens de frente de `cx` (L, A, P e `esp` em mm). Sem `cx.frentes` devolve listas vazias. Cada frente usa a
 * grade da caixa e o retângulo efetivo da sua área, em fórmulas. `L`, `A` e `esp` também dão a referência para a ordem da
 * grade (ver `gradeAfimDaCaixaria`); área fora da grade ou sem espaço para a folga não gera peça nem ferragem.
 * `ferragensUsadas` evita ids repetidos com as demais ferragens `cx_fer_*` da caixaria.
 */
export function compilarFrentesCompleto(
  cx: Caixaria,
  L: number,
  A: number,
  P: number,
  esp: number,
  ferragensUsadas: Set<string> = new Set<string>(),
): { pecas: Peca[]; ferragens: Ferragem[] } {
  const pecas: Peca[] = [];
  const ferragens: Ferragem[] = [];
  const registro = cx.frentes;
  if (!registro || registro.frentes.length === 0) return { pecas, ferragens };
  const ref: Referencia = { L, A, esp };
  const grade = gradeAfimDaCaixaria(cx, L, A, esp);
  const portas = registro.frentes.filter((f) => f.tipo === 'porta');
  let arvore: ArvoreDaCaixaria | null = null;
  for (const frente of registro.frentes) {
    if (frente.tipo === 'nenhuma') continue;
    const folga = folgaDaFrente(frente, registro);
    const sobreposicao = sobreposicaoDaFrente(frente, registro);
    const r = retanguloEfetivo(frente.area, grade, folga, sobreposicao);
    if (!r) continue;
    const id = limparId(frente.id);
    // Embutida: a frente fica dentro do vão, rente à frente do corpo (y = 0); as demais ficam à frente (y = -esp).
    const y = sobreposicao === 'embutida' ? '0' : '-esp';
    if (frente.tipo === 'porta') {
      compilarPorta(frente, id, r, ref, portas, ferragensUsadas, pecas, ferragens, y);
    } else {
      const n = frente.quantidade ?? GAVETAS_PADRAO;
      const frentesDaGaveta = pecasGavetas(id, frente.area.id, r, ref, n, folga, y);
      pecas.push(...frentesDaGaveta);
      if (frente.caixaGaveta !== undefined && frentesDaGaveta.length > 0) {
        arvore ??= arvoreDaCaixaria(cx, { L, A, P, esp });
        const caixas = compilarCaixasDeGaveta({
          frenteId: id,
          grupo: frente.area.id,
          r,
          n,
          folga,
          embutida: sobreposicao === 'embutida',
          ...(frente.caixaGaveta.alturaMax !== undefined ? { alturaMaxMm: frente.caixaGaveta.alturaMax } : {}),
          arvore,
          ferragensUsadas,
        });
        pecas.push(...caixas.pecas);
        ferragens.push(...caixas.ferragens);
      }
    }
  }
  return { pecas, ferragens };
}

/** Só as peças de frente de `cx` (ver `compilarFrentesCompleto`, que também devolve as ferragens). */
export function compilarFrentes(cx: Caixaria, L: number, A: number, P: number, esp: number): Peca[] {
  return compilarFrentesCompleto(cx, L, A, P, esp).pecas;
}
