<?php

declare(strict_types=1);

/**
 * Per-user speed dials for the My Phone dialer. GET lists; POST toggles one
 * key ('ext:1002' or 'num:+2782...') after the session CSRF check.
 */
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

require_once __DIR__ . '/_bootstrap.php';
require_once __DIR__ . '/../src/services/DirectoryService.php';

$user = getCurrentUser();
if ($user === null) {
    http_response_code(401);
    echo json_encode(['success' => false, 'error' => 'Sign in first.']);
    exit;
}
if (!hasModulePermission('my_phone', 'view')) {
    http_response_code(403);
    echo json_encode(['success' => false, 'error' => 'You do not have access to My Phone.']);
    exit;
}

$userId = (int) ($user['id'] ?? 0);
$action = (string) ($_POST['action'] ?? $_GET['action'] ?? 'list');

try {
    if ($action === 'toggle') {
        if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
            http_response_code(405);
            echo json_encode(['success' => false, 'error' => 'POST required.']);
            exit;
        }
        if (!verifyCSRFToken((string) ($_POST['csrf_token'] ?? ''))) {
            http_response_code(403);
            echo json_encode(['success' => false, 'error' => 'Session expired. Reload the page.']);
            exit;
        }
        $list = DirectoryService::toggleSpeedDial($userId, (string) ($_POST['key'] ?? ''));
        echo json_encode(['success' => true, 'speed_dials' => $list], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        exit;
    }

    echo json_encode([
        'success' => true,
        'speed_dials' => DirectoryService::speedDials($userId),
    ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
} catch (InvalidArgumentException $e) {
    http_response_code(422);
    echo json_encode(['success' => false, 'error' => $e->getMessage()]);
} catch (Throwable $e) {
    error_log('smart-dial speed dials: ' . $e->getMessage());
    http_response_code(500);
    echo json_encode(['success' => false, 'error' => 'Could not save the speed dial.']);
}
