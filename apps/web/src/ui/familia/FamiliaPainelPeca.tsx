import {
  compilar,
  desvincularPecaCaixaria,
  escreverCampo,
  lerCampo,
  revincularPecaCaixaria,
  type CampoPeca,
  type PapelPeca,
  type Peca,
} from '@hestia/model';
import type { ReactElement, ReactNode } from 'react';
import { useT } from '../../editor/i18n.ts';
import type { SecaoPainel } from './camadas.ts';
import { FamiliaCaixariaPecaCtrl } from './FamiliaCaixariaPecaCtrl.tsx';
import { FamiliaFabricacao } from './FamiliaFabricacao.tsx';
import { FamiliaPecaAcoes } from './FamiliaPecaAcoes.tsx';
import { FamiliaPecaArranjo } from './FamiliaPecaArranjo.tsx';
import { FamiliaPecaMedidas } from './FamiliaPecaMedidas.tsx';
import { FamiliaPromover } from './FamiliaPromover.tsx';
import { FamiliaUsinagens } from './FamiliaUsinagens.tsx';
import { PAPEIS, rotuloDoPapel } from './familiaPeca.ts';
import { executarPeca } from './familiaPecaAviso.ts';
import { useFamilia, useResolucao } from './familiaStore.ts';

/*
 * Painel da PEÇA selecionada (contexto "Peça" do painel contextual). O Básico traz nome, medidas, fabricação (material e
 * fita) e ações; o Avançado traz usinagens, o vínculo com a caixaria, a identidade (papel e eixo) e os campos com fórmula.
 */

function Campo({ peca, campo, rotulo, promover = false }: { peca: Peca; campo: CampoPeca; rotulo: string; promover?: boolean }): ReactElement {
  const texto = lerCampo(peca, campo) ?? '';
  const opcional = campo === 'repetir' || campo === 'quando';
  const compilada = opcional && texto === '' ? null : compilar(texto);
  const erro = compilada !== null && 'erro' in compilada ? compilada.erro.message : undefined;
  const id = `pc-${peca.id}-${campo}`;
  const entrada = (
    <input
      id={id}
      className={`fam-f mono${erro !== undefined ? ' bad' : ''}`}
      value={texto}
      onChange={(e) => executarPeca(`Editar ${rotulo}`, (f) => {
        const erroEscrita = escreverCampo(f, peca.id, campo, e.target.value);
        if (erroEscrita !== null) return erroEscrita;
        if (f.caixaria && peca.id.startsWith('cx_')) {
          desvincularPecaCaixaria(f, peca.id);
        }
        return null;
      })}
      aria-invalid={erro !== undefined ? true : undefined}
    />
  );
  return (
    <>
      <div className="fam-row"><label htmlFor={id}>{rotulo}</label>
        {promover
          ? <div className="fam-campo-promover">{entrada}<FamiliaPromover peca={peca} campo={campo} rotulo={rotulo} /></div>
          : entrada}
      </div>
      {erro !== undefined && <div className="fam-msg erro">{erro}</div>}
    </>
  );
}

const Linha = ({ rotulo, valor }: { rotulo: string; valor: ReactNode }): ReactElement => (
  <div className="fam-row ro"><label>{rotulo}</label><div className="fam-v">{valor}</div></div>
);

export function PainelPeca({ peca: p, secoes }: { peca: Peca; secoes: readonly SecaoPainel[] }): ReactElement {
  const { t } = useT();
  const familia = useFamilia((s) => s.historico.atual);
  const selecionarPeca = useFamilia((s) => s.selecionarPeca);
  const res = useResolucao();
  const pecaDesvinculada = familia.caixaria?.pecasDesvinculadas?.includes(p.id) ?? false;

  const renomear = (nome: string): void => {
    executarPeca('Renomear peça', (f) => {
      const peca = f.pecas.find((x) => x.id === p.id);
      if (peca === undefined) return `peça “${p.id}” não existe`;
      peca.nome = nome;
      return null;
    });
  };
  const trocarPapel = (papel: PapelPeca): void => {
    executarPeca('Alterar papel', (f) => {
      const peca = f.pecas.find((x) => x.id === p.id);
      if (peca === undefined) return `peça “${p.id}” não existe`;
      peca.papel = papel;
      return null;
    });
  };

  return (
    <>
      {secoes.map((id) => {
        switch (id) {
          case 'peca_voltar':
            return (
              <div key={id} className="fam-cx-voltar-bar">
                <button type="button" className="fam-bt" onClick={() => selecionarPeca(null)}>{t('famc_voltar_movel')}</button>
                <span className="fam-cx-voltar-nome">{p.nome}</span>
              </div>
            );
          case 'peca_controles':
            return <FamiliaCaixariaPecaCtrl key={id} familia={familia} peca={p} />;
          case 'peca_nome':
            return (
              <div key={id} className="fam-grp"><div className="fam-gh">{t('famf_peca_nome')}</div>
                <div className="fam-row"><label htmlFor={`pc-${p.id}-nome`}>{t('famc_prop_peca_nome')}</label>
                  <input id={`pc-${p.id}-nome`} className="fam-f" value={p.nome} onChange={(e) => renomear(e.target.value)} />
                </div>
              </div>
            );
          case 'peca_medidas':
            return <FamiliaPecaMedidas key={id} familia={familia} peca={p} resolvidas={res.pecas} />;
          case 'peca_fabricacao':
            return <FamiliaFabricacao key={id} peca={p} />;
          case 'peca_acoes':
            return <div key={id} className="fam-grp"><div className="fam-gh">{t('famc_prop_acoes')}</div><FamiliaPecaAcoes /></div>;
          case 'peca_arranjo':
            return <div key={id} className="fam-grp"><div className="fam-gh">{t('famc_prop_arranjo')}</div><FamiliaPecaArranjo peca={p} /></div>;
          case 'peca_usinagens':
            return <FamiliaUsinagens key={id} peca={p} />;
          case 'peca_vinculo':
            return !pecaDesvinculada ? null : (
              <div key={id} className="fam-cx-desvinc" role="status">
                <span>{t('famc_prop_vinculo')}</span>
                <button
                  type="button"
                  className="fam-bt"
                  onClick={() => executarPeca('Re-vincular peça à caixaria', (f) => {
                    revincularPecaCaixaria(f, p.id);
                    return null;
                  })}
                >
                  {t('famc_prop_revincular')}
                </button>
              </div>
            );
          case 'peca_identidade':
            return (
              <div key={id} className="fam-grp"><div className="fam-gh">{t('famc_prop_identidade')}</div>
                <div className="fam-row"><label htmlFor={`pc-${p.id}-papel`}>Papel</label>
                  <select id={`pc-${p.id}-papel`} className="fam-f" value={p.papel} onChange={(e) => trocarPapel(e.target.value as PapelPeca)}>
                    {PAPEIS.map((papel) => <option key={papel} value={papel}>{rotuloDoPapel(papel)}</option>)}
                  </select>
                </div>
                <Linha rotulo="Eixo da espessura" valor={p.eixo.toUpperCase()} />
              </div>
            );
          case 'peca_formulas':
            return (
              <div key={id}>
                <div className="fam-grp"><div className="fam-gh"><span className="fam-sig">Σ</span> Origem (canto mínimo)</div>
                  <Campo peca={p} campo="origem0" rotulo="Origem X" promover />
                  <Campo peca={p} campo="origem1" rotulo="Origem Y" promover />
                  <Campo peca={p} campo="origem2" rotulo="Origem Z" promover />
                </div>
                <div className="fam-grp"><div className="fam-gh"><span className="fam-sig">Σ</span> Tamanho</div>
                  <Campo peca={p} campo="tamanho0" rotulo="Tamanho a" promover />
                  <Campo peca={p} campo="tamanho1" rotulo="Tamanho b" promover />
                  <Campo peca={p} campo="espessura" rotulo="Espessura" promover />
                </div>
                <div className="fam-grp"><div className="fam-gh"><span className="fam-sig">Σ</span> Repetição e condição</div>
                  <Campo peca={p} campo="repetir" rotulo="Repetir (n)" />
                  <Campo peca={p} campo="quando" rotulo="Existe se" />
                </div>
              </div>
            );
          default:
            return null;
        }
      })}
    </>
  );
}
