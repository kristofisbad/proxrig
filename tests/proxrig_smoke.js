var fs = require("fs");
var path = require("path");
var vm = require("vm");

var scriptPath = path.join(__dirname, "..", "ProxRig.jsx");
var source = fs.readFileSync(scriptPath, "utf8");
var selfTestPath = path.join(__dirname, "ProxRig-SelfTest.jsx");
var selfTest = fs.readFileSync(selfTestPath, "utf8");
var passed = 0;

function assert(condition, message) {
    if (!condition) throw new Error(message);
    passed++;
}

function extractBetween(startText, endText) {
    var start = source.indexOf(startText);
    var end = source.indexOf(endText, start);
    if (start < 0 || end < 0) throw new Error("Could not extract source between markers: " + startText);
    return source.substring(start, end);
}

function close(actual, expected, epsilon, message) {
    if (Object.prototype.toString.call(expected) === "[object Array]") {
        assert(actual.length === expected.length, message + " (dimension mismatch)");
        for (var i = 0; i < expected.length; i++) {
            assert(Math.abs(actual[i] - expected[i]) <= epsilon,
                message + " at " + i + ": expected " + expected[i] + ", got " + actual[i]);
        }
    } else {
        assert(Math.abs(actual - expected) <= epsilon,
            message + ": expected " + expected + ", got " + actual);
    }
}

assert(source.indexOf("// ProxRig v9") >= 0, "script version header is missing");
assert(source.indexOf('var EXPRESSION_TAG = "// ProxRig:v9"') >= 0, "v9 expression tag is missing");
assert(source.indexOf('var RIG_LINE_PREFIX = "ProxRig:v9;"') >= 0, "v9 metadata tag is missing");
assert(source.indexOf("comp.layers.addShape()") >= 0, "source-free Shape guide is missing");
assert(source.indexOf("comp.layers.addNull()") < 0, "ProxRig must not create Null helpers");
assert(source.indexOf("comp.layers.addSolid(") < 0, "ProxRig must not create Solid helpers");
assert(source.indexOf('var CONTROL_NAME = "ProxRig"') >= 0, "guide name is wrong");
assert(source.indexOf('var LINK_NAME = "ProxRig"') >= 0, "target link name is wrong");
assert(source.indexOf('label: "Move"') >= 0 && source.indexOf('effectName: "Move"') >= 0,
    "Move reaction naming is wrong");
assert(source.indexOf('label: "Rotate"') >= 0 && source.indexOf('effectName: "Rotate"') >= 0,
    "Rotate reaction naming is wrong");
assert(source.indexOf('"Set drivers"') >= 0, "Set drivers action is missing");
assert(source.indexOf('"Create"') >= 0 && source.indexOf('"Update"') >= 0,
    "Create/Update actions are missing");
assert(source.indexOf('"Bake"') >= 0 && source.indexOf('"Remove"') >= 0,
    "Bake/Remove actions are missing");
assert(source.indexOf('confirm("Bake this reaction over the work area?")') >= 0,
    "short Bake confirmation is missing");
assert(source.indexOf('confirm("Remove') < 0, "Remove still asks for confirmation");
assert(source.indexOf("{ multiline: true }") < 0, "status is still multiline");
assert(source.indexOf("win.addEventListener(\"mousedown\"") >= 0, "event-driven refresh is missing");
assert(source.indexOf("app.scheduleTask") < 0, "panel polling was introduced");
assert(source.indexOf("win.layout.layout(true)") >= 0 && source.indexOf("win.layout.resize()") >= 0,
    "ScriptUI visibility changes do not relayout");
assert(source.indexOf("finally {\n            app.endUndoGroup();") >= 0,
    "undo groups are not closed through finally");
assert(source.indexOf("user expression") >= 0, "foreign-expression rejection is missing");
assert(source.indexOf("separated Position dimensions") >= 0, "separated Position policy is missing");
assert(source.indexOf("parent with 0% Scale") >= 0, "zero-scale parent guard is missing");
assert(source.indexOf("MAX_BAKE_SAMPLES") >= 0 && source.indexOf("reducedSampleIndexes") >= 0,
    "Bake safeguards are missing");
assert(source.indexOf("function rigStructureIsComplete") >= 0,
    "damaged-reaction UI guard is missing");
assert(source.indexOf("applyButton.enabled = validDrivers.length > 0;") >= 0,
    "Create cannot receive the target-selection refresh click after drivers are set");
assert(source.indexOf("findEffect(controller, ordered[i].name, ordered[i].matchName)") >= 0,
    "control ordering does not reacquire references after moveTo");
assert(source.indexOf("Old reaction found.") >= 0, "old-rig refusal state is missing");
assert(source.indexOf("Mixed reactions selected.") >= 0, "mixed-rig refusal state is missing");
assert(source.indexOf("function ensureDriverIdentity") < 0 &&
    source.indexOf("ProxRig driver " + "link") < 0,
    "driver identity system remains");
assert(source.indexOf("function create" + "ResponseKeys") < 0 &&
    source.indexOf('"Res' + 'ponse"') < 0,
    "editable response system remains");
assert(source.indexOf("function removeLegacy") < 0 && source.indexOf("function legacyBakePlans") < 0,
    "old-rig mutation support remains");
assert(selfTest.indexOf("Comprehensive ProxRig v9 in-app self-test") >= 0,
    "v9 self-test header is missing");
assert(selfTest.indexOf("Driver layers remain untouched") >= 0,
    "driver non-mutation is not covered in AE");
assert(selfTest.indexOf("Direct Driver control replacement works") >= 0,
    "direct driver replacement is not covered in AE");
assert(selfTest.indexOf("Old reactions are detected and refused") >= 0,
    "old-rig refusal is not covered in AE");
new vm.Script(selfTest, {filename: "ProxRig-SelfTest.jsx"});

var metadataSource = extractBetween(
    "    function splitCommentLines(comment)",
    "    function propertyIdsFromData(data)"
);
var expressionOwnerSource = extractBetween(
    "    function expressionFirstLine(expression)",
    "    function layerRigId(layer)"
);
var metadataContext = {};
vm.runInNewContext(
    'var RIG_LINE_PREFIX="ProxRig:v9;";' +
    'var EXPRESSION_TAG="// ProxRig:v9";' +
    metadataSource + expressionOwnerSource +
    "this.parseRigLine=parseRigLine;this.buildRigLine=buildRigLine;" +
    "this.writeRigData=writeRigData;this.clearRigData=clearRigData;" +
    "this.expressionOwnedBy=expressionOwnedBy;this.expressionIsOurs=expressionIsOurs;",
    metadataContext
);

var line = metadataContext.buildRigLine({
    id: "pr_1",
    role: "target",
    linkName: "ProxRig 2",
    props: ["position", "scale"],
    offset: [1.5, -2, 0]
});
var parsed = metadataContext.parseRigLine("User note\n" + line);
assert(parsed.id === "pr_1" && parsed.role === "target", "metadata identity did not round-trip");
assert(parsed.link === "ProxRig 2", "metadata link did not round-trip");
assert(parsed.props === "position,scale", "metadata properties did not round-trip");
var commentLayer = {comment: "User note"};
metadataContext.writeRigData(commentLayer, {id: "pr_2", role: "controller", props: ["scale"]});
metadataContext.clearRigData(commentLayer);
assert(commentLayer.comment === "User note", "metadata cleanup changed the user comment");
assert(metadataContext.expressionOwnedBy("// ProxRig:v9:pr_1:scale\nvalue", "pr_1", "scale"),
    "exact v9 expression owner was not detected");
assert(!metadataContext.expressionOwnedBy("// ProxRig:v8:pr_1:scale\nvalue", "pr_1", "scale"),
    "an old expression was claimed as v9");
assert(!metadataContext.expressionIsOurs({expression: "// ProximityField:v6\nvalue"}),
    "a ProximityField expression was claimed as current");

var helperSource = extractBetween(
    "    function numberLiteral(value)",
    "    function activeComp()"
);
var builderSource = extractBetween(
    "    function buildExpression(config)",
    "    function setAndValidateExpression(property, expression)"
);
var builderContext = {};
vm.runInNewContext(
    'var EXPRESSION_TAG="// ProxRig:v9";' +
    'var RANGE_NAME="Range";' +
    'var DRIVER_PREFIX="Driver ";' +
    helperSource + builderSource +
    "this.buildExpression=buildExpression;",
    builderContext
);

function scalarProperty(value) {
    return function () { return value; };
}

function makeController(driverLayers, values) {
    values = values || {};
    return {
        effect: function (name) {
            if (name === "Range") return scalarProperty(values.range === undefined ? 200 : values.range);
            if (name === "Move" && values.move !== undefined) return scalarProperty(values.move);
            if (name === "Scale") return scalarProperty(values.scale === undefined ? 30 : values.scale);
            if (name === "Rotate") return scalarProperty(values.rotate === undefined ? 15 : values.rotate);
            if (name === "Opacity") return scalarProperty(values.opacity === undefined ? -50 : values.opacity);
            if (name.indexOf("Driver ") === 0) {
                return scalarProperty(driverLayers[parseInt(name.substring(7), 10) - 1]);
            }
            throw new Error("missing effect " + name);
        }
    };
}

function makeDriver(point, rect, threeD) {
    return {
        hasVideo: true,
        anchorPoint: threeD ? [0, 0, 0] : [0, 0],
        sourceRectAtTime: function () { return rect || {left: 0, top: 0, width: 0, height: 0}; },
        toWorld: function (value) {
            return [point[0] + value[0], point[1] + value[1], (point[2] || 0) + (value[2] || 0)];
        }
    };
}

function build(id, kind, dimensions, offset, driverCount) {
    var names = {position: "Move", scale: "Scale", rotation: "Rotate", opacity: "Opacity"};
    var amounts = {position: 50, scale: 30, rotation: 15, opacity: -50};
    return builderContext.buildExpression({
        instanceId: id,
        kind: kind,
        linkName: "ProxRig",
        amountName: names[kind],
        defaultAmount: amounts[kind],
        driverCount: driverCount === undefined ? 1 : driverCount,
        dimensions: dimensions || 2,
        offset: offset || [0, 0, 0]
    });
}

function evaluate(expression, options) {
    var layer = {
        hasParent: !!options.parent,
        parent: options.parent || null,
        anchorPoint: options.anchorPoint || [0, 0],
        effect: function (name) {
            if (name !== "ProxRig") throw new Error("wrong link");
            return scalarProperty(options.controller);
        },
        toWorld: options.toWorld || function (value) {
            var z = (options.position.length > 2 ? options.position[2] : 0) +
                (value.length > 2 ? value[2] : 0);
            return [options.position[0] + value[0], options.position[1] + value[1], z];
        }
    };
    return vm.runInNewContext(expression, {
        value: options.value,
        thisLayer: layer,
        effect: layer.effect,
        thisComp: {layer: function (value) { return value; }},
        Math: Math,
        time: options.time || 0
    });
}

var driverA = makeDriver([100, 0, 0]);
var controller = makeController([driverA]);
var positionExpression = build("pr_test", "position", 2);
new vm.Script(positionExpression);
assert(positionExpression.indexOf("// ProxRig:v9:pr_test:position") === 0, "expression tag is not exact");
assert(positionExpression.indexOf("return 1-u*u") >= 0, "fixed ease-out falloff is missing");
close(evaluate(positionExpression, {
    value: [0, 0], position: [0, 0], controller: controller
}), [37.5, 0], 0.001, "Move response is wrong");
close(evaluate(build("pr_test", "scale", 2), {
    value: [100, 100], position: [0, 0], controller: controller
}), [122.5, 122.5], 0.001, "Scale response is wrong");
close(evaluate(build("pr_test", "rotation", 2), {
    value: 0, position: [0, 0], controller: controller
}), 11.25, 0.001, "Rotate response is wrong");
close(evaluate(build("pr_test", "opacity", 2), {
    value: 100, position: [0, 0], controller: controller
}), 62.5, 0.001, "Opacity response is wrong");

var combinedController = makeController([driverA], {move: 50});
var movedPosition = evaluate(positionExpression, {
    value: [0, 0], position: [0, 0], controller: combinedController
});
close(evaluate(build("pr_test", "scale", 2), {
    value: [100, 100], position: movedPosition, controller: combinedController
}), [122.5, 122.5], 0.001, "Move changed Scale proximity");
close(evaluate(build("pr_test", "rotation", 2), {
    value: 0, position: movedPosition, controller: combinedController
}), 11.25, 0.001, "Move changed Rotate proximity");
close(evaluate(build("pr_test", "opacity", 2), {
    value: 100, position: movedPosition, controller: combinedController
}), 62.5, 0.001, "Move changed Opacity proximity");

var negativeMoveController = makeController([driverA], {move: -50});
var negativeMovedPosition = evaluate(positionExpression, {
    value: [0, 0], position: [0, 0], controller: negativeMoveController
});
close(evaluate(build("pr_test", "scale", 2), {
    value: [100, 100], position: negativeMovedPosition, controller: negativeMoveController
}), [122.5, 122.5], 0.001, "Negative Move changed Scale proximity");

var multiController = makeController([makeDriver([-300, 0, 0]), driverA], {move: 50});
var multiMovedPosition = evaluate(build("pr_multi", "position", 2, null, 2), {
    value: [0, 0], position: [0, 0], controller: multiController
});
close(evaluate(build("pr_multi", "scale", 2, null, 2), {
    value: [100, 100], position: multiMovedPosition, controller: multiController
}), [122.5, 122.5], 0.001, "Multiple drivers changed shared proximity");

var driver3D = makeDriver([100, 0, 100], null, true);
var controller3D = makeController([driver3D], {move: 50});
var movedPosition3D = evaluate(build("pr_3d", "position", 3), {
    value: [0, 0, 0], position: [0, 0, 0], anchorPoint: [0, 0, 0], controller: controller3D
});
close(evaluate(build("pr_3d", "scale", 3), {
    value: [100, 100, 100], position: movedPosition3D, anchorPoint: [0, 0, 0], controller: controller3D
}), [115, 115, 115], 0.001, "3D Move changed Scale proximity");

close(evaluate(build("pr_out", "scale", 2), {
    value: [100, 100], position: [0, 0], controller: makeController([makeDriver([300, 0, 0])])
}), [100, 100], 0.001, "Falloff did not reach zero at Range");

var replaceableDrivers = [driverA];
var replaceableController = makeController(replaceableDrivers);
close(evaluate(positionExpression, {
    value: [0, 0], position: [0, 0], controller: replaceableController
}), [37.5, 0], 0.001, "initial driver response is wrong");
replaceableDrivers[0] = makeDriver([-100, 0, 0]);
close(evaluate(positionExpression, {
    value: [0, 0], position: [0, 0], controller: replaceableController
}), [-37.5, 0], 0.001, "direct Driver control replacement did not take effect");

var nearestController = makeController([makeDriver([500, 0, 0]), makeDriver([50, 0, 0])]);
close(evaluate(build("pr_near", "position", 2, null, 2), {
    value: [0, 0], position: [0, 0], controller: nearestController
}), [46.875, 0], 0.001, "nearest driver was not used");

var visualDriver = makeDriver([80, 0, 0], {left: 0, top: 0, width: 40, height: 20}, false);
close(evaluate(positionExpression, {
    value: [0, 0], position: [0, 0], controller: makeController([visualDriver])
}), [37.189515, 3.7189515], 0.001, "2D driver visible center was ignored");
var threeDDriver = makeDriver([80, 0, 0], {left: 0, top: 0, width: 40, height: 20}, true);
close(evaluate(positionExpression, {
    value: [0, 0], position: [0, 0], controller: makeController([threeDDriver])
}), [42, 0], 0.001, "3D driver did not use its anchor");

var invalidDriver = {hasVideo: false, toWorld: function () { return [100, 0, 0]; }};
close(evaluate(positionExpression, {
    value: [12, 34], position: [12, 34], controller: makeController([invalidDriver])
}), [12, 34], 0.001, "invalid driver fallback is unsafe");

var missingControllerLayer = {
    hasParent: false,
    parent: null,
    anchorPoint: [0, 0],
    effect: function () { throw new Error("deleted link"); },
    toWorld: function () { return [0, 0, 0]; }
};
close(vm.runInNewContext(positionExpression, {
    value: [12, 34], thisLayer: missingControllerLayer, thisComp: {}, Math: Math, time: 0
}), [12, 34], 0.001, "missing guide fallback is unsafe");

var bakeSource = extractBetween(
    "    function valueDistance(first, second)",
    "    function propertyHasKeyInRange(property, start, end)"
);
var bakeContext = {};
vm.runInNewContext(bakeSource + "this.reducedSampleIndexes=reducedSampleIndexes;", bakeContext);
assert(bakeContext.reducedSampleIndexes([0, 1, 2], [10, 10, 10], 0.01).length === 1,
    "static Bake was not reduced to one value");
assert(bakeContext.reducedSampleIndexes([0, 1, 2], [0, 5, 10], 0.01).length === 2,
    "linear Bake retained redundant samples");
assert(bakeContext.reducedSampleIndexes([0, 1, 2], [0, 9, 10], 0.01).length === 3,
    "curved Bake discarded a required sample");

console.log("ProxRig smoke tests passed: " + passed);
