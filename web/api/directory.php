<?php

declare(strict_types=1);

/**
 * Live directory for the topbar smart dial and the My Phone dialer.
 * GET ?q=name-or-number — returns extensions and phonebook numbers with the
 * shared presence vocabulary (available / on_call / ringing / in_chat /
 * paused / offline / unknown).
 */
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

require_once __DIR__ . '/_bootstrap.php';
require_once __DIR__ . '/../src/services/DirectoryService.php';

$query = trim((string) ($_GET['q'] ?? ''));
try {
    $result = DirectoryService::search($query);
    echo json_encode(['success' => true] + $result, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
} catch (Throwable $e) {
    error_log('smart-dial directory: ' . $e->getMessage());
    http_response_code(500);
    echo json_encode(['success' => false, 'error' => 'The directory is unavailable right now.']);
}
