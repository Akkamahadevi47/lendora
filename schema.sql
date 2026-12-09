CREATE DATABASE IF NOT EXISTS lendora;
USE lendora;


CREATE TABLE IF NOT EXISTS users (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(254) NOT NULL UNIQUE,
  password_hash CHAR(128) NOT NULL,
  password_salt CHAR(32) NOT NULL,
  visitor_id VARCHAR(100) NOT NULL UNIQUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS auth_sessions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at TIMESTAMP NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_auth_sessions_user (user_id),
  INDEX idx_auth_sessions_expiry (expires_at),
  CONSTRAINT fk_auth_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS items (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(180) NOT NULL,
  category VARCHAR(80) NOT NULL,
  description TEXT NOT NULL,
  item_condition VARCHAR(40) NOT NULL,
  availability VARCHAR(80) NOT NULL,
  image MEDIUMTEXT,
  owner_name VARCHAR(120) NOT NULL,
  owner_contact VARCHAR(180) NOT NULL,
  owner_visitor_id VARCHAR(100) NOT NULL,
  location_name VARCHAR(180) NOT NULL,
  latitude DECIMAL(10,7) NULL,
  longitude DECIMAL(10,7) NULL,
  rate_per_day DECIMAL(10,2) NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_items_owner (owner_visitor_id),
  INDEX idx_items_category_created (category, created_at)
);

CREATE TABLE IF NOT EXISTS borrow_requests (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  item_id BIGINT UNSIGNED NOT NULL,
  owner_visitor_id VARCHAR(100) NOT NULL,
  borrower_visitor_id VARCHAR(100) NOT NULL,
  borrower_name VARCHAR(120) NOT NULL,
  borrower_contact VARCHAR(180) NOT NULL,
  start_date DATE NOT NULL,
  duration_days INT NOT NULL,
  end_date DATE NOT NULL,
  rate_per_day DECIMAL(10,2) NOT NULL DEFAULT 0,
  total_amount DECIMAL(10,2) NOT NULL DEFAULT 0,
  payment_method VARCHAR(80) NOT NULL,
  payment_reference VARCHAR(180),
  handoff_location VARCHAR(180) NOT NULL,
  borrower_latitude DECIMAL(10,7) NULL,
  borrower_longitude DECIMAL(10,7) NULL,
  status ENUM('pending','accepted','rejected') NOT NULL DEFAULT 'pending',
  returned TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_requests_owner (owner_visitor_id, created_at),
  INDEX idx_requests_borrower (borrower_visitor_id, created_at),
  CONSTRAINT fk_requests_item FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE CASCADE
);
