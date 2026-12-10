#!/bin/bash
# Her gece veritabanı + fotoğraf yedeği alır, 30 günden eskileri siler.
set -euo pipefail
SRC=/var/lib/halisaha
DST=/var/backups/halisaha
STAMP=$(date +%Y%m%d-%H%M)
mkdir -p "$DST"
# Çalışan uygulamayı durdurmadan tutarlı kopya
sqlite3 "$SRC/halisaha.db" ".backup '$DST/halisaha-$STAMP.db'"
gzip -f "$DST/halisaha-$STAMP.db"
[ -d "$SRC/photos" ] && tar -czf "$DST/photos-$STAMP.tar.gz" -C "$SRC" photos
find "$DST" -type f -mtime +30 -delete
