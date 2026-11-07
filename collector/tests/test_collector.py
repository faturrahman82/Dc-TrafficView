import os
import socket
import unittest
from datetime import datetime
from unittest.mock import patch

import psutil

from collector.collector import NetworkRateTracker, active_network_counters, collect, detected_os_name, settings


class CollectorTests(unittest.TestCase):
    def test_network_rate_aggregates_active_interfaces_and_ignores_loopback(self):
        tracker = NetworkRateTracker()
        first = {"Wi-Fi": (1000, 2000), "Ethernet": (500, 800), "Loopback": (90, 90)}
        second = {"Wi-Fi": (11000, 22000), "Ethernet": (1500, 1800), "Loopback": (900, 900)}
        self.assertEqual(tracker.update(first, {"Wi-Fi", "Ethernet"}, 5), (None, None, ["Ethernet", "Wi-Fi"]))
        rx, tx, interfaces = tracker.update(second, {"Wi-Fi", "Ethernet"}, 5)
        self.assertAlmostEqual(rx, 0.0176)
        self.assertAlmostEqual(tx, 0.0336)
        self.assertEqual(interfaces, ["Ethernet", "Wi-Fi"])

    def test_network_rate_is_unavailable_after_interface_changes_or_counter_reset(self):
        tracker = NetworkRateTracker()
        tracker.update({"Wi-Fi": (100, 100)}, {"Wi-Fi"}, 5)
        self.assertEqual(tracker.update({"Wi-Fi": (200, 200), "Ethernet": (1, 1)}, {"Wi-Fi", "Ethernet"}, 5)[:2], (None, None))
        self.assertEqual(tracker.update({"Wi-Fi": (50, 50)}, {"Wi-Fi"}, 5)[:2], (None, None))

    def test_active_counters_exclude_windows_loopback_and_down_interfaces(self):
        class Counter:
            def __init__(self, received, sent):
                self.bytes_recv, self.bytes_sent = received, sent
        class Status:
            def __init__(self, isup):
                self.isup = isup
        with patch("collector.collector.psutil.net_if_stats", return_value={
            "Wi-Fi": Status(True), "Loopback Pseudo-Interface 1": Status(True), "Ethernet 2": Status(False),
        }), patch("collector.collector.psutil.net_io_counters", return_value={
            "Wi-Fi": Counter(100, 200), "Loopback Pseudo-Interface 1": Counter(900, 900), "Ethernet 2": Counter(5, 5),
        }):
            counters, active = active_network_counters()
        self.assertEqual(set(counters), {"Wi-Fi"})
        self.assertEqual(active, {"Wi-Fi"})

    def test_collect_reads_current_host_and_real_capacity(self):
        sample = collect("C:\\" if os.name == "nt" else "/")
        memory = psutil.virtual_memory()
        disk = psutil.disk_usage(sample["diskMount"])

        self.assertEqual(sample["hostname"], socket.gethostname())
        self.assertEqual(sample["memoryTotalBytes"], memory.total)
        self.assertEqual(sample["diskTotalBytes"], disk.total)
        self.assertGreaterEqual(sample["cpuPercent"], 0)
        self.assertLessEqual(sample["cpuPercent"], 100)
        self.assertEqual(datetime.fromisoformat(sample["capturedAt"].replace("Z", "+00:00")).utcoffset().total_seconds(), 0)

    def test_linux_operating_system_name_uses_distribution_not_generic_kernel_name(self):
        with patch("collector.collector.platform.system", return_value="Linux"), patch(
            "collector.collector.platform.freedesktop_os_release",
            return_value={"PRETTY_NAME": "Ubuntu 22.04.5 LTS"},
        ):
            self.assertEqual(detected_os_name(), "Ubuntu 22.04.5 LTS")

    def test_settings_select_source_and_default_disk_mount(self):
        with patch.dict(os.environ, {
            "BACKEND_URL": "http://127.0.0.1:3000/",
            "SOURCE_ID": "debian-vm",
            "AGENT_TOKEN": "token-for-test-only",
            "INTERVAL_SECONDS": "5",
        }, clear=True):
            url, source, _token, interval, disk = settings()
        self.assertEqual(url, "http://127.0.0.1:3000/api/metrics")
        self.assertEqual(source, "debian-vm")
        self.assertEqual(interval, 5)
        self.assertEqual(disk, (os.getenv("SystemDrive", "C:") + "\\") if os.name == "nt" else "/")

    def test_settings_reject_missing_token_and_invalid_interval(self):
        base = {"SOURCE_ID": "windows-laptop", "AGENT_TOKEN": "token-for-test-only"}
        with patch.dict(os.environ, base, clear=True):
            with self.assertRaisesRegex(ValueError, "AGENT_TOKEN"):
                with patch.dict(os.environ, {"AGENT_TOKEN": ""}):
                    settings()
        with patch.dict(os.environ, {**base, "INTERVAL_SECONDS": "0"}, clear=True):
            with self.assertRaisesRegex(ValueError, "INTERVAL_SECONDS"):
                settings()

    def test_settings_accepts_one_second_interval(self):
        with patch.dict(os.environ, {"SOURCE_ID": "windows-laptop", "AGENT_TOKEN": "test-token", "INTERVAL_SECONDS": "1"}, clear=True):
            self.assertEqual(settings()[3], 1)

    def test_settings_accepts_both_ubuntu_sources(self):
        for source in ("ubuntu-web", "ubuntu-db"):
            with self.subTest(source=source), patch.dict(os.environ, {
                "SOURCE_ID": source,
                "AGENT_TOKEN": "test-token",
                "BACKEND_URL": "http://10.0.2.2:3000",
                "INTERVAL_SECONDS": "5",
                "DISK_PATH": "/",
            }, clear=True):
                url, configured_source, _token, interval, disk = settings()
                self.assertEqual(url, "http://10.0.2.2:3000/api/metrics")
                self.assertEqual(configured_source, source)
                self.assertEqual(interval, 5)
                self.assertEqual(disk, "/")

    def test_settings_accepts_dynamically_registered_sources_and_rejects_bad_ids(self):
        env = {"AGENT_TOKEN": "ubuntu-app.secret-token", "INTERVAL_SECONDS": "1"}
        with patch.dict(os.environ, {**env, "SOURCE_ID": "ubuntu-app"}, clear=True):
            self.assertEqual(settings()[1], "ubuntu-app")
        for bad in ("", "AB", "Ubuntu_App", "x" * 65, "has space"):
            with self.subTest(source=bad), patch.dict(os.environ, {**env, "SOURCE_ID": bad}, clear=True):
                with self.assertRaisesRegex(ValueError, "SOURCE_ID"):
                    settings()


if __name__ == "__main__":
    unittest.main()
