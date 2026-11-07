#!/usr/bin/env bash
# Dijalankan DI DALAM VM dengan sudo oleh scripts/install-collector-service.ps1.
# Memasang collector sebagai service systemd agar hidup otomatis dan pulih sendiri.
set -eu

U="${SUDO_USER:-}"
[ -n "$U" ] && [ "$U" != "root" ] || { echo "Jalankan lewat: sudo bash $0 (dari user biasa, bukan root langsung)." >&2; exit 1; }
H="$(getent passwd "$U" | cut -d: -f6)"
DIR="$H/collector"

[ -d "$DIR" ] || { echo "Folder $DIR tidak ada." >&2; exit 1; }
[ -f "$DIR/.env" ] || { echo "$DIR/.env tidak ada. Isi SOURCE_ID dan AGENT_TOKEN dulu." >&2; exit 1; }
[ -x "$DIR/.venv/bin/python" ] || { echo "$DIR/.venv belum ada. Jalankan: python3 -m venv .venv && .venv/bin/pip install -r requirements.txt" >&2; exit 1; }

# Perbarui dependensi dan interval sebagai pemilik berkas (bukan root).
sudo -u "$U" "$DIR/.venv/bin/pip" install -q -r "$DIR/requirements.txt" || echo "Peringatan: pip install gagal (cek internet VM)." >&2
sudo -u "$U" sed -i 's/^INTERVAL_SECONDS=.*/INTERVAL_SECONDS=1/' "$DIR/.env"

# Hentikan collector manual (nohup) agar tidak ada dua pengirim untuk satu sumber.
pkill -f 'python.*collector.py' 2>/dev/null || true
sleep 1

cat > /etc/systemd/system/dctv-collector.service <<EOF
[Unit]
Description=DC-TrafficView collector
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=$U
WorkingDirectory=$DIR
ExecStart=$DIR/.venv/bin/python collector.py
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable --now dctv-collector
sleep 8

echo "--- konfigurasi (token tidak ditampilkan) ---"
grep -E '^(BACKEND_URL|SOURCE_ID|INTERVAL_SECONDS|DISK_PATH)=' "$DIR/.env"
echo "--- status service ---"
systemctl is-enabled dctv-collector
systemctl is-active dctv-collector
echo "--- 6 baris log terakhir ---"
journalctl -u dctv-collector -n 6 --no-pager
systemctl is-active --quiet dctv-collector && echo "STATUS: service dctv-collector aktif dan akan hidup otomatis setelah reboot." || echo "STATUS: service TIDAK aktif."
