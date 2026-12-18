'use strict';

/* eslint-env node, mocha */

var assert = require('assert')
    , DragDrop = require('../lib/util/dragdrop')
    , DropMsgAPI = require('../lib/components/msg_api/drop')
    , component = DragDrop.componentDataType()
    , scratch = 'x-application/content-creator/scratch-item';

describe('DragDrop payload transport', function () {
    var originalWindow, storage, native, event, writer, end, cleanup;

    beforeEach(function () {
        originalWindow = global.window;
        storage = new Map();
        global.window = {
            Date: Date,
            crypto: require('crypto'),
            localStorage: {
                get length() { return storage.size; },
                key: function (i) { return Array.from(storage.keys())[i]; },
                getItem: function (key) { return storage.has(key) ? storage.get(key) : null; },
                setItem: function (key, value) { storage.set(key, value); },
                removeItem: function (key) { storage.delete(key); }
            },
            setTimeout: function (fn) { cleanup = fn; },
            clearTimeout: function () {}
        };
        native = new Map();
        event = {
            target: { addEventListener: function (type, fn) { if (type === 'dragend') end = fn; } },
            preventDefault: function () { this.cancelled = true; },
            stopPropagation: function () { this.stopped = true; },
            dataTransfer: {
                get types() { return Array.from(native.keys()); },
                setData: function (type, value) { native.set(type, value); },
                getData: function (type) { return native.get(type) || ''; }
            }
        };
        writer = new DragDrop(event);
    });

    afterEach(function () {
        if (originalWindow === undefined) delete global.window;
        else global.window = originalWindow;
    });

    it('stores three values under one drag ID and resolves them from another wrapper', function () {
        var state = { text: 'a'.repeat(300000) };
        var source = { name: 'item', getTransferState: function () { return state; } };
        var json = JSON.stringify(state);
        assert.strictEqual(writer.setComponentState(source), json);
        var meta = writer.setComponentMeta(source, { id: 42 }, state);
        writer.setData(scratch, json);
        assert.strictEqual(storage.size, 3);
        var prefix = native.get(component).split(':').slice(0, 4).join(':');
        [component, meta, scratch].forEach(function (type) {
            assert(native.get(type).length < 100);
            assert.strictEqual(native.get(type).indexOf(prefix), 0);
        });
        var reader = new DragDrop(event);
        assert.strictEqual(reader.hasMissingPayload(), false);
        assert.deepStrictEqual(reader.getComponentState(), state);
        assert.deepStrictEqual(reader.getComponentMeta().metaData, state);
        assert.strictEqual(reader.getData(scratch), json);
        event.dataTransfer.getData = function () { return ''; };
        assert.deepStrictEqual(reader.getComponentMeta().params, { id: 42 });
        end();
        cleanup();
        assert.strictEqual(storage.size, 0);
    });

    it('keeps Gallery types compact and resolves large params during protected hover', function () {
        var name = 'CC_V2_GALLERY_EDITOR_ITEM_SCRATCH';
        var fields = { compClass: name, compName: name };
        var params = { galleryItemData: { title: 'a'.repeat(300000) } };
        writer.setComponentState(null, '{}');
        var type = writer.setComponentMetaFields(fields, params, params);
        assert.strictEqual(type, 'x-application/milo/component-meta/' + native.get(type));
        assert(type.length < 110);
        assert(native.get(type).length < 100);
        var reader = new DragDrop(event);
        assert.deepStrictEqual(reader.getComponentMeta().metaData, params);
        assert.strictEqual(reader.getData(type), JSON.stringify(params));
        event.dataTransfer.getData = function () { return ''; };
        assert.strictEqual(reader.getData(type), '');
        var meta = reader.getComponentMeta();
        assert.strictEqual(meta.compName, name);
        assert.strictEqual(meta.compClass, name);
        assert.deepStrictEqual(meta.params, params);
        assert.strictEqual(meta.metaData, '');
    });

    it('rejects hover and drop when only the metadata record expires', function () {
        var Drop = require('../lib/components/c_facets/Drop');
        writer.setComponentState(null, '{}');
        writer.setComponentMeta({ name: 'item' }, { title: '🐈' });
        var reader = new DragDrop(event);
        assert.strictEqual(reader.getComponentMeta().params.title, '🐈');
        storage.forEach(function (value, key) {
            if (key.endsWith(':meta')) storage.delete(key);
        });
        assert.deepStrictEqual(reader.getComponentState(), {});
        assert.strictEqual(reader.getComponentMeta(), null);
        assert.strictEqual(Drop.prototype.isDropAllowed.call({ config: {} }, reader), false);
        assert.strictEqual(new DropMsgAPI().filterSourceMessage('drop', 'drop', event), false);
    });

    it('uses one lowercase reference even for small params and preserves Unicode fields', function () {
        var fields = { compClass: 'ImageÉditor', compName: 'Photo🐈' };
        var type = writer.setComponentMetaFields(fields, { id: 1 }, 'Caption');
        assert.strictEqual(storage.size, 1);
        assert(/^milo-dnd:v1:\d{13}:[a-f0-9]{32}:meta$/.test(native.get(type)));
        assert.strictEqual(type, 'x-application/milo/component-meta/' + native.get(type));
        assert.deepStrictEqual(new DragDrop(event).getComponentMeta(), {
            compClass: fields.compClass, compName: fields.compName, params: { id: 1 },
            metaDataType: type, metaData: 'Caption'
        });
    });

    it('rejects unsupported metadata instead of completing a move', function () {
        native.set('x-application/milo/component-meta/class/name/params', 'data');
        assert.strictEqual(new DragDrop(event).getComponentMeta(), null);
        assert.strictEqual(new DropMsgAPI().filterSourceMessage('drop', 'drop', event), false);
    });

    it('never writes a large type if storing metadata fails', function () {
        global.window.localStorage.setItem = function () { throw new Error('quota'); };
        writer.setComponentMeta({ name: 'item' }, { title: 'a'.repeat(500) });
        assert(event.cancelled && writer.payloadFailed);
        assert.strictEqual(native.size, 0);
    });

    it('preserves legacy inline data and leaves external formats alone', function () {
        native.set(component, '{"id":1}');
        writer.setData('text/plain', 'milo-dnd:v1:literal');
        assert.strictEqual(native.get(component), '{"id":1}');
        assert.deepStrictEqual(writer.getComponentState(), { id: 1 });
        assert.strictEqual(writer.getData('text/plain'), 'milo-dnd:v1:literal');
        assert.strictEqual(storage.size, 0);
    });

    it('blocks drop subscribers and move completion if a referenced value disappears', function () {
        writer.setComponentState(null, '{}');
        var api = new DropMsgAPI();
        assert.strictEqual(api.filterSourceMessage('drop', 'drop', event), true);
        storage.clear();
        assert.strictEqual(api.filterSourceMessage('drop', 'drop', event), false);
        assert(event.cancelled && event.stopped);
        assert.strictEqual(event.dataTransfer.dropEffect, 'none');
    });

    it('cancels a partial write on quota failure without inlining data', function () {
        writer.setComponentState(null, '{}');
        global.window.localStorage.setItem = function () { throw new Error('quota'); };
        writer.setData(scratch, 'large payload');
        assert(writer.payloadFailed && event.cancelled);
        assert(!native.has(scratch));
        cleanup();
        assert.strictEqual(storage.size, 0);
    });
});