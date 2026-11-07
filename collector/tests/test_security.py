import unittest
from datetime import datetime

from collector.security import collect_security_snapshot


class SecurityCollectorTests(unittest.TestCase):
    def test_linux_snapshot_reports_observed_services_and_effective_ssh_settings(self):
        def run(command, timeout=3):
            if command == ["systemctl", "is-active", "ufw.service"]:
                return 4, "unknown"
            if command == ["systemctl", "is-active", "nftables.service"]:
                return 0, "active"
            if command == ["systemctl", "is-active", "ssh.service"]:
                return 0, "active"
            if command == ["systemctl", "is-active", "apparmor.service"]:
                return 0, "active"
            if command == ["sshd", "-T"]:
                return 0, "permitrootlogin no\npasswordauthentication yes\n"
            return 4, "unknown"

        snapshot = collect_security_snapshot("Linux", run)
        checks = {check["key"]: check for check in snapshot["checks"]}
        self.assertEqual(checks["firewall"]["state"], "active")
        self.assertEqual(checks["sshRootLogin"]["state"], "restricted")
        self.assertEqual(checks["sshPasswordAuth"]["state"], "passwordEnabled")
        self.assertTrue(snapshot["checkedAt"].endswith("Z"))

    def test_linux_missing_security_tools_are_unknown_not_claimed_secure(self):
        snapshot = collect_security_snapshot("Linux", lambda _command, timeout=3: None)
        self.assertTrue(all(check["state"] == "unknown" for check in snapshot["checks"]))

    def test_windows_snapshot_maps_firewall_defender_and_remote_access(self):
        def run(command, timeout=3):
            self.assertEqual(command[0], "powershell.exe")
            return 0, '{"Firewall":true,"Defender":false,"RemoteAccess":false}'

        checks = {check["key"]: check for check in collect_security_snapshot("Windows", run)["checks"]}
        self.assertEqual(checks["firewall"]["state"], "active")
        self.assertEqual(checks["endpointProtection"]["state"], "inactive")
        self.assertEqual(checks["remoteAccess"]["state"], "inactive")


if __name__ == "__main__":
    unittest.main()
