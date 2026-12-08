CREATE DATABASE IF NOT EXISTS relaydock_test
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

GRANT ALL PRIVILEGES ON relaydock_test.* TO 'relaydock'@'%';
FLUSH PRIVILEGES;
