import { FITA_CAIXARIA, addAfim, afim, avaliarAfim, formatarAfim, idUnico, limparId, scaleAfim, subAfim, type Afim } from './caixariaAfim.ts';
import { retanguloDaArea } from './frentesGrade.ts';
import {
  LIMITE_DOBRADICAS_2,
  LIMITE_DOBRADICAS_3,
  gradeAfimDaCaixaria,
  tipoDeDobradica,
  type FrenteModulo,
} from './frentesModulo.ts';
import type { Ferragem, Peca } from './tipos.ts';
import type { Caixaria } from './tiposCaixaria.ts';

/*
 * Compilação das FRENTES do módulo (B2 e C): cada `FrenteModulo` de tipo 'porta' ou 'gavetas' vira peças de frente dentro
 * do retângulo da sua área (grade de `gradeAfimDaCaixaria`). Frente sobreposta: y = -esp, à frente do corpo.
 * Área inválida ou tipo 'nenhuma' não gera peça (a validação fica em `definirFrente`).
 * As posições e os tamanhos são FÓRMULAS (texto) em L, A e esp: acompanham a medida final e o valor do parâmetro.
 *
 * Porta de folha única: uma peça `cx_frente_<id>`, folga de 2 mm em volta; a dobradiça fica no lado `abre`.
 * Porta de giro duplo (`folhas` 2): duas peças `cx_frente_<id>_1` e `_2`, metade da largura útil menos 1 mm no centro.
 * Porta de correr: `folhas` peças `cx_frente_<id>_<k>` em planos alternados (y = -esp e y = -2·esp), todas DENTRO da luz
 * útil U (área − 2 folgas). Cada folha tem F = (U + (N − 1) × 15) / N; passo entre origens = F − 15; a última termina em U.
 * Gavetas: `quantidade` peças `cx_frente_<id>_<k>` (padrão 3), folga de 3 mm entre frentes e nas bordas.
 * Ferragens das portas (`cx_fer_*`): dobradiça por folha (tipo pela vizinhança e quantidade pela altura), puxador por
 * folha e kit de correr. Gavetas não têm ferragem. Sem `cx.frentes`, nada é gerado e a família não muda.
 * P não entra: as frentes ficam no plano y = -esp e a grade só tem divisórias em x e z.
 */

const FOLGA_PORTA = 2;
const FOLGA_GAVETA = 3;
const GAVETAS_PADRAO = 3;
/** Folga central entre as duas folhas do giro duplo (mm). */
const FOLGA_CENTRAL_GIRO = 1;
/** Sobreposição (mm) entre folhas de correr vizinhas: é o trilho onde elas correm. */
const SOBREPOSICAO_CORRER = 15;

const FITA4 = { n: FITA_CAIXARIA, s: FITA_CAIXARIA, l: FITA_CAIXARIA, o: FITA_CAIXARIA };

/** Retângulo de uma área em fórmulas: `x0`, `x1` em L; `z0`, `z1` em A. */
interface RetanguloAfim {
  x0: Afim;
  x1: Afim;
  z0: Afim;
  z1: Afim;
}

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

/** Porta de giro (uma ou duas folhas) ou de correr. Peças e ferragens só saem se a área tem espaço para as folgas. */
function compilarPorta(
  frente: FrenteModulo,
  id: string,
  r: RetanguloAfim,
  ref: Referencia,
  portas: readonly FrenteModulo[],
  ferragensUsadas: Set<string>,
  pecas: Peca[],
  ferragens: Ferragem[],
): void {
  const grupo = frente.area.id;
  const x0 = addAfim(r.x0, afim(0, 0, FOLGA_PORTA));
  const z0 = addAfim(r.z0, afim(0, 0, FOLGA_PORTA));
  const util = subAfim(subAfim(r.x1, r.x0), afim(0, 0, 2 * FOLGA_PORTA));
  const altura = subAfim(subAfim(r.z1, r.z0), afim(0, 0, 2 * FOLGA_PORTA));
  if (!positivo(util, 'L', ref) || !positivo(altura, 'A', ref)) return;
  const zTexto = texto(z0, 'A');
  const hTexto = texto(altura, 'A');
  const folhas = frente.folhas ?? 1;

  if (frente.correr === true) {
    const folha = scaleAfim(addAfim(util, afim(0, 0, (folhas - 1) * SOBREPOSICAO_CORRER)), 1 / folhas);
    const passo = subAfim(folha, afim(0, 0, SOBREPOSICAO_CORRER));
    const w = texto(folha, 'L');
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

  // Giro: folha única (dobradiça em `abre`) ou dupla (uma folha de cada lado, dobradiças nas bordas externas).
  const meia = scaleAfim(subAfim(util, afim(0, 0, FOLGA_CENTRAL_GIRO)), 0.5);
  const folhasGiro: { sufixo: string; nome: string; x: Afim; w: Afim; lado: Lado }[] =
    folhas === 2
      ? [
          { sufixo: '_1', nome: 'Porta esquerda', x: x0, w: meia, lado: 'esquerda' },
          { sufixo: '_2', nome: 'Porta direita', x: addAfim(x0, addAfim(meia, afim(0, 0, FOLGA_CENTRAL_GIRO))), w: meia, lado: 'direita' },
        ]
      : [{ sufixo: '', nome: 'Porta', x: x0, w: util, lado: frente.abre === 'direita' ? 'direita' : 'esquerda' }];

  for (const f of folhasGiro) {
    pecas.push(
      pecaDeFrente({
        id: `cx_frente_${id}${f.sufixo}`,
        nome: f.nome,
        papel: 'porta',
        grupo,
        x: texto(f.x, 'L'),
        y: '-esp',
        z: zTexto,
        w: texto(f.w, 'L'),
        h: hTexto,
        veio: 'b',
      }),
    );
    const vizinhos = vizinhancaDaFolha(portas, frente, f.lado);
    const tipo = tipoDeDobradica(vizinhos.mesmo, vizinhos.oposta);
    ferragens.push(
      novaFerragem(`cx_fer_dobradica_frente_${id}${f.sufixo}`, `Dobradiça ${tipo}`, formulaDobradicas(hTexto), ferragensUsadas),
    );
  }
  ferragens.push(novaFerragem(`cx_fer_puxador_frente_${id}`, 'Puxador', String(folhas), ferragensUsadas));
}

function pecasGavetas(id: string, grupo: string, r: RetanguloAfim, ref: Referencia, n: number): Peca[] {
  const largura = subAfim(subAfim(r.x1, r.x0), afim(0, 0, 2 * FOLGA_GAVETA));
  // Altura de cada gaveta: (espaço da área − (n + 1) folgas) / n. Em fórmula, para acompanhar A e L.
  const espaco = subAfim(subAfim(r.z1, r.z0), afim(0, 0, (n + 1) * FOLGA_GAVETA));
  if (!positivo(largura, 'L', ref) || !positivo(espaco, 'A', ref)) return [];
  const altura = `(${texto(espaco, 'A')}) / ${n}`;
  const passo = `(${entreParenteses(altura)} + ${FOLGA_GAVETA})`;
  const primeira = addAfim(r.z0, afim(0, 0, FOLGA_GAVETA));
  const pecas: Peca[] = [];
  for (let k = 1; k <= n; k++) {
    const z = k === 1 ? texto(primeira, 'A') : `${texto(primeira, 'A')} + ${k - 1} * ${passo}`;
    pecas.push(
      pecaDeFrente({
        id: `cx_frente_${id}_${k}`,
        nome: `Frente de gaveta ${k}`,
        papel: 'frente_gaveta',
        grupo,
        x: texto(addAfim(r.x0, afim(0, 0, FOLGA_GAVETA)), 'L'),
        y: '-esp',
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
 * grade da caixa e o retângulo da sua área, em fórmulas. `L`, `A` e `esp` também dão a referência para a ordem da grade
 * (ver `gradeAfimDaCaixaria`); área fora da grade ou sem espaço para a folga não gera peça nem ferragem.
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
  void P; // Frentes não dependem da profundidade (ver o comentário do módulo).
  const pecas: Peca[] = [];
  const ferragens: Ferragem[] = [];
  const registro = cx.frentes;
  if (!registro || registro.frentes.length === 0) return { pecas, ferragens };
  const ref: Referencia = { L, A, esp };
  const grade = gradeAfimDaCaixaria(cx, L, A, esp);
  const portas = registro.frentes.filter((f) => f.tipo === 'porta');
  for (const frente of registro.frentes) {
    if (frente.tipo === 'nenhuma') continue;
    const r = retanguloDaArea(frente.area, grade);
    if (!r) continue;
    const id = limparId(frente.id);
    if (frente.tipo === 'porta') {
      compilarPorta(frente, id, r, ref, portas, ferragensUsadas, pecas, ferragens);
    } else {
      pecas.push(...pecasGavetas(id, frente.area.id, r, ref, frente.quantidade ?? GAVETAS_PADRAO));
    }
  }
  return { pecas, ferragens };
}

/** Só as peças de frente de `cx` (ver `compilarFrentesCompleto`, que também devolve as ferragens). */
export function compilarFrentes(cx: Caixaria, L: number, A: number, P: number, esp: number): Peca[] {
  return compilarFrentesCompleto(cx, L, A, P, esp).pecas;
}
