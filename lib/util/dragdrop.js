'use strict';

var miloCore = require('milo-core')
    , DragPayloadStore = require('./drag_payload_store')
    , Messenger = miloCore.Messenger
    , dragDropConfig = require('../config').dragDrop
    , metaPrefix = dragDropConfig.dataTypes.componentMetaPrefix
    , _ = miloCore.proto;


module.exports = DragDrop;


/**
 * Wrapper for event.dataTransfer of drag-drop HTML API
 *
 * @constructor
 * @param {event} DOM event
 * @return {DragDrop}
 */
function DragDrop(event) {
    this.event = event;
    this.dataTransfer = event.dataTransfer;
    this.types = this.dataTransfer.types;
    var items = this.dataTransfer.items;
    this.items = _.map(items || [], function (i) {
        return { kind: i.kind, type: i.type };
    });
}

/**
 * Usage:
 * var testDT = new DragDrop(event);
 * testDT.setComponentMeta(newComponent, {test: 'test', test2: 'test2'});
 * testDT.getComponentMeta();
 */

_.extend(DragDrop, {
    componentDataType: DragDrop$$componentDataType,
    getDropPositionY: DragDrop$$getDropPositionY
});

_.extendProto(DragDrop, {
    isComponent: DragDrop$isComponent,
    getComponentState: DragDrop$getComponentState,
    setComponentState: DragDrop$setComponentState,
    getComponentMeta: DragDrop$getComponentMeta,
    setComponentMeta: DragDrop$setComponentMeta,
    setComponentMetaFields: DragDrop$setComponentMetaFields,
    getAllowedEffects: DragDrop$getAllowedEffects,
    setAllowedEffects: DragDrop$setAllowedEffects,
    getDropEffect: DragDrop$getDropEffect,
    setDropEffect: DragDrop$setDropEffect,
    isEffectAllowed: DragDrop$isEffectAllowed,
    getData: DragDrop$getData,
    setData: DragDrop$setData,
    hasMissingPayload: DragDrop$hasMissingPayload,
    finishPayload: DragDrop$finishPayload,
    clearData: DragDrop$clearData
});


function DragDrop$$componentDataType() {
    return dragDropConfig.dataTypes.component;
}

function DragDrop$$getDropPositionY(event, el) {
    var dP = getDropPosition(event, el);
    var isBelow = dP.clientY > dP.targetTop + dP.targetHeight / 2;
    return isBelow ? 'below' : 'above';
}

function getDropPosition(event, el) {
    try {
        var clientRect = el.getBoundingClientRect();
        var targetWidth = clientRect.width;
        var targetHeight = clientRect.height;
        var targetTop = clientRect.top;
        var targetLeft = clientRect.left;
    } catch(e){}
    return {
        clientX: event.clientX,
        clientY: event.clientY,
        targetWidth: targetWidth,
        targetHeight: targetHeight,
        targetTop: targetTop,
        targetLeft: targetLeft
    };
}


function DragDrop$isComponent() {
    return _.indexOf(this.types, DragDrop.componentDataType()) >= 0;
}


function DragDrop$getComponentState() {
    var dataType = DragDrop.componentDataType()
        , stateStr = this.getData(dataType)
        , state = _.jsonParse(stateStr);

    return state;
}


function DragDrop$setComponentState(component, stateStr){
    if (! stateStr) {
        var state = component.getTransferState({ requestedBy: 'drag' });
        stateStr = JSON.stringify(state);
    }
    var dataType = DragDrop.componentDataType();

    stateStr && this.setData(dataType, stateStr);
    return stateStr;
}


function DragDrop$setComponentMeta(component, params, data) {
    return this.setComponentMetaFields(_componentMeta(component), params, data);
}


/** Write metadata for a component or a non-Milo source with explicit class/name fields. */
function DragDrop$setComponentMetaFields(meta, params, data) {
    if (data && typeof data == 'object') data = JSON.stringify(data);
    // Native hover exposes only types, so include the lowercase reference there.
    var ref = storePayload(this, 'meta', JSON.stringify({
        compClass: meta.compClass || '',
        compName: meta.compName || '',
        params: params || {},
        data: String(data || '')
    }));
    if (!ref) return;
    this.dataTransfer.setData(metaPrefix + ref, ref);
    return metaPrefix + ref;
}


function _componentMeta(component) {
    return component.transfer
            ? component.transfer.getComponentMeta()
            : {
                compClass: component.constructor.name,
                compName: component.name
            };
}


function isMetaType(type) {
    return typeof type == 'string' && type.indexOf(metaPrefix) === 0;
}


function readMetaRecord(type) {
    var record = _.jsonParse(new DragPayloadStore().read(type.slice(metaPrefix.length), 'meta'));
    if (!record || typeof record.data != 'string' || record.params == null) return null;
    return record;
}


function DragDrop$getComponentMeta() {
    var metaDataType = _.find(this.types, isMetaType);
    if (!metaDataType) return;

    var record = readMetaRecord(metaDataType);
    if (!record) return null;
    var data = this.dataTransfer.getData(metaDataType) ? record.data : '';
    return {
        compClass: record.compClass,
        compName: record.compName,
        params: record.params,
        metaDataType: metaDataType,
        metaData: _.jsonParse(data) || data
    };
}


// as defined here: https://developer.mozilla.org/en-US/docs/DragDrop/Drag_Operations#dragstart
function DragDrop$getAllowedEffects() {
    return this.dataTransfer.effectAllowed;
}


function DragDrop$setAllowedEffects(effects) {
    this.dataTransfer.effectAllowed = effects;
}


function DragDrop$getDropEffect() {
    return this.dataTransfer.dropEffect;
}


function DragDrop$setDropEffect(effect) {
    this.dataTransfer.dropEffect = effect;
}


function DragDrop$isEffectAllowed(effect) {
    var allowedEffects = this.getAllowedEffects()
        , isCopy = effect == 'copy'
        , isMove = effect == 'move'
        , isLink = effect == 'link'
        , isAllowed = isCopy || isLink || isMove;

    switch (allowedEffects) {
        case 'copy':
        case 'move':
        case 'link':
            return allowedEffects == effect;
        case 'copyLink':
            return isCopy || isLink;
        case 'copyMove':
            return isCopy || isMove;
        case 'linkMove':
            return isLink || isMove;
        case 'all':
        case 'uninitialized':
            return isAllowed;
        case 'none':
            return false;
    }
}


function payloadSlot(dataType) {
    if (dataType === DragDrop.componentDataType()) return 'component';
    if (dataType === 'x-application/content-creator/scratch-item') return 'scratch';
}


// External types and inline component JSON pass through unchanged.
function DragDrop$getData(dataType) {
    var value = this.dataTransfer.getData(dataType);
    if (value && isMetaType(dataType)) {
        var record = readMetaRecord(dataType);
        return record && record.data;
    }
    var slot = payloadSlot(dataType);
    if (!slot || typeof value != 'string' || value.indexOf('milo-dnd:v1:') !== 0) return value;
    return new DragPayloadStore().read(value, slot);
}


function storePayload(drag, slot, value) {
    if (drag.payloadFailed) return;
    try {
        if (!drag._payload) {
            drag._payload = new DragPayloadStore().begin();
            // Standalone dragstart handlers do not use the Drag facet service.
            if (drag.event.target && drag.event.target.addEventListener)
                drag.event.target.addEventListener('dragend', drag._payload.finish, { once: true });
        }
        return drag._payload.put(slot, String(value));
    } catch (err) {
        drag.payloadFailed = true;
        drag.finishPayload();
        if (drag.event.preventDefault) drag.event.preventDefault();
        miloCore.util.logger.warn('Drag cancelled: could not store drag payload', err);
    }
}


function DragDrop$setData(dataType, dataStr) {
    var slot = payloadSlot(dataType);
    if (slot && dataStr) dataStr = storePayload(this, slot, dataStr);
    if (!this.payloadFailed) this.dataTransfer.setData(dataType, dataStr);
}


// Only check at drop: native dragover events expose types but not values.
function DragDrop$hasMissingPayload() {
    var types = this.types || [];
    for (var i = 0; i < types.length; i++) {
        if (isMetaType(types[i]) && !readMetaRecord(types[i])) return true;
        if (payloadSlot(types[i]) && this.getData(types[i]) === null) return true;
    }
    return false;
}


function DragDrop$finishPayload() {
    if (this._payload) this._payload.finish();
}


function DragDrop$clearData(dataType) {
    this.dataTransfer.clearData(dataType);
}


/**
 * Drag drop service compensating for the lack of communication from drop target to drag source in DOM API
 */
var dragDropService = new Messenger;

var _currentDragDrop, _currentDragFacet;

_.extend(DragDrop, {
    service: dragDropService,
    destroy: DragDrop_destroy
});


dragDropService.onMessages({
    // data is DragDropDataTransfer instance
    // fired by Drag facet on "dragstart" event
    'dragdropstarted': onDragDropStarted,
    // data is object with at least dropEffect property
    // fired by Drop facet on "drop" event
    'dragdropcompleted': onDragDropCompleted,
    // fired by Drag facet on "dragend" event to complete drag
    // if drop happended in another window or if it was cancelled
    'completedragdrop': onCompleteDragDrop
});


_.extend(dragDropService, {
    getCurrentDragDrop: getCurrentDragDrop,
    getCurrentDragSource: getCurrentDragSource
});


function onDragDropStarted(msg, data) {
    _currentDragDrop = data.dragDrop;
    _currentDragFacet = data.dragFacet;
}


function onDragDropCompleted(msg, data) {
    if (_currentDragDrop) _currentDragDrop.finishPayload();
    _currentDragFacet && _currentDragFacet.postMessageSync('dragdropcompleted', data);
    _currentDragDrop = undefined;
    _currentDragFacet = undefined;
}


function onCompleteDragDrop(msg, data) {
    if (_currentDragDrop)
        dragDropService.postMessageSync('dragdropcompleted', data);
}


function getCurrentDragDrop() {
    return _currentDragDrop;
}


function getCurrentDragSource() {
    return _currentDragFacet && _currentDragFacet.owner;
}


function DragDrop_destroy() {
    dragDropService.offAll();
}
