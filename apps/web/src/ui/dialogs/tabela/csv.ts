/**
 * Ajuste do CSV que o engine gera para as escolhas da tabela na tela. O formato das células continua sendo o do engine:
 * aqui só se tiram colunas. Sem coluna escondida, o texto sai idêntico.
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

export interface CsvDaTabela<R> {
  linhas: readonly R[];
  /** CSV do engine para um conjunto de linhas (cabeçalho, linhas, total). */
  gerar: (linhas: R[]) => string;
  /** Id de cada coluna do CSV, na ordem (colunas condicionais dependem das linhas). */
  chaves: (linhas: readonly R[]) => readonly string[];
  ocultas: ReadonlySet<string>;
}

export function csvDaTabela<R>({ linhas, gerar, chaves, ocultas }: CsvDaTabela<R>): string {
  const texto = gerar([...linhas]);
  const ids = chaves(linhas);
  if (!ids.some((id) => ocultas.has(dona(id)))) return texto;
  const lido = lerCsv(texto);
  const filtrado = filtrarColunas(lido, ids, ocultas);
  // O rótulo "Total" mora na primeira coluna: se ela saiu, vai para a primeira célula livre ou para uma linha própria.
  if (ocultas.has(dona(ids[0]!))) {
    const total = lido.map((l) => l.length).lastIndexOf(ids.length);
    if (total > 0) {
      const rotulo = lido[total]![0]!;
      if (filtrado[total]![0] === '') filtrado[total]![0] = rotulo;
      else filtrado.splice(total, 0, [rotulo]);
    }
  }
  return escreverCsv(filtrado);
}
