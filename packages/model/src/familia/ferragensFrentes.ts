import { definirFrente, gradeDaCaixaria, type FrenteModulo, type MedidasFrentes } from './frentesModulo.ts';
import { motivoDistanciaPuxador, motivoIdFerragem, motivoSentidoPuxador, type EscolhaFerragensMoveis } from './ferragensMoveis.ts';
import type { Caixaria } from './tiposCaixaria.ts';

/*
 * Ferragens POR REGIÃO da fachada (E10): escolher puxador, dobradiça, corrediça, sentido e distância de uma frente
 * (porta ou gaveta), com sobrescrita do padrão do móvel. `limpar` devolve um campo ao padrão do móvel.
 * A frente é regravada pelo `definirFrente` de sempre (mesma validação de área, um passo de desfazer por chamada).
 */

/** Campos de ferragem que `ajustarFerragensDaFrente` aceita gravar ou limpar. */
export type CampoFerragemFrente = keyof EscolhaFerragensMoveis;

const CAMPOS_FERRAGEM: readonly CampoFerragemFrente[] = ['puxador', 'dobradica', 'corredica', 'puxadorSentido', 'puxadorDistancia'];

function motivoCampos(escolha: EscolhaFerragensMoveis): string | null {
  return motivoIdFerragem(escolha.puxador, 'puxador')
    ?? motivoIdFerragem(escolha.dobradica, 'dobradiça')
    ?? motivoIdFerragem(escolha.corredica, 'corrediça')
    ?? motivoSentidoPuxador(escolha.puxadorSentido)
    ?? motivoDistanciaPuxador(escolha.puxadorDistancia);
}

/**
 * Ajusta as ferragens de uma frente da fachada (porta ou gavetas). Campos ausentes em `escolha` ficam como estão;
 * `limpar` devolve o campo ao padrão do móvel. Recusa frente inexistente, área 'nenhuma' e valores inválidos.
 * Em erro, a caixa não muda.
 */
export function ajustarFerragensDaFrente(
  cx: Caixaria,
  frenteId: string,
  escolha: EscolhaFerragensMoveis,
  medidas: MedidasFrentes,
  limpar: readonly CampoFerragemFrente[] = [],
): string | null {
  const atual = cx.frentes?.frentes.find((f) => f.id === frenteId);
  if (atual === undefined) return 'frente não existe';
  if (atual.tipo === 'nenhuma') return 'a parte não tem porta nem gaveta';
  const motivo = motivoCampos(escolha);
  if (motivo !== null) return motivo;
  for (const campo of limpar) if (!CAMPOS_FERRAGEM.includes(campo)) return `campo de ferragem inválido: ${String(campo)}`;

  const novo: FrenteModulo = structuredClone(atual);
  for (const campo of limpar) delete novo[campo];
  for (const campo of CAMPOS_FERRAGEM) if (escolha[campo] !== undefined) (novo as unknown as Record<string, unknown>)[campo] = escolha[campo];

  const esp = medidas.esp ?? 18;
  const grade = gradeDaCaixaria(cx, medidas.L, medidas.A, 0, esp);
  return definirFrente(cx, novo, grade.xs.length - 1, grade.zs.length - 1);
}
