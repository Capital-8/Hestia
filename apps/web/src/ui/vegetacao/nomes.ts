import { useI18n } from '../../editor/i18n.ts';
import { NOMES_VEGETACAO_NOVAS } from './nomesNovas.ts';

/**
 * Nomes populares das espécies do catálogo de vegetação. Nome popular de planta é local e igual em todos os idiomas da
 * interface (como no desenho de paisagismo); o nome científico vem do catálogo. Espécie nova sem entrada aqui mostra o id
 * legível, e o teste de cobertura avisa.
 */
export const NOMES_VEGETACAO: Readonly<Record<string, string>> = {
  ipe_amarelo: 'Ipê-amarelo',
  ipe_roxo: 'Ipê-roxo',
  jabuticabeira: 'Jabuticabeira',
  oiti: 'Oiti',
  quaresmeira: 'Quaresmeira',
  palmeira_imperial: 'Palmeira-imperial',
  jeriva: 'Jerivá',
  areca_bambu: 'Areca-bambu',
  tamareira_fenix: 'Tamareira-fênix',
  buxinho: 'Buxinho',
  ixora: 'Ixora',
  clusia: 'Clúsia',
  dracena: 'Dracena',
  grama_amendoim: 'Grama-amendoim',
  lambari: 'Lambari',
  barba_de_serpente: 'Barba-de-serpente',
  costela_de_adao: 'Costela-de-adão',
  samambaia: 'Samambaia',
  espada_de_sao_jorge: 'Espada-de-são-jorge',
};

/** Nome popular da espécie, ou o id com a primeira letra maiúscula e sem sublinhados. */
export function nomeDaEspecie(id: string): string {
  const n = NOMES_VEGETACAO[id] ?? NOMES_VEGETACAO_NOVAS[id]?.[useI18n.getState().lang];
  if (n) return n;
  const s = id.replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}
