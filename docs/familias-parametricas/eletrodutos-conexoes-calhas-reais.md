# Eletrodutos, conexões e calhas reais (ficha elet-duto-real)

Medidas em milímetros. Valores típicos de mercado (conferir), editáveis nos parâmetros. A geometria nova é própria,
paramétrica e vive em arquivos novos (`eletricaReais031Apoio.ts`, `eletricaEletrodutosReais.ts`,
`eletricaCalhasReais.ts`), registrada em `biblioteca/index.ts`; os ids antigos continuam intactos para abrir projetos
antigos. Cores e acabamento saem só da biblioteca única de materiais: PVC cinza `comp_pvc_cinza` (#8d9399), PVC preto
`comp_pvc_preto` (#24272b, opaco), PVC amarelo `comp_pvc_amarelo` (#e8c21c), PVC laranja `comp_pvc_laranja` (#e07a1f)
e aço galvanizado `comp_aco_galv` (#aeb5bc). Nenhum material é translúcido.

## Tabela item real × modelo

| Item real | Modelo (família / tipo) | Medidas de referência (mm) | Medidas do modelo | Silhueta / forma | Entradas, ligações e furações | Nota forma | Nota cor | Nota entradas |
|---|---|---|---|---|---|---|---|---|
| Eletroduto rígido PVC cinza DN 20/25/32 | `fam_eletroduto_rigido_pvc_cinza` (`dn20`, `dn25`, `dn32`) | Ø externo 20 / 25 / 32; parede 2 a 2,5; comprimento livre | De 20/25/32; e 2/2,2/2,5; L 1000 livre; A=P=De | Anel oco extrudado com luvas de ponta visíveis nas duas extremidades | a: (0,0,0) −Z; b: (0,0,L) +Z; domínio eletroduto; símbolo circular em planta | 9 | 9 | 9 |
| Eletroduto rígido PVC preto DN 20/25/32 | `fam_eletroduto_rigido_pvc_preto` (`dn20`–`dn32`) | Ø externo 20 / 25 / 32 | Idem, material `mat_pvc_preto` | Anel oco com luvas de ponta | Mesmas pontas axiais | 9 | 9 | 9 |
| Eletroduto rígido aço galvanizado DN 20/25/32 | `fam_eletroduto_rigido_aco` (`dn20`–`dn32`) | Ø externo 20 / 25 / 32 | Idem, material `mat_aco_galvanizado` | Anel oco com luvas de ponta em aço | Mesmas pontas axiais | 9 | 9 | 9 |
| Eletroduto corrugado amarelo DN 20/25/32 | `fam_eletroduto_corrugado_amarelo_real` (`dn20`–`dn32`) | DN 20/25/32; Di 15/19,5/25,7; e 2,5/2,8/3,2 | De=20/25/32; Di e e da tabela; amp 0,8; 8 ondulações em L=1000 | Perfil senoidal girado 360° (revolução), cristas e vales visíveis ao longo do eixo | Pontas A/B flexíveis com encaixe ponta; símbolo em planta com dois círculos | 9 | 9 | 8 |
| Eletroduto corrugado laranja DN 20/25/32 | `fam_eletroduto_corrugado_laranja_real` (`dn20`–`dn32`) | DN 20/25/32; Di 14,6/18,6/25,4; e 2,7/3,2/3,3 | De=20/25/32; Di e e da tabela; amp 0,8 | Perfil senoidal girado 360° | Mesmas pontas flexíveis | 9 | 9 | 8 |
| Curva 90° rígida e corrugada | `fam_eletroduto_curva90_real`, `fam_eletroduto_corrugado_curva90` | Raio típico ~90 para DN 20 | Rc = fatorRaio × De (4,5 × De: 90/112,5/144); varredura anelar | Arco de 90° com seção anelar | a na origem −Z; b em (Rc,0,Rc) +X; raios de encontro com recuos reais | 8 | 9 | 9 |
| Curva 45° rígida e corrugada | `fam_eletroduto_curva45_real`, `fam_eletroduto_corrugado_curva45` | Raio típico ~90 para DN 20 | Rc = 4,5 × De; tangente T = Rc·tan(22,5°) | Arco de 45° com seção anelar | a na origem −Z; b no fim do arco na direção a 45° | 8 | 9 | 9 |
| Luva de eletroduto rígido / corrugado | `fam_eletroduto_luva_real`, `fam_eletroduto_corrugado_luva` | Rígida ~33 a 40; pressão ~40; Ø 20/25/32 | Rígida L = 1,6·DN (32/40/51,2); corrugada L = 40; batente central de 4 mm | Anel de parede grossa com batente central em relevo | a/b axiais em 0 e L; encaixe ponta de ambos os lados | 9 | 9 | 9 |
| Redução de eletroduto rígido | `fam_eletroduto_reducao_real` (`r25_20`, `r32_20`, `r32_25`) | DN 25×20, 32×20, 32×25 | Transição de círculos De→De2; Lr = De | Cone truncado oco concêntrico | a: DN maior (0) −Z; b: DN menor (Lr) +Z | 8 | 9 | 9 |
| Bucha de fixação em caixa/quadro | `fam_eletroduto_bucha` (`dn20`–`dn32`) | Ø 20/25/32; flange 3 mm; corpo curto | L = 14; flange De+8; corpo De+3 | Anel com flange externo | Passagem A/B axiais nos dois lados; símbolo circular | 9 | 8 | 9 |
| Arruela de fixação em caixa/quadro | `fam_eletroduto_arruela` (`dn20`–`dn32`) | Ø 20/25/32; chapa de 2 mm | L = 2; externo De+10; interno De+3 | Anel chato metálico | Passagem A/B axiais; símbolo circular | 9 | 9 | 9 |
| Conector / adaptador de rosca para caixa | `fam_eletroduto_conector_caixa` (`dn20`–`dn32`) | Ø 20/25/32; rosca com ressaltos | L = 22; flange 4; corpo 18; dois ressaltos de rosca | Anel flangeado com corpo e ressaltos em relevo | Passagem A/B axiais; símbolo circular; aparece no ponto de ligação com “Mostrar conexões” ligado | 9 | 8 | 9 |
| Abraçadeira tipo D de parede | `fam_eletroduto_abracadeira_d` (`dn20`–`dn32`) | Ø 20/25/32; altura típica de parede 2,00 m | Cinta De+4, base de 4 mm, dois parafusos, hInst=2000 mm | Cinta anelar com base plana na parede e parafusos | Passagem A/B verticais alinhadas à cinta; parede, base em hInst | 8 | 9 | 8 |
| Curva de ângulo variável | `fam_eletroduto_curva_variavel` (`dn20`–`dn32`) | 5° a 90°; raio típico ~90 | `ang` editável; Rc = fatorRaio × De; T = Rc·tan(ang/2) | Varredura anelar em arco variável | a na origem; b no fim do arco com direção `(sin ang, 0, cos ang)` | 8 | 8 | 9 |
| União de eletroduto rígido | `fam_eletroduto_uniao` (`dn20`–`dn32`) | DN 20/25/32; curta | L = 1,8·DN; anel De+6 com batente De+8 | Manga curta com anéis de aperto e batente central | a/b axiais | 8 | 8 | 9 |
| Tê de eletroduto rígido | `fam_eletroduto_te_real` (`dn20`–`dn32`) | DN 20/25/32; ramal perpendicular | Corrida Lc = 3·De; ramal 1,5·De | Duas extrusões anelares cruzando em 90° | a/b na corrida em Z; c no ramal em +X | 8 | 8 | 9 |
| Caixa-luva | `fam_eletroduto_caixa_luva` (`dn20`–`dn32`) | DN 20/25/32; caixa curta | Lc = 2·De+30; Ac=Pc=De+24; parede 2 mm | Caixa retangular oca com tampas circulares | a/b axiais em Z | 8 | 8 | 8 |
| Eletrocalha perfilada reta | `fam_eletrocalha_perfurada_reta` (`c50x50`, `c100x50`, `c150x50`, `c200x100`) | 50×50, 100×50, 150×50, 200×100; L 2000 típico | P=50/100/150/200; A=50/50/50/100; L=2000 livre; e=1,5; abas em 5 trechos repetidos e fundo em 3 faixas | Perfil U de chapa dobrada; passagens vazadas reais entre abas e entre faixas | a em (0,0,0) −Z; b em (0,0,L) +Z; domínio eletrocalha, seção retangular P×A | 8 | 9 | 9 |
| Curva 90° de eletrocalha | `fam_eletrocalha_perfurada_curva` | 50×50 a 200×100; Rc = 2P | Rc = 2P; L=2,5P; perfil U em varredura | Arco de 90° em U | a na origem −Z; b em (Rc,0,Rc) +X | 8 | 9 | 9 |
| Tê de eletrocalha | `fam_eletrocalha_perfurada_te` | 50×50 a 200×100; Ce = 2P | Ce=2P; L=4P | Principal em X com ramal em +Y | a/b em X; c no ramal +Y | 8 | 8 | 9 |
| Cruzamento de eletrocalha | `fam_eletrocalha_perfurada_cruzamento` | 50×50 a 200×100 | Ce=2P; L=4P | Cruz de duas corridas ortogonais | a/b em X; c/d em Y | 8 | 8 | 9 |
| Tampa de eletrocalha | `fam_eletrocalha_tampa` | 50×50 a 200×100; L 2000 | P e A do padrão; L=2000 livre; abas laterais `min(12, A/3)` | Chapa plana com duas abas rebaixadas | a/b axiais em Z | 8 | 9 | 8 |
| Suporte de parede | `fam_eletrocalha_suporte` | 50×50 a 200×100; parede a 2,00 m | Base De/P×A, braço 0,8P, chapa 2 mm, hInst=2000 mm | Cantoneira de parede com base e braço | Apoios A/B no braço; parede, base em hInst | 8 | 9 | 8 |
| Tirante de suspensão | `fam_eletrocalha_tirante` | 50×50 a 200×100; haste vertical | Altura A=300; haste Ø8; porca e gancho; montagem no teto (topo rente ao forro) | Haste vertical com porca e gancho | Apoios A/B verticais em Z; eixo vertical | 8 | 9 | 8 |
| Leito de cabos reto e em curva | `fam_leito_cabos_reta`, `fam_leito_cabos_curva` | 50×50 a 200×100 | Trilhos laterais + 5 travessas repetidas (`nTrav`); curva em dois trilhos | Leito aberto de trilhos e travessas (aberturas reais) | a/b axiais em Z; domínio eletrocalha | 8 | 9 | 9 |

## Posicionamento e aparência

- Novos itens de eletroduto e eletrocalha nascem como elementos livres de nível (categoria `eletroduto`), com duas
  ligações nas pontas reais; abraçadeira D e suporte nascem de parede com `hInst = 2000 mm` e base no piso de
  instalação; o tirante nasce preso ao forro (`montagemTeto: sobreposta`, topo rente ao forro e eixo vertical).
- Cores pelo id do material da biblioteca única (teste automatizado `eletricaEletrodutosReais.test.ts`): cinza, preto,
  amarelo, laranja e aço galvanizado, todos opacos.
- A ferramenta Eletroduto recebe as famílias reais pelo painel; as regras de conexão automática do domínio
  `eletroduto` apontam para as curvas, luva, redução e tê reais. A opção “Mostrar conexões” coloca o conector de caixa
  no ponto de ligação com caixa ou quadro, sem alterar o comportamento padrão dos projetos antigos.

## Desempenho

Os corpos são poucos por família (reuso por `repetir` nas perfurações/travessas e perfis paramétricos compartilhados),
a resolução fica no cache por componente do motor e o símbolo 2D evita geometria extra. O teste
`eletDutoReal031ModificarFluidez.test.ts` cobre 300 peças reais: selecionar, ativar/desativar, mover, inserir e todas as
ferramentas do Modificar, contando resoluções e com teto de tempo folgado.
