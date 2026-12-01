/**
 * One name-or-number matcher for the topbar quick dial, the My Phone dialer
 * and the directory cards. The server endpoint returns extensions + phonebook
 * numbers with the same presence vocabulary as the Team Dashboard.
 */
(function () {
    'use strict';

    const ENDPOINT = '/api/directory.php';
    const SPEED_ENDPOINT = '/api/speed_dials.php';
    const CACHE_MS = 6000;
    const cache = new Map();
    const inflight = new Map();

    const STATUS_LABELS = {
        available: 'Available',
        on_call: 'On call',
        ringing: 'Ringing',
        in_chat: 'In chat',
        paused: 'Paused',
        offline: 'Offline',
        unknown: 'Unknown',
    };
    const STATUS_CLASSES = {
        available: 'is-available',
        on_call: 'is-on-call',
        ringing: 'is-ringing',
        in_chat: 'is-in-chat',
        paused: 'is-paused',
        offline: 'is-offline',
        unknown: 'is-unknown',
    };

    function esc(value) {
        return String(value === null || value === undefined ? '' : value).replace(/[&<>"']/g, function (ch) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
        });
    }

    function normalizeDigits(value) {
        return String(value === null || value === undefined ? '' : value).replace(/[^\d+*#]/g, '');
    }

    function formatNumber(value) {
        const raw = String(value === null || value === undefined ? '' : value).trim();
        const hasPlus = raw.startsWith('+');
        const digits = raw.replace(/\D/g, '');
        const symbols = raw.replace(/[\d\s()+-]/g, '');
        if (digits === '') {
            return raw.replace(/[^\d+*#]/g, '');
        }
        let formatted = digits;
        if (hasPlus) {
            formatted = digits.length >= 11
                ? '+' + digits.slice(0, 2) + ' ' + digits.slice(2, 4) + ' ' + digits.slice(4, 7) + ' ' + digits.slice(7)
                : '+' + digits;
        } else if (digits.length === 10) {
            formatted = digits.slice(0, 3) + ' ' + digits.slice(3, 6) + ' ' + digits.slice(6);
        } else if (digits.length === 9) {
            formatted = digits.slice(0, 2) + ' ' + digits.slice(2, 5) + ' ' + digits.slice(5);
        } else if (digits.length === 7) {
            formatted = digits.slice(0, 3) + ' ' + digits.slice(3);
        }
        return formatted + symbols;
    }

    function statusKey(contact) {
        return (contact && STATUS_LABELS[contact.status]) ? contact.status : 'unknown';
    }

    function statusLabel(key) {
        return STATUS_LABELS[key] || STATUS_LABELS.unknown;
    }

    function statusClass(key) {
        return STATUS_CLASSES[key] || STATUS_CLASSES.unknown;
    }

    function contactMeta(contact) {
        if (!contact) return '';
        if (contact.extension) return 'Ext ' + contact.extension;
        return contact.label || contact.number || '';
    }

    function initials(name) {
        const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
        if (!parts.length) return '#';
        const first = parts[0].charAt(0);
        const last = parts.length > 1 ? parts[parts.length - 1].charAt(0) : '';
        return (first + last).toUpperCase();
    }

    function avatarClass(seed) {
        let hash = 0;
        const text = String(seed || '');
        for (let i = 0; i < text.length; i++) {
            hash = ((hash << 5) - hash + text.charCodeAt(i)) | 0;
        }
        return 'sd-avatar-c' + (Math.abs(hash) % 5);
    }

    function dotHtml(key) {
        return '<span class="sd-presence-dot ' + statusClass(key) + '" aria-hidden="true"></span>';
    }

    /** Search extensions + phonebook. Returns a promise of the contact list. */
    function search(query) {
        const q = String(query || '').trim();
        const key = q.toLowerCase();
        const hit = cache.get(key);
        if (hit && Date.now() - hit.at < CACHE_MS) {
            return Promise.resolve(hit.data);
        }
        if (inflight.has(key)) {
            return inflight.get(key);
        }
        const promise = fetch(ENDPOINT + '?q=' + encodeURIComponent(q), {
            credentials: 'same-origin',
            headers: { 'Accept': 'application/json' },
        })
            .then(function (response) {
                if (!response.ok) throw new Error('directory');
                return response.json();
            })
            .then(function (data) {
                if (!data || data.success !== true || !Array.isArray(data.contacts)) {
                    throw new Error('directory');
                }
                cache.set(key, { at: Date.now(), data: data.contacts });
                return data.contacts;
            })
            .finally(function () {
                inflight.delete(key);
            });
        inflight.set(key, promise);
        return promise;
    }

    /** Exact extension/number lookup used by the dialer header. */
    function lookup(query) {
        const q = String(query || '').trim();
        if (q === '') return Promise.resolve(null);
        const digits = normalizeDigits(q).replace(/[^0-9+]/g, '');
        const find = function (contacts) {
            for (let i = 0; i < contacts.length; i++) {
                const contact = contacts[i];
                if (contact.extension && contact.extension === q) return contact;
                if (contact.number && contact.number === q) return contact;
                if (contact.number && normalizeDigits(contact.number).replace(/[^0-9+]/g, '') === digits) return contact;
            }
            return null;
        };
        return search(q).then(function (contacts) {
            const found = find(contacts);
            if (found) return found;
            const formatted = formatNumber(q);
            if (formatted === q) return null;
            return search(formatted).then(find);
        });
    }

    /**
     * Render the topbar autocomplete rows. The existing keydown handler reads
     * .header-autocomplete-item[data-ext]; onPick is called on click.
     */
    function renderAutocomplete(container, contacts, onPick) {
        if (!container) return;
        if (!contacts || contacts.length === 0) {
            container.style.display = 'none';
            container.innerHTML = '';
            return;
        }
        container.innerHTML = contacts.map(function (contact) {
            const key = statusKey(contact);
            const target = contact.extension || contact.number || '';
            return '<div class="header-autocomplete-item" data-ext="' + esc(target) + '" data-key="' + esc(contact.key) + '" role="option">'
                + dotHtml(key)
                + '<span class="sd-result-text"><strong>' + esc(contact.name) + '</strong>'
                + '<small>' + esc(contactMeta(contact)) + ' · ' + esc(statusLabel(key)) + '</small></span>'
                + '<span class="sd-result-call" aria-hidden="true"><i class="fas fa-phone"></i></span>'
                + '</div>';
        }).join('');
        container.style.display = 'block';
        Array.prototype.forEach.call(container.querySelectorAll('.header-autocomplete-item'), function (row) {
            row.addEventListener('click', function () {
                const contact = contacts.find(function (c) { return c.key === row.getAttribute('data-key'); });
                if (contact && typeof onPick === 'function') onPick(contact);
            });
        });
    }

    function speedDials() {
        return fetch(SPEED_ENDPOINT, {
            credentials: 'same-origin',
            headers: { 'Accept': 'application/json' },
        }).then(function (response) {
            return response.json();
        }).then(function (data) {
            return (data && data.success && Array.isArray(data.speed_dials)) ? data.speed_dials : [];
        });
    }

    function toggleSpeedDial(key) {
        const body = new URLSearchParams({ action: 'toggle', key: key, csrf_token: window.CSRF_TOKEN || '' });
        return fetch(SPEED_ENDPOINT, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Accept': 'application/json' },
            body: body,
        }).then(function (response) {
            return response.json().then(function (data) {
                if (!response.ok || !data.success) {
                    throw new Error(data && data.error ? data.error : 'Could not update the speed dial.');
                }
                return Array.isArray(data.speed_dials) ? data.speed_dials : [];
            });
        });
    }

    window.SmartDial = {
        search: search,
        lookup: lookup,
        formatNumber: formatNumber,
        normalizeDigits: normalizeDigits,
        contactMeta: contactMeta,
        statusKey: statusKey,
        statusLabel: statusLabel,
        statusClass: statusClass,
        dotHtml: dotHtml,
        initials: initials,
        avatarClass: avatarClass,
        renderAutocomplete: renderAutocomplete,
        speedDials: speedDials,
        toggleSpeedDial: toggleSpeedDial,
        esc: esc,
    };
})();
