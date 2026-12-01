<?php

declare(strict_types=1);

/**
 * Shared directory for the topbar smart dial, the My Phone dialer and the
 * contact cards. Contacts are active extensions plus phonebook numbers; the
 * status vocabulary matches the Team Dashboard wallboard:
 * available / on_call / ringing / in_chat / paused / offline / unknown.
 *
 * Presence is read from the PJSIP endpoint helper (and the local chat service
 * when it is running) and cached for a few seconds because the topbar asks on
 * every keystroke.
 */
final class DirectoryService
{
    public const PRESENCE_TTL = 8;
    public const MAX_SPEED_DIALS = 8;

    /**
     * @return array{contacts: list<array<string, mixed>>, query: string}
     */
    public static function search(string $query = '', int $limit = 40): array
    {
        $query = trim($query);
        $limit = max(1, min(100, $limit));
        $contacts = [];
        $seen = [];
        $presence = self::presence();

        $sql = "SELECT id, extension, full_name, role
                FROM sys_users
                WHERE is_active = 1 AND extension IS NOT NULL AND extension <> ''
                  AND (extension_type IS NULL OR extension_type <> 'fax')";
        $params = [];
        if ($query !== '') {
            $like = '%' . self::escapeLike($query) . '%';
            $sql .= ' AND (full_name LIKE ? OR extension LIKE ?)';
            $params = [$like, $like];
        }
        $sql .= ' ORDER BY full_name ASC, extension ASC LIMIT ' . $limit;
        try {
            $stmt = getDB()->prepare($sql);
            $stmt->execute($params);
            foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
                $ext = trim((string) $row['extension']);
                if ($ext === '' || isset($seen['ext:' . $ext])) {
                    continue;
                }
                $seen['ext:' . $ext] = true;
                $contacts[] = [
                    'key' => 'ext:' . $ext,
                    'type' => 'extension',
                    'name' => trim((string) $row['full_name']) !== '' ? (string) $row['full_name'] : $ext,
                    'extension' => $ext,
                    'number' => $ext,
                    'label' => 'Ext ' . $ext,
                    'role' => (string) $row['role'],
                    'status' => $presence[$ext] ?? 'unknown',
                ];
            }
        } catch (Throwable $e) {
            error_log('smart-dial directory (extensions): ' . $e->getMessage());
        }

        if ($query !== '') {
            try {
                $like = '%' . self::escapeLike($query) . '%';
                $stmt = getDB()->prepare(
                    "SELECT c.id AS contact_id, c.display_name, c.first_name, c.last_name, n.label, n.number
                     FROM phonebook_contacts c
                     JOIN phonebook_numbers n ON n.contact_id = c.id
                     WHERE (c.display_name LIKE ? OR CONCAT_WS(' ', c.first_name, c.last_name) LIKE ? OR n.number LIKE ?)
                     ORDER BY c.display_name ASC, n.sort ASC, n.id ASC
                     LIMIT " . $limit
                );
                $stmt->execute([$like, $like, $like]);
                foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
                    $number = trim((string) $row['number']);
                    if ($number === '' || isset($seen['num:' . $number])) {
                        continue;
                    }
                    // An extension with the same digits wins over the phonebook row.
                    $digits = preg_replace('/\D+/', '', $number) ?? '';
                    if ($digits !== '' && isset($seen['ext:' . $digits])) {
                        continue;
                    }
                    $seen['num:' . $number] = true;
                    $name = trim((string) $row['display_name']);
                    if ($name === '') {
                        $name = trim($row['first_name'] . ' ' . $row['last_name']);
                    }
                    if ($name === '') {
                        $name = $number;
                    }
                    $label = trim((string) $row['label']);
                    $contacts[] = [
                        'key' => 'num:' . $number,
                        'type' => 'contact',
                        'name' => $name,
                        'extension' => '',
                        'number' => $number,
                        'label' => $label !== '' ? $label : $number,
                        'role' => '',
                        'status' => 'unknown',
                    ];
                }
            } catch (Throwable $e) {
                error_log('smart-dial directory (phonebook): ' . $e->getMessage());
            }
        }

        return ['contacts' => $contacts, 'query' => $query];
    }

    /** Resolve one saved speed-dial key to a contact. */
    public static function lookup(string $key): ?array
    {
        if (str_starts_with($key, 'ext:')) {
            $ext = preg_replace('/\D+/', '', substr($key, 4)) ?? '';
            if ($ext === '') {
                return null;
            }
            $result = self::search($ext, 10);
            foreach ($result['contacts'] as $contact) {
                if (($contact['extension'] ?? '') === $ext) {
                    return $contact;
                }
            }
            return null;
        }
        if (str_starts_with($key, 'num:')) {
            $number = trim(substr($key, 4));
            if ($number === '') {
                return null;
            }
            try {
                $stmt = getDB()->prepare(
                    "SELECT c.display_name, c.first_name, c.last_name, n.label, n.number
                     FROM phonebook_numbers n
                     JOIN phonebook_contacts c ON c.id = n.contact_id
                     WHERE n.number = ? ORDER BY n.sort ASC, n.id ASC LIMIT 1"
                );
                $stmt->execute([$number]);
                $row = $stmt->fetch(PDO::FETCH_ASSOC);
                if ($row) {
                    $name = trim((string) $row['display_name']);
                    if ($name === '') {
                        $name = trim($row['first_name'] . ' ' . $row['last_name']);
                    }
                    return [
                        'key' => $key,
                        'type' => 'contact',
                        'name' => $name !== '' ? $name : $number,
                        'extension' => '',
                        'number' => (string) $row['number'],
                        'label' => trim((string) $row['label']) !== '' ? (string) $row['label'] : (string) $row['number'],
                        'role' => '',
                        'status' => 'unknown',
                    ];
                }
            } catch (Throwable $e) {
                // Fall through to a generic number.
            }
            $result = self::search($number, 10);
            foreach ($result['contacts'] as $contact) {
                if (($contact['number'] ?? '') === $number) {
                    return $contact;
                }
            }
            return [
                'key' => $key,
                'type' => 'contact',
                'name' => $number,
                'extension' => '',
                'number' => $number,
                'label' => $number,
                'role' => '',
                'status' => 'unknown',
            ];
        }
        return null;
    }

    /** @return list<array<string, mixed>> */
    public static function speedDials(int $userId): array
    {
        $raw = getSystemSetting('smart_dial_pins_' . $userId, '');
        $keys = json_decode($raw !== '' ? $raw : '[]', true);
        if (!is_array($keys)) {
            return [];
        }
        $contacts = [];
        foreach (array_slice($keys, 0, self::MAX_SPEED_DIALS) as $key) {
            if (!is_string($key)) {
                continue;
            }
            $contact = self::lookup($key);
            if ($contact !== null) {
                $contacts[] = $contact;
            }
        }
        return $contacts;
    }

    /**
     * Add or remove a speed dial; returns the full list after the change.
     *
     * @return list<array<string, mixed>>
     */
    public static function toggleSpeedDial(int $userId, string $key): array
    {
        if (!preg_match('/^(ext|num):[+0-9 ()-]{1,30}$/', $key)) {
            throw new InvalidArgumentException('Unknown contact.');
        }
        $contact = self::lookup($key);
        if ($contact === null) {
            throw new InvalidArgumentException('Contact not found.');
        }
        $raw = getSystemSetting('smart_dial_pins_' . $userId, '');
        $keys = json_decode($raw !== '' ? $raw : '[]', true);
        if (!is_array($keys)) {
            $keys = [];
        }
        $keys = array_values(array_filter($keys, static fn($value): bool => is_string($value)));
        $index = array_search($key, $keys, true);
        if ($index !== false) {
            array_splice($keys, (int) $index, 1);
        } else {
            if (count($keys) >= self::MAX_SPEED_DIALS) {
                throw new InvalidArgumentException('Speed dial is full (8). Remove one first.');
            }
            $keys[] = $key;
        }
        setSystemSetting('smart_dial_pins_' . $userId, json_encode(array_values($keys), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
        return self::speedDials($userId);
    }

    /** @return array<string, string> extension => available|on_call|ringing|in_chat|paused|offline|unknown */
    private static function presence(): array
    {
        $cached = getSystemSetting('smart_dial_presence', '');
        $decoded = $cached !== '' ? json_decode($cached, true) : null;
        if (is_array($decoded) && (int) ($decoded['ts'] ?? 0) >= time() - self::PRESENCE_TTL && is_array($decoded['map'] ?? null)) {
            return $decoded['map'];
        }

        $map = [];
        try {
            require_once dirname(__DIR__) . '/asterisk_helper.php';
            if (class_exists('AsteriskHelper') && method_exists('AsteriskHelper', 'getPJSIPStatuses')) {
                $statuses = AsteriskHelper::getPJSIPStatuses();
                $rows = getDB()->query("SELECT extension FROM sys_users
                    WHERE is_active = 1 AND extension IS NOT NULL AND extension <> ''")->fetchAll(PDO::FETCH_COLUMN);
                foreach ($rows as $ext) {
                    $ext = trim((string) $ext);
                    if ($ext === '') {
                        continue;
                    }
                    $map[$ext] = self::statusFromEndpoints($ext, is_array($statuses) ? $statuses : []);
                }
            }
        } catch (Throwable $e) {
            error_log('smart-dial presence: ' . $e->getMessage());
        }

        // The local chat service knows who has the chat open; use it when present.
        try {
            $chatOnline = self::chatOnline();
            if ($chatOnline !== []) {
                foreach ($map as $ext => $status) {
                    if ($status === 'available' && isset($chatOnline[$ext])) {
                        $map[$ext] = 'in_chat';
                    }
                }
            }
        } catch (Throwable $e) {
            // Chat is optional.
        }

        try {
            setSystemSetting('smart_dial_presence', json_encode(['ts' => time(), 'map' => $map], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
        } catch (Throwable $e) {
            // A failed cache write must not break the directory.
        }
        return $map;
    }

    /** @param array<string, string> $statuses */
    private static function statusFromEndpoints(string $ext, array $statuses): string
    {
        $found = false;
        $idle = false;
        $busy = false;
        $ringing = false;
        $down = true;
        foreach ([$ext . '-sip', $ext . '-webrtc', $ext . '-mob-webrtc', $ext] as $key) {
            if (!isset($statuses[$key])) {
                continue;
            }
            $found = true;
            $raw = strtolower((string) $statuses[$key]);
            if (str_contains($raw, 'not in use')) {
                $idle = true;
            } elseif (str_contains($raw, 'in use') || str_contains($raw, 'busy')) {
                $busy = true;
            }
            if (str_contains($raw, 'ring')) {
                $ringing = true;
            }
            if (!str_contains($raw, 'unavailable') && !str_contains($raw, 'unreachable')) {
                $down = false;
            }
        }
        if (!$found) {
            return 'offline';
        }
        if ($busy) {
            return 'on_call';
        }
        if ($ringing) {
            return 'ringing';
        }
        if ($idle) {
            return 'available';
        }
        return $down ? 'offline' : 'unknown';
    }

    /** @return array<string, true> extension => true */
    private static function chatOnline(): array
    {
        require_once dirname(__DIR__) . '/services/FileStorageService.php';
        if (!class_exists('FileStorageService') || !method_exists('FileStorageService', 'internalToken')) {
            return [];
        }
        $token = (string) FileStorageService::internalToken();
        if ($token === '') {
            return [];
        }
        $ctx = stream_context_create([
            'http' => [
                'timeout' => 0.5,
                'ignore_errors' => true,
                'header' => "X-AiPBX-Internal: {$token}\r\n",
            ],
        ]);
        $answer = @file_get_contents('http://127.0.0.1:8086/api/internal/presence', false, $ctx);
        if ($answer === false) {
            return [];
        }
        $json = json_decode((string) $answer, true);
        if (!is_array($json) || empty($json['online']) || !is_array($json['online'])) {
            return [];
        }
        $online = [];
        foreach ($json['online'] as $ext) {
            $online[(string) $ext] = true;
        }
        return $online;
    }

    private static function escapeLike(string $value): string
    {
        return addcslashes($value, "\\%_");
    }
}
