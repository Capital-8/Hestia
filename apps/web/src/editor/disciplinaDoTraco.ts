import { disciplinaDaCategoria, planOf, type Discipline, type GraphicsCategory, type Id, type Project } from '@hestia/model';
import { apresentacoesPorCategoria } from './viewVisibility.ts';
import { planViewIdDe } from './viewIdentity.ts';

/*
 * Disciplina que a rede traçada precisa para não ficar em meio-tom (ficha B9, defeito 5). Na disciplina da vista padrão (Arquitetura)
 * tubos e eletrodutos entram em MEIO-TOM, e meio-tom não se seleciona (`visibilidade.ts`). Decisão do dono: ao ativar Tubo ou Eletroduto
 * numa planta assim, o programa NÃO troca a disciplina; só AVISA (o controlador mostra o aviso na barra de status). A troca fica com o usuário,
 * nas propriedades da vista.
 * 0.2.9 (disciplinas por configuração): a ferramenta só diz a CATEGORIA da rede que desenha (dado abaixo). Quem manda na disciplina e no tom
 * é a configuração do projeto: o remapeamento da categoria (`disciplinaDaCategoria`) e o perfil e as exceções de tom da disciplina da
 * vista (`apresentacoesPorCategoria`, a regra única de tom). Assim vale para qualquer disciplina criada no gerenciador, sem regra por disciplina.
 * Decisão 0063: a disciplina é sempre a da vista; um valor de sessão antigo (`minhaDisciplina`) é ignorado.
 */

/** Categoria gráfica da rede que cada ferramenta de traçado desenha. */
const CATEGORIA_DO_TRACO: Readonly<Record<string, GraphicsCategory>> = { tubo: 'plumbingFixture', duto: 'mechanicalEquipment', eletroduto: 'electricalFixture' };

/**
 * Disciplina que a rede precisaria ter ao ativar a ferramenta `id`, ou null quando nada deve ser avisado (não é ferramenta de rede, a vista não
 * é planta, ou a rede já aparece normal na disciplina da planta). Função pura: não altera estado. `p` serve para ler a disciplina e as
 * exceções de tom da planta, o remapeamento e o perfil das disciplinas. O campo `minhaDisciplina` fica só para chamadores antigos: é ignorado
 * (decisão 0063).
 */
export function disciplinaParaTracar(id: string, st: { minhaDisciplina?: Discipline | null; view: string; levelId: Id; planKind?: string; planViewId?: Id | null }, p: Project): Discipline | null {
  const categoria = CATEGORIA_DO_TRACO[id];
  if (!categoria || st.view !== 'plan') return null;
  const alvo = disciplinaDaCategoria(p, categoria);
  if (alvo === 'geral') return null;
  const plano = planOf(p, st.levelId, planViewIdDe(st));
  const tom = apresentacoesPorCategoria(p, plano.discipline, plano)[categoria]?.tone ?? 'normal';
  return tom === 'normal' ? null : alvo;
}
