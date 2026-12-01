<?php

declare(strict_types=1);

/**
 * Counts for the My Phone sidebar items. Both reads are cached for a minute
 * because the sidebar is rendered on every page.
 */
final class PhoneNavigationService
{
    public static function badges(array $user): array
    {
        $empty = ['missed' => 0, 'voicemail' => 0];
        $userId = (int) ($user['id'] ?? 0);
        $ext = trim((string) ($user['extension'] ?? ''));
        if ($userId <= 0 || $ext === '' || !function_exists('hasModulePermission') || !hasModulePermission('my_phone', 'view')) {
            return $empty;
        }

        $cached = getSystemSetting('phone_nav_badges_' . $userId, '');
        $decoded = $cached !== '' ? json_decode($cached, true) : null;
        if (is_array($decoded) && (int) ($decoded['ts'] ?? 0) >= time() - 60) {
            return [
                'missed' => (int) ($decoded['missed'] ?? 0),
                'voicemail' => (int) ($decoded['voicemail'] ?? 0),
            ];
        }

        $missed = 0;
        $voicemail = 0;
        try {
            require_once dirname(__DIR__) . '/core/BaseRepository.php';
            require_once dirname(__DIR__) . '/repositories/MyPhoneRepository.php';
            $stats = MyPhoneRepository::getCallStats($ext, $userId);
            $missed = (int) ($stats['missed_calls'] ?? 0);
        } catch (Throwable $e) {
            // The badge stays zero rather than breaking the sidebar.
        }
        try {
            require_once dirname(__DIR__) . '/services/VoicemailService.php';
            foreach (VoicemailService::getVoicemailMessages($ext) as $message) {
                if ((string) ($message['folder'] ?? '') === 'INBOX') {
                    $voicemail++;
                }
            }
        } catch (Throwable $e) {
            // Spool unreadable (or no voicemail): no badge.
        }

        try {
            setSystemSetting('phone_nav_badges_' . $userId, json_encode([
                'ts' => time(),
                'missed' => $missed,
                'voicemail' => $voicemail,
            ]));
        } catch (Throwable $e) {
            // A cache write failure is harmless.
        }

        return ['missed' => $missed, 'voicemail' => $voicemail];
    }
}
