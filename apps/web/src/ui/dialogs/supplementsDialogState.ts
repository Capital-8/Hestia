export type AbaSuplementos = 'installed' | 'catalog';

/** Subtítulo do cabeçalho conforme a aba aberta. */
export function subtituloDaAba(aba: AbaSuplementos, t: (k: 'sup_sub' | 'sup_sub_catalog') => string): string {
  return t(aba === 'catalog' ? 'sup_sub_catalog' : 'sup_sub');
}

/** Estado da faixa de status e da revisão no gerenciador: conceder/ativar/fechar a revisão também limpa a faixa. */
export interface RevisaoMgr {
  id: string;
  warnings: Array<'unsigned' | 'folder' | 'replace' | 'community'>;
  readme?: string;
}

export interface AvisoMgr {
  msg: string | null;
  rev: RevisaoMgr | null;
}

export const AVISO_MGR_INICIAL: AvisoMgr = { msg: null, rev: null };

export type AcaoAvisoMgr =
  | { tipo: 'mensagem'; msg: string }
  | { tipo: 'revisar'; rev: RevisaoMgr }
  | { tipo: 'conceder' }
  | { tipo: 'fechar-revisao' };

export function reduzirAvisoMgr(estado: AvisoMgr, acao: AcaoAvisoMgr): AvisoMgr {
  switch (acao.tipo) {
    case 'mensagem':
      return { ...estado, msg: acao.msg };
    case 'revisar':
      return { ...estado, rev: acao.rev };
    case 'conceder':
      return { msg: null, rev: null };
    case 'fechar-revisao':
      return { msg: null, rev: null };
  }
}
