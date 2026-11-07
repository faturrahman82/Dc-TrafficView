#!/usr/bin/env bash
# Dijalankan DI DALAM VM Debian oleh scripts/deploy-collector-debian.ps1.
set -u
cd "$HOME/collector" || { echo "Folder ~/collector tidak ada." >&2; exit 1; }

pkill -f 'python.*collector.py' 2>/dev/null || true
sleep 1

[ -f .env ] || { echo "~/collector/.env tidak ada. Buat dari .env.example lalu isi AGENT_TOKEN." >&2; exit 1; }
[ -x .venv/bin/python ] || { echo "~/collector/.venv belum ada. Jalankan: python3 -m venv .venv && .venv/bin/pip install -r requirements.txt" >&2; exit 1; }

.venv/bin/pip install -q -r requirements.txt || echo "Peringatan: pip install gagal (cek koneksi internet VM)." >&2
sed -i 's/^INTERVAL_SECONDS=.*/INTERVAL_SECONDS=1/' .env

echo "--- konfigurasi (token tidak ditampilkan) ---"
grep -E '^(BACKEND_URL|SOURCE_ID|INTERVAL_SECONDS|DISK_PATH)=' .env

nohup .venv/bin/python collector.py > collector.log 2>&1 < /dev/null &
sleep 15
echo "--- 8 baris terakhir collector.log ---"
tail -n 8 collector.log
pgrep -f 'python.*collector.py' > /dev/null && echo "STATUS: collector berjalan." || echo "STATUS: collector TIDAK berjalan."
