//! Casos do topo variável da parede cortina: grade, travessas, montantes, peça de borda e painéis sob o topo.

use crate::cortina_pecas::testes::*;
use crate::cortina_pecas::{resolver, Geom};
use crate::cortina_perfil::{clip_mullion_top, clip_region_under_profile, perfil_da_cortina};
use crate::cortina_tipos::*;
use crate::cortina_topo::encaixar_quebras;
use crate::esquema::LIMITE;
use crate::secoes_cortina::{CelulaSobrescritaLinha, PerfilTopoLinha, SegmentoRemovidoLinha};

pub(crate) type Pol = Vec<[f64; 2]>;

pub(crate) fn lados(p: &Pol) -> impl Iterator<Item = ([f64; 2], [f64; 2])> + '_ {
    (0..p.len()).map(|k| (p[k], p[(k + 1) % p.len()]))
}

pub(crate) fn cruz(o: [f64; 2], a: [f64; 2], b: [f64; 2]) -> f64 {
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
}

/// Distância do ponto ao segmento.
fn distancia(p: [f64; 2], a: [f64; 2], b: [f64; 2]) -> f64 {
    let d = [b[0] - a[0], b[1] - a[1]];
    let n = d[0] * d[0] + d[1] * d[1];
    let t = if n > 0.0 { (((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / n).clamp(0.0, 1.0) } else { 0.0 };
    (p[0] - a[0] - t * d[0]).hypot(p[1] - a[1] - t * d[1])
}

/// Simples: sem lados não vizinhos que se cruzem ou se encostem, e sem ida e volta sobre o mesmo lado.
pub(crate) fn simples(p: &Pol) -> bool {
    let n = p.len();
    if n < 3 {
        return false;
    }
    for i in 0..n {
        let (a, b, c) = (p[i], p[(i + 1) % n], p[(i + 2) % n]);
        if distancia(c, a, b) < 1e-9 || distancia(a, b, c) < 1e-9 {
            return false;
        }
        for j in i + 2..n {
            if i == 0 && j == n - 1 {
                continue;
            }
            let (e, f) = (p[j], p[(j + 1) % n]);
            let cruza = cruz(a, b, e) * cruz(a, b, f) < 0.0 && cruz(e, f, a) * cruz(e, f, b) < 0.0;
            if cruza || [distancia(a, e, f), distancia(b, e, f), distancia(e, a, b), distancia(f, a, b)].iter().any(|&d| d < 1e-9) {
                return false;
            }
        }
    }
    true
}

/// Grade U em 2 (linha em 2 m) e travessas em 1 e 2 m, numa cortina de 4 m × 3 m.
fn espec() -> Espec {
    Espec::novo(EixoEfetivo::numero(2), EixoEfetivo::manual(&[1.0, 2.0], ANCORA_INICIO))
}

fn cena(e: &Espec, pts: &[(f64, f64)]) -> crate::cena::Cena {
    let mut c = cena_simples(e, 4.0, 3.0);
    for (k, &(t, h)) in pts.iter().enumerate() {
        c.cortina.perfis_topo.insert((k + 1) as u32, PerfilTopoLinha { cortina: 1, ordem: k as u32, t, h });
    }
    c
}

fn geom(c: &crate::cena::Cena) -> Geom {
    resolver(c, 0).expect("resolver").remove(0).g.expect("geom")
}

fn perto(a: f64, b: f64) {
    assert!((a - b).abs() < 1e-5, "{a} != {b}");
}

fn tem(p: &[[f64; 2]], v: [f64; 2]) -> bool {
    p.iter().any(|q| (q[0] - v[0]).abs() < 1e-5 && (q[1] - v[1]).abs() < 1e-5)
}

/// Contorno do montante da linha `i` que chega mais alto, quando é poligonal.
fn montante(g: &Geom, i: u32) -> &[[f64; 2]] {
    &g.pecas_pol.iter().filter(|p| p.eixo == EIXO_U && p.linha == i).last().expect("montante poligonal").poligono
}

#[test]
fn topo_plano_abaixo_da_altura_usa_prisma_comum_na_borda() {
    let g = geom(&cena(&espec(), &[(0.0, 2.0), (4.0, 2.0)]));
    let borda: Vec<_> = g.pecas.iter().filter(|p| p.papel == PAPEL_BORDA_TOPO).collect();
    assert_eq!(borda.len(), 2);
    for p in &borda {
        perto(p.pos, 1.975);
    }
    perto(borda[0].de, 0.05);
    perto(borda[0].ate, 1.975);
    assert!(g.pecas_pol.is_empty());
    assert!(g.pecas.iter().filter(|p| p.eixo == EIXO_U).all(|p| p.ate <= 2.0 + 1e-9));
    assert_eq!(g.pecas.iter().filter(|p| p.papel == PAPEL_INT_H).count(), 2, "só a travessa de 1 m em cada vão");
    perto(g.area_sistema, 8.0);
}

#[test]
fn cumeeira_perto_do_montante_anda_ate_a_linha() {
    let g = geom(&cena(&espec(), &[(0.0, 2.0), (2.03, 3.0), (4.0, 2.0)]));
    assert_eq!(g.us, vec![0.0, 2.0, 4.0]);
    assert!(tem(montante(&g, 1), [2.0, 3.0]), "{:?}", montante(&g, 1));
    perto(g.area_sistema, 10.0);
}

#[test]
fn rincao_no_montante_acompanha_a_quebra_na_linha_dele() {
    let g = geom(&cena(&espec(), &[(0.0, 3.0), (2.0, 1.5), (4.0, 3.0)]));
    let p = montante(&g, 1);
    assert_eq!(p.len(), 5, "{p:?}");
    assert!(tem(p, [2.0, 1.5]) && tem(p, [1.975, 1.51875]) && tem(p, [2.025, 1.51875]), "{p:?}");
}

#[test]
fn degrau_com_inclinacao_leva_o_montante_plano_ao_lado_mais_alto() {
    let g = geom(&cena(&espec(), &[(0.0, 2.0), (2.0, 2.5), (2.0, 3.0), (4.0, 2.0)]));
    let alto = g.pecas.iter().filter(|p| p.eixo == EIXO_U && p.linha == 1).map(|p| p.ate).fold(0.0, f64::max);
    perto(alto, 3.0);
    assert!(!g.pecas_pol.iter().any(|p| p.eixo == EIXO_U && p.linha == 1));
    perto(g.area_sistema, 9.5);
    // As duas peças de borda terminam nas faces do montante do degrau, cada uma na altura do seu lado.
    let borda: Vec<_> = g.pecas_pol.iter().filter(|p| p.papel == PAPEL_BORDA_TOPO).collect();
    assert_eq!(borda.len(), 2);
    assert!(tem(&borda[0].poligono, [1.975, 2.49375]) && tem(&borda[1].poligono, [2.025, 2.9875]));
}

#[test]
fn canto_baixo_deixa_painel_triangular() {
    let g = geom(&cena(&espec(), &[(0.0, 0.01), (4.0, 2.0)]));
    let tri = g.paineis_pol.iter().find(|p| p.i == 0).expect("painel do canto baixo");
    assert_eq!(tri.poligono.len(), 3, "{:?}", tri.poligono);
    // O montante do meio existe até o topo do canto: o painel para na face dele e entra só o encaixe.
    assert!(tem(&tri.poligono_bruto, [1.987, 0.038]), "{:?}", tri.poligono_bruto);
    // A peça de topo não desce da face de cima da peça de base: começa onde o topo a ultrapassa.
    let borda = g.pecas_pol.iter().find(|p| p.papel == PAPEL_BORDA_TOPO).expect("borda");
    let piso = (0.05 - 0.01) / 0.4975;
    assert!(tem(&borda.poligono, [piso, 0.05]) && borda.poligono.iter().all(|q| q[1] >= 0.05 - 1e-9), "{:?}", borda.poligono);
    // A peça de base é recortada onde o topo passa abaixo da face dela.
    let base = g.pecas_pol.iter().find(|p| p.papel == PAPEL_BORDA_BASE).expect("base recortada");
    assert!(tem(&base.poligono, [0.05, 0.034875]) && tem(&base.poligono, [piso, 0.05]), "{:?}", base.poligono);
}

#[test]
fn sem_borda_de_topo_o_painel_vai_ate_o_topo_e_a_travessa_guarda_folga() {
    let mut e = espec();
    e.mont[5] = crate::esquema::ID_AUSENTE;
    let g = geom(&cena(&e, &[(0.0, 2.0), (2.0, 3.0), (4.0, 2.0)]));
    assert!(g.pecas.iter().all(|p| p.papel != PAPEL_BORDA_TOPO) && g.pecas_pol.iter().all(|p| p.papel != PAPEL_BORDA_TOPO));
    let p = g.paineis_pol.iter().find(|p| p.i == 0).expect("painel");
    assert!(tem(&p.poligono, [0.05, 2.025]) && tem(&p.poligono, [1.975, 2.9875]), "{:?}", p.poligono);
    // Travessa de 2 m: face de cima em 2,025 > 2,0 - 0,05.
    assert_eq!(g.pecas.iter().filter(|p| p.papel == PAPEL_INT_H).count(), 2);
}

#[test]
fn regiao_fundida_sob_o_topo_vira_um_painel_so() {
    let mut c = cena(&Espec::novo(EixoEfetivo::numero(2), EixoEfetivo::numero(1)), &[(0.0, 2.0), (2.0, 3.0), (4.0, 2.0)]);
    c.cortina.segmentos_removidos.insert(1, SegmentoRemovidoLinha { cortina: 1, eixo: EIXO_U, extra: false, linha: 1, pos_norm: 0.5, n: 2, k: 0, nk: 1, mid: 0.5 });
    let g = geom(&c);
    assert_eq!(g.paineis_pol.len(), 1);
    assert!(tem(&g.paineis_pol[0].poligono, [2.0, 2.95]), "{:?}", g.paineis_pol[0].poligono);
}

#[test]
fn so_as_linhas_que_ja_havia_atraem_quebras() {
    let mut topo = vec![[0.0, 2.0], [1.0, 2.5], [1.06, 2.5], [4.0, 2.0]];
    let mut linhas = Vec::new();
    encaixar_quebras(&mut topo, &mut linhas, 4.0, 0.05).expect("encaixe");
    assert_eq!(linhas.iter().map(|f| f.pos).collect::<Vec<_>>(), vec![1.0, 1.06]);
    // Sem montante interno o alcance é zero: a quebra ao lado da linha vira outra linha.
    let mut topo = vec![[0.0, 2.0], [1.01, 2.5], [4.0, 2.0]];
    encaixar_quebras(&mut topo, &mut linhas, 4.0, 0.0).expect("encaixe");
    assert_eq!(linhas.len(), 3);
    let mut muitos: Vec<[f64; 2]> = (0..=200).map(|k| [f64::from(k) * 0.02, 2.0 + f64::from(k % 2)]).collect();
    assert_eq!(encaixar_quebras(&mut muitos, &mut Vec::new(), 4.0, 0.0), Err(LIMITE));
}

#[test]
fn leitura_do_topo_recorta_no_recuo_prolonga_as_pontas_e_limita_a_altura() {
    let c = cena(&espec(), &[(3.0, 3.0), (1.0, 0.0)]);
    let p = perfil_da_cortina(&c.cortina, 1, 0.5, 4.0, 3.0).expect("topo");
    // Trecho 0,5..3,5 em coordenadas locais: constante antes de 1 m e depois de 3 m.
    assert_eq!(p, vec![[0.0, 0.01], [0.5, 0.01], [2.5, 3.0], [3.0, 3.0]]);
    assert!(perfil_da_cortina(&cena(&espec(), &[(1.0, 2.0)]).cortina, 1, 0.0, 4.0, 4.0).is_none());
}

#[test]
fn recorte_descarta_sobra_menor_que_2_cm_e_contorno_sem_altura() {
    let topo = [[0.0, 1.0], [2.0, 1.0]];
    assert!(clip_region_under_profile(0.0, 2.0, 0.981, &topo, 0.0).is_empty());
    assert!(clip_region_under_profile(0.0, 2.0, 0.979, &topo, 0.0).len() == 1);
    assert!(clip_mullion_top(0.0, 0.05, 0.025, 2.0, 1.0, None, 2.0).is_none());
    let tri = clip_mullion_top(0.0, 0.05, 0.025, 2.0, 1.5, None, 2.5).expect("triângulo");
    assert_eq!(tri.len(), 3);
}

#[test]
fn degrau_na_ponta_do_trecho_guarda_os_dois_lados() {
    let c = cena(&espec(), &[(0.0, 2.0), (4.0, 2.0), (4.0, 3.0)]);
    let p = perfil_da_cortina(&c.cortina, 1, 0.0, 4.0, 4.0).expect("topo");
    assert_eq!(p, vec![[0.0, 2.0], [4.0, 2.0], [4.0, 3.0]]);
}

#[test]
fn montante_de_linha_junto_da_ponta_nao_sai_da_cortina() {
    // Quebra a 1 cm do fim: a linha criada ali teria a face além do comprimento.
    let g = geom(&cena(&Espec::novo(EixoEfetivo::numero(1), EixoEfetivo::numero(1)), &[(0.0, 2.0), (3.99, 3.0), (4.0, 2.0)]));
    assert!(g.pecas_pol.iter().filter(|p| p.eixo == EIXO_U).all(|p| p.poligono.iter().all(|q| q[0] > -1e-9 && q[0] < 4.0 + 1e-9)));
}

#[test]
fn sobra_de_exatamente_2_cm_vale_o_que_a_conta_em_ponto_flutuante_der() {
    // 0,12 - 0,05 - 0,05 fica um fio abaixo de 0,02.
    let topo = [[0.0, 0.12 - 0.05], [2.0, 0.12 - 0.05]];
    assert!(clip_region_under_profile(0.0, 2.0, 0.05, &topo, 0.0).is_empty());
}

#[test]
fn painel_sob_topo_mais_baixo_que_a_altura_para_na_face_do_montante() {
    let g = geom(&cena(&espec(), &[(0.0, 2.0), (4.0, 2.0)]));
    let area: f64 = g.paineis.iter().map(|p| (p.s1 - p.s0) * (p.z1 - p.z0)).sum();
    assert!(g.paineis.iter().all(|p| p.s0 > 0.02 && p.s1 < 3.98 && !(p.s0 < 2.0 && p.s1 > 2.0 - 1e-9)), "{:?}", g.paineis);
    let montantes: f64 = g.pecas.iter().map(|p| p.comprimento() * p.m.largura).sum();
    perto(area + montantes, 8.0);
}

#[test]
fn topo_que_desce_ate_a_base_separa_a_regiao_em_dois_paineis_simples() {
    let mut c = cena_simples(&Espec::novo(EixoEfetivo::manual(&[2.0, 3.0, 4.0], ANCORA_INICIO), EixoEfetivo::numero(1)), 6.0, 3.0);
    for (k, (t, h)) in [(0.0, 2.0), (2.0, 2.0), (3.0, 0.02), (4.0, 2.0), (6.0, 2.0)].into_iter().enumerate() {
        c.cortina.perfis_topo.insert((k + 1) as u32, PerfilTopoLinha { cortina: 1, ordem: k as u32, t, h });
    }
    for linha in 1..4 {
        c.cortina.segmentos_removidos.insert(linha, SegmentoRemovidoLinha { cortina: 1, eixo: EIXO_U, extra: false, linha, pos_norm: f64::from(linha) / 4.0, n: 4, k: 0, nk: 1, mid: 0.5 });
    }
    c.cortina.celulas_sobrescritas.insert(1, CelulaSobrescritaLinha { cortina: 1, i: 0, j: 0, s: 1.0, z: 1.0, nu: 4, nv: 1, painel: P_SOLIDO });
    let g = geom(&c);
    assert_eq!(g.paineis_pol.len(), 2);
    for p in &g.paineis_pol {
        // Os dois guardam a célula canônica e o painel escolhido pelo usuário.
        assert_eq!((p.i, p.j, p.p.tipo), (0, 0, P_SOLIDO));
        assert!(simples(&p.poligono) && simples(&p.poligono_bruto), "{:?} {:?}", p.poligono, p.poligono_bruto);
    }
}
