CREATE TABLE IF NOT EXISTS monitored_sources (
  source_id VARCHAR(64) PRIMARY KEY,
  display_name VARCHAR(120) NOT NULL,
  source_kind ENUM('windows', 'linux') NOT NULL,
  hostname VARCHAR(255) NULL,
  platform VARCHAR(80) NULL,
  os_name VARCHAR(120) NULL,
  os_version VARCHAR(120) NULL,
  logical_cpu_count SMALLINT UNSIGNED NULL,
  disk_mount VARCHAR(255) NULL,
  last_received_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
);

CREATE TABLE IF NOT EXISTS metric_samples (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  source_id VARCHAR(64) NOT NULL,
  sampled_at DATETIME(3) NOT NULL,
  received_at DATETIME(3) NOT NULL,
  cpu_percent DECIMAL(5,2) NOT NULL,
  memory_used_bytes BIGINT UNSIGNED NOT NULL,
  memory_total_bytes BIGINT UNSIGNED NOT NULL,
  disk_mount VARCHAR(255) NOT NULL,
  disk_used_bytes BIGINT UNSIGNED NOT NULL,
  disk_total_bytes BIGINT UNSIGNED NOT NULL,
  network_rx_mbps DECIMAL(16,6) NULL,
  network_tx_mbps DECIMAL(16,6) NULL,
  network_interfaces TEXT NULL,
  temperature_c DECIMAL(5,2) NULL,
  temperature_sensor VARCHAR(255) NULL,
  UNIQUE KEY uq_source_sample (source_id, sampled_at),
  KEY ix_source_sampled (source_id, sampled_at),
  KEY ix_retention (sampled_at),
  CONSTRAINT fk_samples_source FOREIGN KEY (source_id) REFERENCES monitored_sources(source_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS users (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  nip VARCHAR(40) NOT NULL DEFAULT '',
  name VARCHAR(160) NOT NULL,
  username VARCHAR(80) NOT NULL UNIQUE,
  email VARCHAR(190) NOT NULL DEFAULT '',
  password_hash VARCHAR(100) NOT NULL,
  role ENUM('Administrator', 'Operator', 'Manajer') NOT NULL DEFAULT 'Operator',
  status ENUM('Aktif', 'Nonaktif') NOT NULL DEFAULT 'Aktif',
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
);

CREATE TABLE IF NOT EXISTS metric_thresholds (
  metric ENUM('cpu', 'ram', 'disk') PRIMARY KEY,
  warn TINYINT UNSIGNED NOT NULL,
  crit TINYINT UNSIGNED NOT NULL,
  CONSTRAINT chk_threshold_order CHECK (warn > 0 AND warn < crit AND crit <= 100)
);

CREATE TABLE IF NOT EXISTS rack_metadata (
  source_id VARCHAR(64) NOT NULL PRIMARY KEY,
  rack_name VARCHAR(120) NOT NULL,
  location VARCHAR(160) NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  CONSTRAINT fk_rack_source FOREIGN KEY (source_id) REFERENCES monitored_sources(source_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS security_snapshots (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  source_id VARCHAR(64) NOT NULL,
  checked_at DATETIME(3) NOT NULL,
  checks JSON NOT NULL,
  UNIQUE KEY uq_security_source_check (source_id, checked_at),
  KEY ix_security_source_checked (source_id, checked_at),
  CONSTRAINT fk_security_source FOREIGN KEY (source_id) REFERENCES monitored_sources(source_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS alert_states (
  source_id VARCHAR(64) NOT NULL,
  alert_key VARCHAR(80) NOT NULL,
  metric ENUM('cpu', 'ram', 'disk', 'source') NOT NULL,
  severity ENUM('warning', 'critical') NOT NULL,
  state ENUM('active', 'resolved') NOT NULL,
  current_value DECIMAL(16,6) NULL,
  message VARCHAR(255) NOT NULL,
  opened_at DATETIME(3) NOT NULL,
  changed_at DATETIME(3) NOT NULL,
  resolved_at DATETIME(3) NULL,
  PRIMARY KEY (source_id, alert_key),
  KEY ix_alert_state_active (state, severity, changed_at),
  CONSTRAINT fk_alert_state_source FOREIGN KEY (source_id) REFERENCES monitored_sources(source_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS alert_events (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  source_id VARCHAR(64) NOT NULL,
  alert_key VARCHAR(80) NOT NULL,
  metric ENUM('cpu', 'ram', 'disk', 'source') NOT NULL,
  event_type ENUM('opened', 'severity_changed', 'resolved') NOT NULL,
  severity ENUM('warning', 'critical') NOT NULL,
  current_value DECIMAL(16,6) NULL,
  message VARCHAR(255) NOT NULL,
  occurred_at DATETIME(3) NOT NULL,
  KEY ix_alert_events_time (occurred_at),
  KEY ix_alert_events_source_time (source_id, occurred_at),
  CONSTRAINT fk_alert_event_source FOREIGN KEY (source_id) REFERENCES monitored_sources(source_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS status_thresholds (
  id TINYINT UNSIGNED PRIMARY KEY,
  fresh_ms INT UNSIGNED NOT NULL,
  stale_ms INT UNSIGNED NOT NULL,
  CONSTRAINT chk_status_order CHECK (fresh_ms >= 1000 AND fresh_ms < stale_ms)
);

CREATE TABLE IF NOT EXISTS agent_sources (
  source_id VARCHAR(64) NOT NULL PRIMARY KEY,
  token_hash VARCHAR(100) NOT NULL,
  created_by BIGINT UNSIGNED NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT fk_agent_source FOREIGN KEY (source_id) REFERENCES monitored_sources(source_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS audit_log (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  actor_user_id BIGINT UNSIGNED NULL,
  actor_username VARCHAR(80) NOT NULL,
  action VARCHAR(60) NOT NULL,
  target VARCHAR(120) NOT NULL DEFAULT '',
  detail JSON NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY ix_audit_created (created_at)
);

CREATE TABLE IF NOT EXISTS database_experiment_samples (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  database_name VARCHAR(64) NOT NULL,
  sampled_at DATETIME(3) NOT NULL,
  reachable BOOLEAN NOT NULL,
  latency_ms DECIMAL(10,2) NULL,
  size_bytes BIGINT UNSIGNED NULL,
  table_count INT UNSIGNED NULL,
  error_message VARCHAR(255) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY ix_db_experiment_sampled (sampled_at),
  KEY ix_db_experiment_name_time (database_name, sampled_at)
);

INSERT IGNORE INTO status_thresholds (id, fresh_ms, stale_ms) VALUES (1, 5000, 30000);

INSERT IGNORE INTO monitored_sources (source_id, display_name, source_kind, disk_mount)
VALUES ('windows-laptop', 'Laptop Windows', 'windows', 'C:\\'),
       ('debian-vm', 'VM Debian', 'linux', '/'),
       ('ubuntu-web', 'Ubuntu Server Web', 'linux', '/'),
       ('ubuntu-db', 'Ubuntu Server Database', 'linux', '/');

INSERT IGNORE INTO metric_thresholds (metric, warn, crit)
VALUES ('cpu', 80, 90), ('ram', 80, 90), ('disk', 80, 90);
