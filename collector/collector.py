import json
import logging
import os
import platform
import re
import socket
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

import psutil
from dotenv import load_dotenv
if __package__:
    from .security import collect_security_snapshot
else:
    from security import collect_security_snapshot


ROOT = Path(__file__).resolve().parent
load_dotenv(ROOT / ".env")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")


class NetworkRateTracker:
    def __init__(self):
        self.previous = None

    def update(self, counters, active_interfaces, elapsed_seconds):
        interfaces = sorted(set(counters) & set(active_interfaces))
        current = {name: counters[name] for name in interfaces}
        previous = self.previous
        self.previous = current
        if not previous or set(previous) != set(current) or elapsed_seconds <= 0:
            return None, None, interfaces
        rx_delta = sum(current[name][0] - previous[name][0] for name in interfaces)
        tx_delta = sum(current[name][1] - previous[name][1] for name in interfaces)
        if rx_delta < 0 or tx_delta < 0:
            return None, None, interfaces
        return rx_delta * 8 / elapsed_seconds / 1_000_000, tx_delta * 8 / elapsed_seconds / 1_000_000, interfaces


def active_network_counters():
    counters = psutil.net_io_counters(pernic=True) or {}
    stats = psutil.net_if_stats()
    active = {
        name for name, status in stats.items()
        if status.isup and "loopback" not in name.lower() and name.lower() != "lo" and not name.lower().startswith("lo:")
    }
    return {
        name: (counter.bytes_recv, counter.bytes_sent)
        for name, counter in counters.items() if name in active
    }, active


def detected_os_name():
    if platform.system() == "Linux":
        try:
            return platform.freedesktop_os_release().get("PRETTY_NAME", "Linux")
        except (AttributeError, OSError):
            return "Linux"
    return platform.system()


def _temperature_sensors(node, parents=()):
    if isinstance(node, list):
        for child in node:
            yield from _temperature_sensors(child, parents)
        return
    if not isinstance(node, dict):
        return

    label = str(node.get("Text", "")).strip()
    path = parents + ((label,) if label else ())
    sensor_type = str(node.get("Type", "")).lower()
    if sensor_type == "temperature":
        raw_value = node.get("RawValue")
        try:
            value = float(raw_value) if raw_value is not None else None
        except (TypeError, ValueError):
            value = None
        if value is None:
            match = re.search(r"-?\d+(?:[.,]\d+)?", str(node.get("Value", "")))
            if match:
                value = float(match.group(0).replace(",", "."))
        if value is not None and -50 <= value <= 150:
            yield path, label or "Temperature", value

    for key in ("Children", "children"):
        if key in node:
            yield from _temperature_sensors(node[key], path)


def read_laptop_temperature(url):
    """Read an optional local LibreHardwareMonitor JSON snapshot."""
    if platform.system() != "Windows" or not url:
        return None, None
    try:
        request = Request(url, headers={"Accept": "application/json"})
        with urlopen(request, timeout=0.75) as response:
            payload = json.loads(response.read(2 * 1024 * 1024).decode("utf-8"))
    except (HTTPError, URLError, TimeoutError, OSError, ValueError, UnicodeDecodeError):
        return None, None

    candidates = []
    for path, label, value in _temperature_sensors(payload):
        lineage = " ".join(path).lower()
        label_lower = label.lower()
        if "cpu" not in lineage and not re.search(r"\b(tctl|tdie)\b", lineage):
            continue
        if any(blocked in lineage for blocked in ("gpu", "graphics", "nvidia", "radeon")):
            continue
        if any(preferred in label_lower for preferred in ("package", "die", "tctl", "tdie")):
            priority = 0
        elif "core" in label_lower:
            priority = 1
        else:
            priority = 2
        candidates.append((priority, label.casefold(), label, value))
    if not candidates:
        return None, None
    _, _, label, value = min(candidates, key=lambda candidate: (candidate[0], -candidate[3], candidate[1]))
    return round(value, 1), label


def settings():
    url = os.getenv("BACKEND_URL", "http://127.0.0.1:3000").rstrip("/")
    source_id = os.getenv("SOURCE_ID", "").strip()
    token = os.getenv("AGENT_TOKEN", "").strip()
    interval = float(os.getenv("INTERVAL_SECONDS", "5"))
    disk_path = os.getenv("DISK_PATH", "").strip()
    if not re.fullmatch(r"[a-z0-9-]{3,64}", source_id):
        raise ValueError("SOURCE_ID harus 3-64 karakter huruf kecil, angka, atau tanda hubung dan sudah didaftarkan di Konfigurasi > Sumber.")
    if not token:
        raise ValueError("AGENT_TOKEN belum diatur di collector/.env.")
    if not 1 <= interval <= 60:
        raise ValueError("INTERVAL_SECONDS harus antara 1 dan 60.")
    if not disk_path:
        disk_path = (os.getenv("SystemDrive", "C:") + "\\") if os.name == "nt" else "/"
    return url + "/api/metrics", source_id, token, interval, disk_path


def collect(disk_path, network_tracker=None, elapsed_seconds=5, temperature_url=None):
    memory = psutil.virtual_memory()
    disk = psutil.disk_usage(disk_path)
    sample = {
        "capturedAt": datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z"),
        "hostname": socket.gethostname(),
        "platform": platform.system().lower(),
        "osName": detected_os_name(),
        "osVersion": platform.release(),
        "logicalCpuCount": psutil.cpu_count(logical=True) or 1,
        "cpuPercent": psutil.cpu_percent(interval=0.2),
        "memoryUsedBytes": memory.used,
        "memoryTotalBytes": memory.total,
        "diskMount": disk_path,
        "diskUsedBytes": disk.used,
        "diskTotalBytes": disk.total,
    }
    if network_tracker:
        counters, active = active_network_counters()
        rx_mbps, tx_mbps, interfaces = network_tracker.update(counters, active, elapsed_seconds)
        sample.update({"networkRxMbps": rx_mbps, "networkTxMbps": tx_mbps, "networkInterfaces": interfaces})
    temperature_c, temperature_sensor = read_laptop_temperature(temperature_url)
    sample.update({"temperatureC": temperature_c, "temperatureSensor": temperature_sensor})
    return sample


def send(url, token, sample):
    request = Request(
        url,
        data=json.dumps(sample, separators=(",", ":")).encode("utf-8"),
        headers={"Content-Type": "application/json", "Authorization": f"Bearer {token}"},
        method="POST",
    )
    with urlopen(request, timeout=4) as response:
        return response.status, json.loads(response.read().decode("utf-8"))


def send_security(metrics_url, token, snapshot):
    return send(metrics_url.rsplit("/", 1)[0] + "/security", token, snapshot)


def run():
    url, source_id, token, interval, disk_path = settings()
    temperature_url = os.getenv("LHM_URL", "").strip()
    network_tracker = NetworkRateTracker()
    logging.info("Collector %s aktif; kirim tiap %s detik ke %s (disk %s)", source_id, interval, url, disk_path)
    if os.name == "nt":
        logging.info("Suhu laptop %s.", "dibaca dari LibreHardwareMonitor lokal" if temperature_url else "belum diaktifkan (atur LHM_URL setelah menyalakan server lokal LibreHardwareMonitor)")
    next_sample = time.monotonic()
    previous_sample_at = next_sample
    next_security_check = 0
    while True:
        try:
            now = time.monotonic()
            sample = collect(disk_path, network_tracker, now - previous_sample_at, temperature_url)
            previous_sample_at = now
            status, result = send(url, token, sample)
            if status == 201:
                interfaces = ', '.join(sample.get('networkInterfaces', []))
                network_note = f"; interface jaringan: {interfaces or 'tidak ada yang aktif'}" if network_tracker else ''
                logging.info("Sampel tersimpan (id %s)%s.", result["sampleId"], network_note)
            else:
                logging.warning("Backend menjawab HTTP %s: %s", status, result)
            if time.monotonic() >= next_security_check:
                security = collect_security_snapshot()
                security_status, security_result = send_security(url, token, security)
                if security_status == 201:
                    logging.info("Pemeriksaan keamanan aktual tersimpan untuk %s.", source_id)
                else:
                    logging.warning("Backend menjawab pemeriksaan keamanan HTTP %s: %s", security_status, security_result)
                next_security_check = time.monotonic() + 60
        except HTTPError as error:
            detail = error.read().decode("utf-8", errors="replace")[:300]
            if error.code in (400, 401, 404, 409):
                logging.error("Sampel ditolak backend (HTTP %s): %s", error.code, detail)
            else:
                logging.warning("Backend belum menerima sampel (HTTP %s): %s", error.code, detail)
        except (URLError, TimeoutError, OSError, ValueError) as error:
            logging.warning("Belum dapat mengirim sampel: %s", error)
        next_sample += interval
        delay = next_sample - time.monotonic()
        if delay < -interval:
            next_sample = time.monotonic()
            delay = 0
        time.sleep(max(0, delay))


if __name__ == "__main__":
    try:
        run()
    except KeyboardInterrupt:
        logging.info("Collector dihentikan.")
    except Exception as error:
        logging.error("Collector tidak dapat dijalankan: %s", error)
        sys.exit(1)
