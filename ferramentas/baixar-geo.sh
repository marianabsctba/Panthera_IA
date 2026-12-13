#!/bin/sh
# Baixa as bases abertas DB-IP Lite (cidade e ASN) para coletor/geo. Não precisa de conta.
set -eu
pasta="$(dirname "$0")/../coletor/geo"
mkdir -p "$pasta"
mes="$(date -u +%Y-%m)"
anterior="$(date -u -d "$(date -u +%Y-%m-01) -1 day" +%Y-%m 2>/dev/null || echo "$mes")"
for base in city asn; do
  for m in "$mes" "$anterior"; do
    if curl -fsSL "https://download.db-ip.com/free/dbip-${base}-lite-${m}.mmdb.gz" -o "/tmp/dbip-${base}.mmdb.gz"; then
      gunzip -c "/tmp/dbip-${base}.mmdb.gz" > "$pasta/dbip-${base}-lite.mmdb"
      echo "dbip-${base}-lite ${m} pronta"
      break
    fi
  done
done
