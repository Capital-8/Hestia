import { LIMITES, type Eixo, type Familia, type Peca } from './tipos.ts';

/*
 * Fechamento (ficha E1/E2): o comando “Fechar” acrescenta à família painéis da PRÓPRIA família que cobrem as laterais expostas,
 * o topo e o rodapé corrido. Nunca roda sozinho: é um comando explícito do usuário. Não altera a caixaria nem as demais peças.
 * A lateral duplicada de dois módulos encostados permanece nas listas (nenhuma peça é removida pelo fechamento).
 *
 * E2: origem e tamanho são FÓRMULAS em L, A, P e `esp` (a medida final é a única fonte), nunca números fixos. Assim, ao mudar
 * a medida final, o fechamento acompanha sem reaplicar o comando.
 */

export type LadoFechamento = 'esquerda' | 'direita' | 'topo' | 'rodape';
const LADOS: readonly LadoFechamento[] = ['esquerda', 'direita', 'topo', 'rodape'];

export interface PainelFechamento {
  id: string;
  lado: LadoFechamento;
  espessura: number;
}

export interface GeometriaFechamento {
  origem: [string, string, string];
  tamanho: [string, string];
  eixo: Eixo;
}

const idDoLado = (lado: LadoFechamento): string => `fech_${lado}`;

/**
 * Geometria de um painel de fechamento, em fórmulas (L, A, P, esp). Face externa esquerda em x = 0; a direita termina em L;
 * o topo termina em A; o rodapé é de fundo (z de 0 até `esp`), sem descontar pés ou sapata: para caixa com pés, a altura do
 * rodapé segue a zRodape da caixaria e não é tratada aqui.
 */
export function painelDeFechamento(lado: LadoFechamento): GeometriaFechamento {
  switch (lado) {
    case 'esquerda':
      return { eixo: 'x', origem: ['0', '0', '0'], tamanho: ['P', 'A'] };
    case 'direita':
      return { eixo: 'x', origem: ['L - esp', '0', '0'], tamanho: ['P', 'A'] };
    case 'topo':
      return { eixo: 'z', origem: ['0', '0', 'A - esp'], tamanho: ['L', 'P'] };
    case 'rodape':
      return { eixo: 'z', origem: ['0', '0', '0'], tamanho: ['L', 'P'] };
  }
}

/** Peça completa do fechamento (papel `painel`, material `corpo`, espessura pelo parâmetro `esp`). */
export function painelDeFechamentoComo(id: string, lado: LadoFechamento): Peca {
  const g = painelDeFechamento(lado);
  return { id, nome: `Fechamento ${lado}`, papel: 'painel', eixo: g.eixo, origem: g.origem, tamanho: g.tamanho, espessura: 'esp', material: 'corpo' };
}

function validarLados(lados: readonly string[]): string | null {
  if (!Array.isArray(lados) || lados.length === 0) return 'escolha pelo menos um lado';
  if (lados.some((l) => !LADOS.includes(l as LadoFechamento))) return 'lado de fechamento inválido';
  if (new Set(lados).size !== lados.length) return 'lado de fechamento repetido';
  return null;
}

/**
 * Acrescenta os painéis `fech_<lado>` da família. Repetir o comando não duplica: as peças de mesmo id são substituídas.
 * Erros (família intacta): lados vazios, inválidos, repetidos ou limite de peças.
 */
export function fecharFamilia(f: Familia, lados: LadoFechamento[]): string | null {
  const erro = validarLados(lados);
  if (erro !== null) return erro;
  if (!Array.isArray(f.pecas)) return 'a família não tem lista de peças';
  const ids = new Set(lados.map(idDoLado));
  const mantidas = f.pecas.filter((p) => !ids.has(p.id));
  if (mantidas.length + lados.length > LIMITES.pecas) return `limite de ${LIMITES.pecas} peças atingido`;
  const novas = lados.map((l) => painelDeFechamentoComo(idDoLado(l), l));
  f.pecas.splice(0, f.pecas.length, ...mantidas, ...novas);
  return null;
}

/** Remove os painéis `fech_<lado>` dos lados indicados. Não mexe nas demais peças. */
export function desfecharFamilia(f: Familia, lados: LadoFechamento[]): string | null {
  const erro = validarLados(lados);
  if (erro !== null) return erro;
  if (!Array.isArray(f.pecas)) return 'a família não tem lista de peças';
  const ids = new Set(lados.map(idDoLado));
  const mantidas = f.pecas.filter((p) => !ids.has(p.id));
  f.pecas.splice(0, f.pecas.length, ...mantidas);
  return null;
}
