import { BUSCA_PENAS } from '../../editor/conferirPenas/busca.ts';
import { t as traduzir, toolLabel, type Lang } from '../../editor/i18n.ts';
import { editor } from '../../editor/controller.ts';
import { ACTIONS, type RibbonCtx } from './actions.ts';
import { txt, type RibbonItem } from './model.ts';
import { TABS } from './tabs.ts';
import { SUPLEMENTOS_TAB } from './tabsSoon.ts';
import { pluginRegistry, runPluginCommand } from '../../plugins/registry.ts';

/** Busca de comandos da faixa (campo de pesquisa do InfoCenter): acha ferramentas e ações que existem e as executa. */
export interface Command {
  id: string;
  label: string;
  /** Aba e painel onde o botão mora, para mostrar ao lado do resultado. */
  where: string;
  run: () => void;
  /** Palavras extras que também levam ao comando (ex.: "QD", "disjuntor"); não aparecem como nome. */
  aliases?: string[];
}

/** Ações cujo comando aceita palavras extras na busca: chave de i18n com as palavras separadas por "|". */
const BUSCA_EXTRA: Record<string, 'm54_busca'> = { pontoQuadro: 'm54_busca' };

function leaves(items: RibbonItem[]): RibbonItem[] {
  return items.flatMap((it) => (it.kind === 'stack' ? leaves(it.items) : it.kind === 'split' ? [it.main, ...leaves(it.menu)] : [it]));
}

export function allCommands(lang: Lang): Command[] {
  // O mesmo id pode aparecer com rótulos diferentes (ex.: a biblioteca hidráulica como "Ralo" e "Caixa d'água");
  // cada rótulo continua achável na busca, sem perder o nome padrão do comando.
  const vistos = new Set<string>();
  const ids = new Set<string>();
  const out: Command[] = [];
  const add = (id: string, label: string, where: string, run: () => void, aliases?: string[]): void => {
    const chave = `${id}\u0000${label}`;
    if (vistos.has(chave)) return;
    vistos.add(chave);
    ids.add(id);
    out.push({ id, label, where, run, ...(aliases ? { aliases } : {}) });
  };
  for (const tab of TABS) {
    for (const panel of tab.panels) {
      const where = `${txt(tab.label, lang)} › ${txt(panel.title, lang)}`;
      for (const it of leaves(panel.items)) {
        if (it.kind === 'tool') {
          const id = `tool:${it.tool}`;
          const label = it.label ? txt(it.label, lang) : toolLabel(it.tool, lang);
          const run = (): void => editor.setTool(it.tool);
          add(id, label, where, run);
          const padrao = toolLabel(it.tool, lang);
          if (it.label && padrao !== label) add(id, padrao, where, run);
        } else if (it.kind === 'action') {
          const id = `act:${it.action}`;
          const def = ACTIONS[it.action];
          const label = txt(it.label ?? def.label, lang);
          const chaveBusca = BUSCA_EXTRA[it.action];
          const extra = it.action === 'lineWeights' ? BUSCA_PENAS[lang] : chaveBusca ? traduzir(lang, chaveBusca) : undefined;
          const aliases = extra?.split('|');
          add(id, label, where, def.run, aliases);
          const padrao = txt(def.label, lang);
          if (it.label && padrao !== label) add(id, padrao, where, def.run, aliases);
        }
      }
    }
  }
  // SUPLEMENTOS (fase J): o gerenciador também se acha pela busca de comandos, não só pelo botão da faixa.
  if (!ids.has('act:pluginManager')) {
    const def = ACTIONS.pluginManager;
    add('act:pluginManager', txt(def.label, lang), txt(SUPLEMENTOS_TAB.label, lang), def.run);
  }
  // SUPLEMENTOS: comandos contribuídos por manifestos (permissão `ui.commands` já conferida pelo registro).
  for (const pc of pluginRegistry.commands()) {
    add(`plug:${pc.qid}`, txt(pc.title, lang), `${txt(SUPLEMENTOS_TAB.label, lang)} › ${pc.pluginName}`, () => runPluginCommand(pc.qid));
  }
  return out;
}

const norm = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Até 8 comandos cujo nome contém o texto (sem acento, sem diferenciar maiúsculas); nomes que começam com ele vêm antes. */
export function searchCommands(q: string, lang: Lang, ctx: RibbonCtx): Command[] {
  const needle = norm(q.trim());
  if (!needle) return [];
  const hits = allCommands(lang).filter((c) => {
    if (!norm(c.label).includes(needle) && !(c.aliases ?? []).some((a) => norm(a).includes(needle))) return false;
    const def = c.id.startsWith('act:') ? ACTIONS[c.id.slice(4) as keyof typeof ACTIONS] : undefined;
    return !def?.disabled?.(ctx);
  });
  hits.sort((a, b) => Number(!norm(a.label).startsWith(needle)) - Number(!norm(b.label).startsWith(needle)));
  return hits.slice(0, 8);
}
