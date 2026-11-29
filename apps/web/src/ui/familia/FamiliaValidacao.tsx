import { diagnosticoDeGeometria, type ProblemaGeometria } from '@hestia/engine';
import { validarFamilia } from '@hestia/model';
import type { ReactElement } from 'react';
import { useT, type Dict } from '../../editor/i18n.ts';
import { useFamilia, useResolucao } from './familiaStore.ts';

/** Validação do editor: problemas estruturais da família e erros da resolução corrente. */

interface Aviso {
  nivel: 'erro' | 'aviso';
  texto: string;
}

const MAXIMO = 6;

/** Texto de um alerta de geometria: peça fora do móvel, ou duas peças que se atravessam. */
function textoDoAlerta(p: ProblemaGeometria, nomes: Record<string, string>, t: (k: keyof Dict, a?: Record<string, string | number>) => string): string {
  const nome = (id: string): string => nomes[id] ?? id;
  if (p.tipo === 'fora_do_contorno') return t('famf_alerta_fora', { nome: nome(p.ids[0]!), mm: p.mm });
  return t('famf_alerta_atravessa', { a: nome(p.ids[0]!), b: nome(p.ids[1]!), mm: p.mm });
}

export function Validacao(): ReactElement {
  const { t } = useT();
  const familia = useFamilia((s) => s.historico.atual);
  const resolucao = useResolucao();
  const geometria = diagnosticoDeGeometria(resolucao.pecas, resolucao.env);
  const avisos: Aviso[] = [
    ...geometria.problemas.map((p): Aviso => ({ nivel: 'aviso', texto: textoDoAlerta(p, geometria.nomes, t) })),
    ...validarFamilia(familia).map((p) => ({ nivel: p.nivel, texto: `${p.onde}: ${p.mensagem}` })),
    ...resolucao.erros.map((e) => ({ nivel: 'erro' as const, texto: `${e.onde}: ${e.mensagem}` })),
  ];
  const mostrar = avisos.slice(0, MAXIMO);
  const restantes = avisos.length - mostrar.length;
  return (
    <div className="fam-grp"><div className="fam-gh">Validação</div>
      {avisos.length === 0
        ? <div className="fam-msg">Sem problemas: {resolucao.pecas.length} peças</div>
        : mostrar.map((a, i) => <div key={i} className={`fam-msg${a.nivel === 'erro' ? ' erro' : ' aviso'}`}>{a.texto}</div>)}
      {restantes > 0 && <div className="fam-msg">+{restantes} …</div>}
    </div>
  );
}
