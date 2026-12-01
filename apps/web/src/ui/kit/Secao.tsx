import { useState, type ReactElement, type ReactNode } from 'react';
import { safeGet, safeSet } from '../../editor/storage.ts';

export interface SecaoProps {
  titulo: string;
  children: ReactNode;
  /** Permite recolher. Sem `estadoId`, o estado não é lembrado. */
  recolhivel?: boolean;
  /** Começa aberta (padrão). Só vale quando nada foi lembrado. */
  aberta?: boolean;
  /** Chave estável entre idiomas para lembrar aberta/fechada (ex.: `'tipo-parede.camadas'`). */
  estadoId?: string;
  /** Conteúdo à direita do título (botão "Adicionar", contador). */
  acoes?: ReactNode;
}

const chave = (id: string): string => `hestia.secao.${id}`;

/** Seção com título, opcionalmente recolhível, com o estado lembrado no navegador. */
export function Secao({ titulo, children, recolhivel, aberta = true, estadoId, acoes }: SecaoProps): ReactElement {
  const [aberto, setAberto] = useState<boolean>(() => {
    if (!recolhivel || estadoId === undefined) return aberta;
    const salvo = safeGet(chave(estadoId));
    return salvo === null ? aberta : salvo === '1';
  });
  const alternar = (): void => {
    const novo = !aberto;
    setAberto(novo);
    if (estadoId !== undefined) safeSet(chave(estadoId), novo ? '1' : '0');
  };
  return (
    <section className={`kit-secao${recolhivel ? ' recolhivel' : ''}${aberto ? ' aberta' : ''}`}>
      <div className="kit-secao-cab">
        {recolhivel ? (
          <button type="button" className="kit-secao-tit" aria-expanded={aberto} onClick={alternar}>{titulo}</button>
        ) : (
          <h3 className="kit-secao-tit">{titulo}</h3>
        )}
        {acoes ? <div className="kit-secao-acoes">{acoes}</div> : null}
      </div>
      {aberto ? <div className="kit-secao-corpo">{children}</div> : null}
    </section>
  );
}
