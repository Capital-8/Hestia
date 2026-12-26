import { csvText } from '@hestia/engine';
import type { Grupo } from './agrupar.ts';

/**
 * Ajuste do CSV que o engine gera para as escolhas da tabela na tela. O formato das células continua sendo o do engine:
 * aqui só se tiram colunas e se acrescentam os subtotais de grupo. Sem coluna escondida nem grupo, o texto sai idêntico.
 */

/** Separa o documento (BOM, ";", CRLF) em linhas de células cruas, com as aspas preservadas. */
export function lerCsv(texto: string): string[][] {
  const linhas: string[][] = [];
  let linha: string[] = [];
  let celula = '';
  let aspas = false;
  for (let i = texto.charCodeAt(0) === 0xfeff ? 1 : 0; i < texto.length; i++) {
    const c = texto[i]!;
    if (c === '"') aspas = !aspas;
    if (!aspas && c === ';') {
      linha.push(celula);
      celula = '';
    } else if (!aspas && c === '\r' && texto[i + 1] === '\n') {
      linha.push(celula);
      linhas.push(linha);
      linha = [];
      celula = '';
      i++;
    } else {
      celula += c;
    }
  }
  if (celula !== '' || linha.length > 0) linhas.push([...linha, celula]);
  return linhas;
}

export const escreverCsv = (linhas: readonly string[][]): string => `\uFEFF${linhas.map((c) => c.join(';')).join('\r\n')}\r\n`;

/** Coluna que manda na visibilidade de uma coluna do CSV: "volume#bruto" acompanha "volume". */
const dona = (id: string): string => id.split('#')[0]!;

/** Tira das linhas com a largura do cabeçalho as colunas escondidas; outras linhas (notas do fim) ficam como estão. */
export function filtrarColunas(linhas: readonly string[][], chaves: readonly string[], ocultas: ReadonlySet<string>): string[][] {
  const manter = chaves.map((id) => !ocultas.has(dona(id)));
  if (!manter.includes(true)) return linhas.map((l) => [...l]);
  return linhas.map((l) => (l.length === chaves.length ? l.filter((_, i) => manter[i]) : [...l]));
}

/** Linhas do documento e quais delas são de soma (subtotais e total, que levam o rótulo na primeira coluna). */
interface Documento {
  linhas: string[][];
  somas: number[];
}

/**
 * Documento agrupado: as linhas de cada grupo e, depois delas, o total que o próprio engine calcula para o grupo,
 * rotulado como subtotal; no fim, o total de todas as linhas.
 */
function documentoAgrupado<R>(grupos: readonly Grupo<R>[], gerar: (linhas: R[]) => string, chaves: (linhas: readonly R[]) => readonly string[], rotulo: (titulo: string) => string): Documento {
  const todas = grupos.flatMap((g) => g.linhas);
  const ids = chaves(todas);
  const completo = lerCsv(gerar(todas));
  const linhas = [completo[0]!];
  const somas: number[] = [];
  for (const g of grupos) {
    const parte = lerCsv(gerar([...g.linhas]));
    const idsDaParte = chaves(g.linhas);
    // Coluna que só existe quando há recorte ("volume#bruto"): no grupo sem recorte vale a coluna de origem.
    const alinhar = (l: string[]): string[] =>
      ids.map((id) => {
        const i = idsDaParte.indexOf(id);
        if (i >= 0) return l[i]!;
        return /#(bruto|liquida)$/.test(id) ? l[idsDaParte.indexOf(dona(id))]! : '';
      });
    linhas.push(...parte.slice(1, 1 + g.linhas.length).map(alinhar));
    const subtotal = alinhar(parte[parte.length - 1]!);
    // Grupo sem valor nenhum numa coluna (custo não cadastrado): o subtotal fica vazio, não "0,00".
    const dados = linhas.slice(linhas.length - g.linhas.length);
    for (let i = 1; i < ids.length; i++) if (dados.every((l) => l[i] === '')) subtotal[i] = '';
    subtotal[0] = csvText(rotulo(g.titulo));
    somas.push(linhas.length);
    linhas.push(subtotal);
  }
  somas.push(linhas.length);
  linhas.push(completo[completo.length - 1]!);
  return { linhas, somas };
}

export interface CsvDaTabela<R> {
  linhas: readonly R[];
  /** CSV do engine para um conjunto de linhas (cabeçalho, linhas, total). */
  gerar: (linhas: R[]) => string;
  /** Id de cada coluna do CSV, na ordem (colunas condicionais dependem das linhas). */
  chaves: (linhas: readonly R[]) => readonly string[];
  ocultas: ReadonlySet<string>;
  /** Grupos da tela: o CSV sai na mesma ordem, com um subtotal por grupo. */
  grupos?: readonly Grupo<R>[] | null;
  rotuloSubtotal?: (titulo: string) => string;
}

export function csvDaTabela<R>({ linhas, gerar, chaves, ocultas, grupos, rotuloSubtotal = (t) => t }: CsvDaTabela<R>): string {
  const texto = grupos ? '' : gerar([...linhas]);
  const ids = chaves(linhas);
  const escondeu = ids.some((id) => ocultas.has(dona(id)));
  if (!grupos && !escondeu) return texto;
  let doc: Documento;
  if (grupos) {
    doc = documentoAgrupado(grupos, gerar, chaves, rotuloSubtotal);
  } else {
    const lido = lerCsv(texto);
    doc = { linhas: lido, somas: [lido.map((l) => l.length).lastIndexOf(ids.length)] };
  }
  const filtrado = filtrarColunas(doc.linhas, ids, ocultas);
  // O rótulo da soma mora na primeira coluna: se ela saiu, vai para a primeira célula livre ou para uma linha própria.
  if (ocultas.has(dona(ids[0]!))) {
    for (const i of [...doc.somas].reverse()) {
      if (i <= 0) continue;
      const rotulo = doc.linhas[i]![0]!;
      if (filtrado[i]![0] === '') filtrado[i]![0] = rotulo;
      else filtrado.splice(i, 0, [rotulo]);
    }
  }
  return escreverCsv(filtrado);
}
