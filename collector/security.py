import json
import platform
import subprocess
from datetime import datetime, timezone


def _run(command, timeout=3):
    try:
        result = subprocess.run(command, capture_output=True, text=True, timeout=timeout, check=False)
    except (OSError, subprocess.TimeoutExpired):
        return None
    return result.returncode, result.stdout.strip()


def _check(key, state, detail):
    return {"key": key, "state": state, "detail": detail[:240]}


def _linux_checks(run_command):
    checks = []
    firewall_units = [run_command(["systemctl", "is-active", unit]) for unit in ("ufw.service", "nftables.service", "firewalld.service")]
    active_firewall = next((result[1] for result in firewall_units if result and result[0] == 0 and result[1] == "active"), None)
    inactive_firewall = next((result[1] for result in firewall_units if result and result[0] == 3 and result[1] == "inactive"), None)
    firewall_state = "active" if active_firewall else "inactive" if inactive_firewall else "unknown"
    firewall_detail = f"Layanan firewall {active_firewall}" if active_firewall else "Tidak menemukan layanan firewall aktif" if inactive_firewall else "Status firewall tidak dapat diperiksa"
    checks.append(_check("firewall", firewall_state, firewall_detail))

    ssh_state = None
    ssh_unit = None
    for unit in ("ssh.service", "sshd.service"):
        result = run_command(["systemctl", "is-active", unit])
        if result and result[1] in ("active", "inactive"):
            ssh_state, ssh_unit = result[1], unit
            break
    checks.append(_check("remoteAccess", ssh_state or "unknown", f"{ssh_unit or 'Layanan SSH'}: {ssh_state or 'status tidak diketahui'}"))

    apparmor = run_command(["systemctl", "is-active", "apparmor.service"])
    apparmor_state = apparmor[1] if apparmor and apparmor[1] in ("active", "inactive") else "unknown"
    checks.append(_check("endpointProtection", apparmor_state, f"AppArmor: {apparmor_state}"))

    if ssh_state == "active":
        effective = run_command(["sshd", "-T"])
        options = {}
        if effective and effective[0] == 0:
            for line in effective[1].splitlines():
                parts = line.lower().split()
                if len(parts) == 2 and parts[0] in ("permitrootlogin", "passwordauthentication"):
                    options[parts[0]] = parts[1]
        root_state = "restricted" if options.get("permitrootlogin") == "no" else "passwordEnabled" if options.get("permitrootlogin") == "yes" else "unknown"
        password_state = "passwordEnabled" if options.get("passwordauthentication") == "yes" else "restricted" if options.get("passwordauthentication") == "no" else "unknown"
        checks.append(_check("sshRootLogin", root_state, f"PermitRootLogin: {options.get('permitrootlogin', 'tidak diketahui')}"))
        checks.append(_check("sshPasswordAuth", password_state, f"PasswordAuthentication: {options.get('passwordauthentication', 'tidak diketahui')}"))
    return checks


def _windows_checks(run_command):
    script = r"""
$profiles = Get-NetFirewallProfile -ErrorAction Stop
$defender = $null
try { $defender = (Get-MpComputerStatus -ErrorAction Stop).RealTimeProtectionEnabled } catch {}
$rdp = $null
try { $rdp = (Get-ItemProperty 'HKLM:\System\CurrentControlSet\Control\Terminal Server' -ErrorAction Stop).fDenyTSConnections -eq 0 } catch {}
$ssh = $false
try { $ssh = (Get-Service sshd -ErrorAction Stop).Status -eq 'Running' } catch {}
[pscustomobject]@{ Firewall = [bool]($profiles.Count -gt 0 -and ($profiles | Where-Object { -not $_.Enabled }).Count -eq 0); Defender = $defender; RemoteAccess = [bool]($rdp -or $ssh) } | ConvertTo-Json -Compress
"""
    result = run_command(["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", script], timeout=6)
    if not result or result[0] != 0:
        return [
            _check("firewall", "unknown", "Status Windows Firewall tidak tersedia"),
            _check("endpointProtection", "unknown", "Status Microsoft Defender tidak tersedia"),
            _check("remoteAccess", "unknown", "Status RDP/SSH tidak tersedia"),
        ]
    try:
        values = json.loads(result[1])
    except (TypeError, json.JSONDecodeError):
        values = {}
    def state(value):
        return "active" if value is True else "inactive" if value is False else "unknown"
    return [
        _check("firewall", state(values.get("Firewall")), "Windows Firewall semua profil"),
        _check("endpointProtection", state(values.get("Defender")), "Microsoft Defender real-time protection"),
        _check("remoteAccess", state(values.get("RemoteAccess")), "RDP atau layanan OpenSSH"),
    ]


def collect_security_snapshot(system_name=None, run_command=_run):
    system_name = system_name or platform.system()
    checks = _windows_checks(run_command) if system_name == "Windows" else _linux_checks(run_command)
    return {
        "checkedAt": datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z"),
        "checks": checks,
    }
