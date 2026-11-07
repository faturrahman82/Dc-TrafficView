export const fleet = [
  ['windows-laptop', 'Laptop Windows', 'collector', 'Windows', null],
  ['debian-vm', 'VM Debian', 'collector', 'Debian', null],
  ['ubuntu-web', 'Ubuntu Server Web', 'collector', 'Ubuntu', null],
  ['ubuntu-db', 'Ubuntu Server Database', 'collector', 'Ubuntu', null],
  ['proxmox-home', 'Proxmox home', 'proxmox', 'Proxmox VE', null],
  ['proxmox-lxc-101', 'ubuntu-server', 'proxmox', null, 'proxmox-home'],
  ['proxmox-lxc-103', 'hermes-agent', 'proxmox', null, 'proxmox-home'],
  ['hmps-vps', 'VPS HMPS', 'hmon', 'Ubuntu', null],
].map(([id, name, provider, osName, parentId], index) => ({
  id, name, provider, osName, parentId, hostname: name, status: index === 6 ? 'berhenti' : index === 1 ? 'terputus' : 'terbaru',
  runtimeState: index === 6 ? 'stopped' : 'running', collectionStatus: 'terbaru',
  capabilities: { cpu: true, ram: true, disk: true, network: true, temperature: index === 0 || index === 4 },
  sample: { cpuPercent: index === 6 ? null : 12, memoryPercent: 45, diskPercent: 30, memoryUsedBytes: 100, memoryTotalBytes: 200, temperatureC: index === 4 ? 70 : null },
}))
