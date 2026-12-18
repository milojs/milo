'use strict';

/* eslint-env browser, commonjs, node, mocha */

var assert = require('assert')
    , DragDrop = milo.util.dragDrop;

var EXPECTED_SERVICE_MESSAGES = ['dragdropstarted', 'dragdropcompleted', 'completedragdrop'];
var COMP_STATE = {"compName":"milo_1448036215160","compClass":"DragComponent","extraFacets":[],"facetsStates":{},"outerHTML":"<div ml-bind=\"DragComponent:milo_1448036215160\"><span>test</span></div>"};


describe('Drag facet', function() {
    var ACTUAL_DATA_TYPES = {};
    var component;

    milo.createComponentClass({
        className: 'DragComponent',
        facets: {
            drag: undefined
        }
    });

    it('should initialise and collect state on drag', function (done) {
        component = milo.Component.createFromState(COMP_STATE);
        document.body.appendChild(component.el);

        var DDServiceMessages = [];
        DragDrop.service.on(/.*/, function (msg, data) {
            DDServiceMessages.push(msg);
        });

        createAndDispatchEvent(component, 'dragstart', 0);
        createAndDispatchEvent(component, 'drag', 30);
        createAndDispatchEvent(component, 'drag', 60);
        createAndDispatchEvent(component, 'dragend', 90);

        _.delay(function () {
            assert.deepEqual(DDServiceMessages, EXPECTED_SERVICE_MESSAGES);
            assert(/^milo-dnd:v1:/.test(ACTUAL_DATA_TYPES[DragDrop.componentDataType()]));
            assert(Object.keys(ACTUAL_DATA_TYPES).some(function (type) {
                return type === 'x-application/milo/component-meta/' + ACTUAL_DATA_TYPES[type];
            }));
            done();
        }, 150);
    });

    function createAndDispatchEvent(comp, name, time) {
        var evt = new Event(name);
        evt.dataTransfer = { items: [] };
        evt.dataTransfer.setData = function getData(type, data) {
            ACTUAL_DATA_TYPES[type] = data;
        };
        _.delay(function () {
            comp.el.dispatchEvent(evt);
        }, time);
    }
});
