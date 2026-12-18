'use strict';

/* eslint-env node, mocha */

var assert = require('assert')
    , DragPayloadStore = require('../lib/util/drag_payload_store');

describe('DragPayloadStore', function () {
    var win, store, values, now, timers;

    beforeEach(function () {
        now = 1700000000000;
        timers = [];
        values = new Map();
        win = {
            Date: { now: function () { return now; } },
            localStorage: {
                get length() { return values.size; },
                key: function (i) { return Array.from(values.keys())[i]; },
                getItem: function (key) { return values.has(key) ? values.get(key) : null; },
                setItem: function (key, value) { values.set(key, value); },
                removeItem: function (key) { values.delete(key); }
            },
            setTimeout: function (fn, delay) { return timers.push({ fn: fn, delay: delay }); },
            clearTimeout: function (id) { delete timers[id - 1]; }
        };
        store = new DragPayloadStore(win);
    });

    it('distinguishes simultaneous drags even with identical random suffixes', function () {
        var random = Math.random;
        try {
            Math.random = function () { return 0; };
            var first = store.begin().put('component', 'first');
            var second = new DragPayloadStore(win).begin().put('component', 'second');
            assert.notStrictEqual(first, second);
            assert.strictEqual(store.read(first, 'component'), 'first');
            assert.strictEqual(store.read(second, 'component'), 'second');
        } finally {
            Math.random = random;
        }
    });

    it('shares a short reference across readers without consuming the payload', function () {
        var reader = new DragPayloadStore({ Date: win.Date, localStorage: win.localStorage });
        var payload = JSON.stringify({ text: 'a'.repeat(300000) });
        var drag = store.begin();
        var ref = drag.put('component', payload);
        assert(ref.length < 100);
        assert.strictEqual(reader.read(ref, 'component'), payload);
        assert.strictEqual(reader.read(ref, 'component'), payload);
        assert.strictEqual(reader.read(ref, 'scratch'), null);
        assert.strictEqual(drag.put('component', 'replacement'), ref);
        assert.strictEqual(reader.read(ref, 'component'), 'replacement');
    });

    it('cleans only the finished drag after the grace period', function () {
        var drag = store.begin();
        var first = drag.put('meta', '');
        drag.put('scratch', '{}');
        var second = store.begin().put('meta', 'other');
        drag.finish();
        drag.finish();
        assert.throws(function () { drag.put('meta', 'late'); });
        assert.strictEqual(store.read(first, 'meta'), '');
        assert.strictEqual(timers.length, 3);
        assert.strictEqual(timers[2].delay, 5000);
        timers[2].fn();
        assert.strictEqual(values.size, 1);
        assert.strictEqual(store.read(second, 'meta'), 'other');
    });

    it('expires abandoned drags even when the source timer never runs', function () {
        values.set('unrelated', 'keep');
        var ref = store.begin().put('scratch', 'data');
        now += 300000;
        assert.strictEqual(store.read(ref, 'scratch'), null);
        store.begin();
        assert(!values.has(ref));
        assert.strictEqual(values.get('unrelated'), 'keep');
        assert.strictEqual(store.read('unrelated', 'scratch'), null);
    });

    it('removes abandoned data on the lifetime timer', function () {
        store.begin().put('component', 'data');
        assert.strictEqual(timers[0].delay, 300000);
        timers[0].fn();
        assert.strictEqual(values.size, 0);
    });

    it('surfaces write failures and reports inaccessible references as missing', function () {
        var drag = store.begin();
        var ref = drag.put('component', 'data');
        win.localStorage.setItem = function () { throw new Error('quota'); };
        assert.throws(function () { drag.put('scratch', 'data'); }, /quota/);
        Object.defineProperty(win, 'localStorage', { get: function () { throw new Error('denied'); } });
        assert.strictEqual(store.read(ref, 'component'), null);
        assert.throws(function () { store.begin(); }, /denied/);
    });
});