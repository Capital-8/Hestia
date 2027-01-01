#!/bin/bash
# z.sh cena saida zcabeca zpeito zquadril [spp]: detalhes
cd /home/user/s_gente/ferr; python3 folha.py ../out/$2b.png 4 400 420 ${6:-40} "$1|cab|25|5|5|0,0,$3" "$1|lat|90|0|5|0,0,$3" "$1|tras|150|10|4.5|0,0,$3" "$1|peito|30|10|2.9|0,0,$4" "$1|costas|160|10|2.9|0,0,$4" "$1|quadril|35|8|2.9|0,0,$5" "$1|lado|80|8|2.9|0,0,$5" "$1|pes|35|18|3.6|0.03,0,0.15"
