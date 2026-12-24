import { conflitosDaEsquadria, isOpening, type Project, type TipoConflito, type ValidationIssue } from '@hestia/model';
import { t as tr, type Lang } from './i18nMessages.ts';
import { criarRotulos } from './rotuloPeca.ts';

/**
 * Avisos de conflito em planta das esquadrias (`conflitosDaEsquadria`, do modelo). Nunca bloqueiam a inserção: a
 * esquadria continua no projeto e o painel de Avisos mostra o que precisa mudar. Uma linha por conflito (a folha de
 * correr sem espaço dá uma só por abertura), com os envolvidos em `ids` para o "Ir para".
 */
const CHAVE: Record<TipoConflito, Parameters<typeof tr>[1]> = {
  'vao-fora-da-parede': 'egb_issue_opening_conflict_outside',
  'vao-invade-parede': 'egb_issue_opening_conflict_intrude',
  'giro-bate-parede': 'egb_issue_opening_conflict_swing_wall',
  'giro-bate-esquadria': 'egb_issue_opening_conflict_swing_opening',
  'correr-sem-espaco': 'egb_issue_opening_conflict_slide',
};

export function openingConflitoIssues(p: Project, lang: Lang = 'pt'): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  let rotulos: ReturnType<typeof criarRotulos> | undefined;
  for (const o of Object.values(p.elements)) {
    if (!isOpening(o)) continue;
    const conflitos = conflitosDaEsquadria(p, o.id);
    const deCorrer = conflitos.filter((c) => c.tipo === 'correr-sem-espaco');
    for (const c of conflitos) {
      if (c.tipo === 'correr-sem-espaco' && c !== deCorrer[0]) continue;
      rotulos ??= criarRotulos(p);
      const elemento = c.elementoId ?? o.hostId;
      const parede = rotulos.parede(elemento);
      const pilar = rotulos.pilar(elemento);
      let chave = CHAVE[c.tipo];
      let nome = parede ?? rotulos.abertura(elemento);
      if (c.tipo === 'correr-sem-espaco') {
        if (parede) nome = tr(lang, 'egb_peca_parede', { lugar: parede });
        else if (pilar) nome = tr(lang, 'egb_peca_pilar', { lugar: pilar });
      } else if (pilar) {
        chave = 'egb_issue_opening_conflict_swing_column';
        nome = pilar;
      }
      const envolvidos = (c.tipo === 'correr-sem-espaco' ? deCorrer : [c]).flatMap((x) => (x.elementoId ? [x.elementoId] : []));
      out.push({
        severity: 'warning',
        code: `conflito-${c.tipo}`,
        message: tr(lang, chave, { id: rotulos.abertura(o.id), elemento: nome }),
        elementId: o.id,
        ...(envolvidos.length ? { ids: [o.id, ...envolvidos] } : {}),
      });
    }
  }
  return out;
}
