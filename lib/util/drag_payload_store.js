'use strict';

var lifetime = 5 * 60 * 1000
    , gracePeriod = 5000
    , referencePattern = /^milo-dnd:v1:(\d{13}):drag-\d+-[a-z0-9]{5}:(component|scratch|meta)$/;

module.exports = DragPayloadStore;

var dragCounter = 0;

function getDragId() {
    var suffix = (Math.random().toString(36).slice(2) + '00000').slice(0, 5);
    return 'drag-' + (++dragCounter) + '-' + suffix;
}

/**
 * Keeps large serialized drag payloads out of the browser's DataTransfer object.
 * The source stores each payload in localStorage and puts only the returned
 * reference in DataTransfer. A drop target sharing that storage can read the
 * original string synchronously, even in another same-origin frame or tab.
 *
 * Each drag has a counter-based ID with a random suffix and an expiry time.
 * Each payload has its own slot
 * within that drag. The versioned reference doubles as the storage key, so
 * readers need neither the source's store instance nor a separate lookup table.
 *
 * @constructor
 * @param {Window} [win=window] Window providing storage and timers.
 */
function DragPayloadStore(win) {
    win = win || window;

    /**
     * Starts one drag operation and removes expired entries left by closed windows.
     * Reuse the returned writer for every payload in this drag. Call finish() on
     * drop or cancellation. References expire after five minutes even if the
     * source window closes before cleanup runs.
     *
     * @returns {{put: Function, finish: Function}} Writer for this drag only.
    * @throws {Error} If storage access fails.
     */
    this.begin = function () {
        var storage = win.localStorage;
        var expires = win.Date.now() + lifetime;
        var id = getDragId();
        var prefix = 'milo-dnd:v1:' + expires + ':' + id + ':';
        var keys = [];
        var finished = false;

        // A closed source window may never have run its cleanup timer.
        for (var i = storage.length - 1; i >= 0; i--) {
            var key = storage.key(i);
            var match = referencePattern.exec(key);
            if (match && Number(match[1]) <= win.Date.now()) storage.removeItem(key);
        }

        var timer = win.setTimeout(cleanup, lifetime);
        return { put: put, finish: finish };

        /**
         * Stores a serialized payload. Writing the same slot again replaces its
         * value without changing the reference. If storage fails, cancel the drag
         * rather than falling back to putting the large value in DataTransfer.
         *
         * @param {string} slot One of 'component', 'scratch' or 'meta'.
         * @param {string} value Already serialized payload, stored unchanged.
         * @returns {string} Reference to put in DataTransfer instead of the value.
         * @throws {TypeError} If the slot is invalid or the value is not a string.
         * @throws {Error} If the drag has ended, expired or the storage write fails.
         */
        function put(slot, value) {
            var reference = prefix + slot;
            if (finished || win.Date.now() >= expires) throw new Error('Drag has ended');
            if (!referencePattern.test(reference) || typeof value != 'string')
                throw new TypeError('Invalid drag payload');
            storage.setItem(reference, value);
            if (keys.indexOf(reference) < 0) keys.push(reference);
            return reference;
        }

        /**
         * Ends writes immediately and schedules removal of this drag's payloads.
         * Readers have up to five seconds to finish, without extending the original
         * expiry. Safe to call more than once, including after cancellation.
         *
         * @returns {void}
         */
        function finish() {
            if (finished) return;
            finished = true;
            win.clearTimeout(timer);
            win.setTimeout(cleanup, Math.min(gracePeriod, Math.max(0, expires - win.Date.now())));
        }

        function cleanup() {
            finished = true;
            try {
                keys.forEach(function (key) { storage.removeItem(key); });
            } catch (err) {
                // Storage access was revoked. The next drag will sweep expired keys.
            }
        }
    };

    /**
     * Resolves a reference without consuming the payload, so multiple drop
     * handlers can read it. The expected slot must match the one used by put().
     *
     * @param {string} reference Reference obtained from DataTransfer.
    * @param {string} slot Expected slot: 'component', 'scratch' or 'meta'.
     * @returns {string|null} Original string (including an empty string), or null
     *   for an invalid, mismatched, expired, missing or inaccessible reference.
     */
    this.read = function (reference, slot) {
        var match = typeof reference == 'string' && referencePattern.exec(reference);
        if (!match || match[2] !== slot || Number(match[1]) <= win.Date.now()) return null;
        try {
            return win.localStorage.getItem(reference);
        } catch (err) {
            return null;
        }
    };
}