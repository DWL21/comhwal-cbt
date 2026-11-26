#!/bin/sh
# 문제 은행(bank.json)이 쓰는 그림 중 운영(R2)에 없는 것만 올린다. build_bank.py 다음에 실행.
# 사용: sh scripts/sync_images.sh   (Cloudflare 로그인된 wrangler 필요)
set -e
cd "$(dirname "$0")/.."
python3 -I -c "
import json
b = json.load(open('data/bank/bank.json'))
print('\n'.join(sorted({x for q in b['questions'] for x in q['figures'] + ([q['options_figure']] if q['options_figure'] else [])})))
" | while read -r n; do
  code=$(curl -s -o /dev/null -w "%{http_code}" "https://cbt.simplyimg.com/img/$n")
  [ "$code" = 200 ] && continue
  echo "upload $n ($code)"
  (cd worker && npx wrangler r2 object put "comhwal-cbt/img/$n" --file "../data/parsed/img/$n" --content-type image/png --remote >/dev/null)
done
echo "그림 확인 끝"
