cd /tmp/oficina/junto
for i in 1 2 3 4 5 6 7 8 9 10; do [ -f ../out/full_$i.ok ] && continue; npx vitest run --shard=$i/10 --maxWorkers 4 > ../out/full_$i.log 2>&1; echo FIM >> ../out/full_$i.log; touch ../out/full_$i.ok; done
