/* Page script of templates/views/my_phone/index.php */

/**
 * My Phone page JS functions
 */
/** Opens a tab from a button elsewhere on the page (uiTabs, shared switching). */
function switchMyPhoneTab(tabName) {
    const btn = document.querySelector('.ui-tab[data-tab="' + tabName + '"]') || document.querySelector('.ui-tab[data-tab="history"]');
    if (btn) UIHelper.selectTab(btn);
}

/** A tab was opened: keep it in the address and for the next visit; Settings lists the audio devices. */
function onMyPhoneTab(e) {
    if (!document.getElementById("tab-pane-history")) return;
    const tabName = e.detail;
    const urlParams = new URLSearchParams(window.location.search);
    if (tabName === "history") urlParams.delete("tab"); else urlParams.set("tab", tabName);
    const queryStr = urlParams.toString();
    history.replaceState(null, "", "/my-phone" + (queryStr ? "?" + queryStr : ""));
    try { localStorage.setItem("my_phone_active_tab", tabName); } catch (err) {}
    if (tabName === "settings" && typeof loadMyPhoneAudioDevices === "function") {
        loadMyPhoneAudioDevices();
    }
}
// Once: the page script runs again on every visit through the page router.
if (!window.myPhoneTabListener) {
    window.myPhoneTabListener = true;
    document.addEventListener("tabchange", onMyPhoneTab);
}

function deleteVoicemailMessage(msgId) {
    if (!confirm(__('js.my_phone.vm_delete_confirm'))) return;
    const form = new FormData();
    form.append('csrf_token', window.CSRF_TOKEN);
    form.append('action', 'delete');
    form.append('ext', window.CURRENT_USER_EXT);
    form.append('msg_id', msgId);

    fetch('/api/voicemail.php', { method: 'POST', body: form })
        .then(r => r.json())
        .then(data => {
            if (data.success) {
                location.reload();
            } else {
                alert(data.error || __('js.common.delete_failed'));
            }
        })
        .catch(() => alert(__('js.common.connection_error')));
}

function setMyPhoneFilter(filterVal) {
    const input = document.getElementById("myPhoneFilterInput");
    const form = document.getElementById("myPhoneFilterForm");
    if (input && form) {
        input.value = filterVal;
        form.submit();
    }
}

function callTargetNumber(number) {
    if (!number) return;
    number = String(number).replace(/[^\d+*#]/g, "");
    if (!number) return;
    const input = document.getElementById("header-quick-dial-input");
    if (input) {
        input.value = number;
    }
    if (typeof headerPhoneMakeCall === "function") {
        headerPhoneMakeCall();
    } else {
        alert(__('js.my_phone.webrtc_failed'));
    }
}

function toggleSipPassVisibility() {
    const passInput = document.getElementById("my_phone_sip_pass_val");
    const eye = document.getElementById("my_phone_pass_eye");
    if (!passInput) return;
    if (passInput.type === "password") {
        passInput.type = "text";
        if (eye) eye.className = "fas fa-eye-slash";
    } else {
        passInput.type = "password";
        if (eye) eye.className = "fas fa-eye";
    }
}

function copySipPassword() {
    const passInput = document.getElementById("my_phone_sip_pass_val");
    if (!passInput || !passInput.value) return;
    UIHelper.copyToClipboard(passInput.value, __('js.my_phone.sip_copied'));
}

function updateVolSlider(val) {
    const lbl = document.getElementById("my-phone-vol-label");
    if (lbl) lbl.textContent = val + "%";
    if (typeof savePhoneRingVolume === "function") {
        savePhoneRingVolume(val);
    }
}

function loadMyPhoneAudioDevices() {
    if (typeof populatePhoneDeviceSelects === "function") {
        populatePhoneDeviceSelects();
    }
}

/**
 * QR Code Quick Mobile Login Functions
 */
function initMyPhone() {
    const urlParams = new URLSearchParams(window.location.search);
    const tabParam = urlParams.get("tab");
    let savedTab = null;
    try { savedTab = localStorage.getItem("my_phone_active_tab"); } catch (e) {}
    const startTab = tabParam || savedTab;
    if (startTab === "settings" || startTab === "calls") {
        switchMyPhoneTab(startTab);
    }
    if (startTab !== "settings") {
        loadMyPhoneAudioDevices();
    }

    // Keep the WebRTC status in sync with the softphone
    function syncMyPhoneWebrtc() {
        const txt = document.getElementById("my-phone-webrtc-text");
        if (!txt) return;
        if (typeof headerSipRegistered !== "undefined" && headerSipRegistered) {
            txt.textContent = __('js.my_phone.online');
            txt.style.color = "var(--success)";
        }
    }
    syncMyPhoneWebrtc();
    if (!window._myPhoneSyncInterval) {
        window._myPhoneSyncInterval = setInterval(syncMyPhoneWebrtc, 1000);
    }
}

if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initMyPhone);
} else {
    initMyPhone();
}
if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) {
    navigator.mediaDevices.addEventListener("devicechange", loadMyPhoneAudioDevices);
}

/* ===================================================================== */
/* Smart dialer + directory (My Phone dialpad tab)                       */
/* ===================================================================== */
(function () {
    'use strict';

    const pane = document.getElementById('tab-pane-dialpad');
    if (!pane || !window.SmartDial) return;

    const numberInput = document.getElementById('dialerNumber');
    const contactBox = document.getElementById('dialerContact');
    const contactName = document.getElementById('dialerContactName');
    const contactMeta = document.getElementById('dialerContactMeta');
    const callBtn = document.getElementById('dialerCall');
    const backBtn = document.getElementById('dialerBackspace');
    const speedBox = document.getElementById('dialerSpeedDials');
    const speedCount = document.getElementById('dialerSpeedCount');
    const dirSearch = document.getElementById('directorySearch');
    const dirCards = document.getElementById('directoryCards');
    const dirCount = document.getElementById('directoryCount');

    let value = '';
    let speedDials = [];
    let directoryContacts = [];
    let directoryQuery = '';
    let lookupSeq = 0;
    let searchTimer = null;
    let zeroTimer = null;
    let zeroLongPress = false;

    function notify(message, type) {
        if (window.notify && typeof window.notify[type || 'warning'] === 'function') {
            window.notify[type || 'warning'](message);
        }
    }

    function setValue(next, focus) {
        value = window.SmartDial.normalizeDigits(next);
        if (numberInput) numberInput.value = window.SmartDial.formatNumber(value);
        if (callBtn) callBtn.disabled = value === '';
        updateContact();
        if (focus && numberInput) numberInput.focus();
    }

    function updateContact() {
        const seq = ++lookupSeq;
        if (!value) {
            if (contactBox) contactBox.hidden = true;
            return;
        }
        window.SmartDial.lookup(value).then(function (contact) {
            if (seq !== lookupSeq) return;
            if (!contact) {
                if (contactBox) contactBox.hidden = false;
                if (contactName) contactName.textContent = 'New number';
                if (contactMeta) contactMeta.textContent = value;
                return;
            }
            if (contactBox) contactBox.hidden = false;
            if (contactName) contactName.textContent = contact.name;
            if (contactMeta) {
                const status = window.SmartDial.statusKey(contact);
                contactMeta.textContent = window.SmartDial.contactMeta(contact) + ' · ' + window.SmartDial.statusLabel(status);
            }
        }).catch(function () {
            if (contactBox) contactBox.hidden = true;
        });
    }

    function dial() {
        const target = window.SmartDial.normalizeDigits(value);
        if (!target) {
            notify('Enter a number first.');
            return;
        }
        if (typeof callTargetNumber === 'function') {
            callTargetNumber(target);
        }
    }

    function renderSpeedDials() {
        if (!speedBox) return;
        if (speedCount) speedCount.textContent = speedDials.length ? speedDials.length + ' / 8' : '';
        if (!speedDials.length) {
            speedBox.innerHTML = '<span class="dialer-speed-empty">Pin contacts from the directory.</span>';
            return;
        }
        speedBox.innerHTML = speedDials.map(function (contact) {
            const status = window.SmartDial.statusKey(contact);
            return '<button type="button" class="speed-chip" data-key="' + window.SmartDial.esc(contact.key) + '" title="' + window.SmartDial.esc(contact.name + ' · ' + window.SmartDial.statusLabel(status)) + '">'
                + '<span class="sd-avatar ' + window.SmartDial.avatarClass(contact.key) + '" aria-hidden="true">' + window.SmartDial.esc(window.SmartDial.initials(contact.name)) + '</span>'
                + '<span class="speed-chip-text"><span class="speed-chip-name">' + window.SmartDial.esc(contact.name) + '</span>'
                + '<span class="speed-chip-meta">' + window.SmartDial.esc(window.SmartDial.contactMeta(contact)) + '</span></span>'
                + '<span class="sd-presence-dot ' + window.SmartDial.statusClass(status) + '" aria-hidden="true"></span>'
                + '</button>';
        }).join('');
        Array.prototype.forEach.call(speedBox.querySelectorAll('.speed-chip'), function (chip) {
            chip.addEventListener('click', function () {
                const contact = speedDials.find(function (c) { return c.key === chip.getAttribute('data-key'); });
                if (!contact) return;
                setValue(contact.extension || contact.number || '', true);
                dial();
            });
        });
    }

    function renderDirectory(contacts) {
        directoryContacts = contacts || [];
        if (dirCount) dirCount.textContent = directoryContacts.length ? directoryContacts.length + ' contacts' : '';
        if (!dirCards) return;
        if (!directoryContacts.length) {
            dirCards.innerHTML = '<div class="directory-empty">No contacts match.</div>';
            return;
        }
        const pinned = {};
        speedDials.forEach(function (c) { pinned[c.key] = true; });
        dirCards.innerHTML = directoryContacts.map(function (contact) {
            const status = window.SmartDial.statusKey(contact);
            const isPinned = !!pinned[contact.key];
            return '<article class="directory-card-item" data-key="' + window.SmartDial.esc(contact.key) + '">'
                + '<div class="directory-card-head">'
                + '<span class="sd-avatar ' + window.SmartDial.avatarClass(contact.key) + '" aria-hidden="true">' + window.SmartDial.esc(window.SmartDial.initials(contact.name)) + '</span>'
                + '<div style="min-width:0">'
                + '<div class="directory-name">' + window.SmartDial.esc(contact.name) + '</div>'
                + '<div class="directory-meta"><span class="sd-presence-dot ' + window.SmartDial.statusClass(status) + '" aria-hidden="true"></span>'
                + window.SmartDial.esc(window.SmartDial.contactMeta(contact)) + ' · ' + window.SmartDial.esc(window.SmartDial.statusLabel(status)) + '</div>'
                + '</div></div>'
                + '<div class="directory-actions">'
                + '<button type="button" class="btn btn-primary btn-sm directory-call"><i class="fas fa-phone"></i> Call</button>'
                + '<a class="btn btn-secondary btn-sm" href="/chat"><i class="fas fa-comments"></i> Chat</a>'
                + '<button type="button" class="directory-pin' + (isPinned ? ' is-pinned' : '') + '" title="' + (isPinned ? 'Remove from speed dial' : 'Pin to speed dial') + '" aria-label="' + (isPinned ? 'Remove from speed dial' : 'Pin to speed dial') + '"><i class="fas fa-thumbtack"></i></button>'
                + '</div></article>';
        }).join('');

        Array.prototype.forEach.call(dirCards.querySelectorAll('.directory-card-item'), function (card) {
            const contact = directoryContacts.find(function (c) { return c.key === card.getAttribute('data-key'); });
            if (!contact) return;
            const call = card.querySelector('.directory-call');
            if (call) {
                call.addEventListener('click', function () {
                    if (typeof callTargetNumber === 'function') callTargetNumber(contact.extension || contact.number || '');
                });
            }
            const pin = card.querySelector('.directory-pin');
            if (pin) {
                pin.addEventListener('click', function () {
                    window.SmartDial.toggleSpeedDial(contact.key).then(function (list) {
                        speedDials = list;
                        renderSpeedDials();
                        renderDirectory(directoryContacts);
                    }).catch(function (error) {
                        notify(error.message || 'Could not update the speed dial.');
                    });
                });
            }
        });
    }

    function loadDirectory(query) {
        directoryQuery = query;
        window.SmartDial.search(query).then(function (contacts) {
            if (directoryQuery !== query) return;
            renderDirectory(contacts);
        }).catch(function () {
            if (dirCards) dirCards.innerHTML = '<div class="directory-empty">The directory is unavailable right now.</div>';
        });
    }

    Array.prototype.forEach.call(pane.querySelectorAll('.dialer-key'), function (key) {
        key.addEventListener('click', function () {
            if (key.getAttribute('data-key') === '0' && zeroLongPress) {
                zeroLongPress = false;
                return;
            }
            setValue(value + (key.getAttribute('data-key') || ''), true);
        });
    });

    const zeroKey = pane.querySelector('.dialer-key[data-key="0"]');
    if (zeroKey) {
        const clearZero = function () {
            if (zeroTimer) { clearTimeout(zeroTimer); zeroTimer = null; }
        };
        zeroKey.addEventListener('pointerdown', function () {
            zeroLongPress = false;
            clearZero();
            zeroTimer = setTimeout(function () {
                zeroTimer = null;
                zeroLongPress = true;
                setValue(value + '+', true);
            }, 500);
        });
        ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (eventName) {
            zeroKey.addEventListener(eventName, clearZero);
        });
    }

    if (numberInput) {
        numberInput.addEventListener('input', function () {
            setValue(numberInput.value, false);
        });
        numberInput.addEventListener('keydown', function (event) {
            if (event.key === 'Enter') {
                event.preventDefault();
                dial();
            }
        });
    }
    if (backBtn) {
        backBtn.addEventListener('click', function () { setValue(value.slice(0, -1), true); });
    }
    if (callBtn) {
        callBtn.addEventListener('click', dial);
    }
    if (dirSearch) {
        dirSearch.addEventListener('input', function () {
            const query = dirSearch.value;
            if (searchTimer) clearTimeout(searchTimer);
            searchTimer = setTimeout(function () { loadDirectory(query); }, 180);
        });
    }

    setValue('');
    loadDirectory('');
    window.SmartDial.speedDials().then(function (list) {
        speedDials = list;
        renderSpeedDials();
        renderDirectory(directoryContacts);
    }).catch(function () {});

    if (!window._myPhoneDialerRefresh) {
        window._myPhoneDialerRefresh = setInterval(function () {
            if (document.hidden) return;
            loadDirectory(directoryQuery);
            window.SmartDial.speedDials().then(function (list) {
                speedDials = list;
                renderSpeedDials();
                renderDirectory(directoryContacts);
            }).catch(function () {});
        }, 30000);
    }
})();
