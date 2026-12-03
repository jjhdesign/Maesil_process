#!/bin/sh
# claude.ai 아티팩트용 빌드: .bin 대신 base64 를 담은 .bin.json 을 쓴다 -> dist-artifact/
set -e
VITE_B64=1 npx vite build --outDir dist-artifact --emptyOutDir
sed -i '1s/<!doctype html>/<!DOCTYPE html>/' dist-artifact/index.html
for f in dist-artifact/models/*.bin; do
  python3 -c "import base64,json,sys; json.dump({'b64': base64.b64encode(open(sys.argv[1],'rb').read()).decode()}, open(sys.argv[1]+'.json','w'))" "$f"
  rm "$f"
done
ls dist-artifact/models
