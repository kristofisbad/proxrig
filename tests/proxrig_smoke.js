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

assert(source.indexOf("// ProxRig v8") >= 0, "script version header is missing");
assert(source.indexOf('var EXPRESSION_TAG = "// ProxRig:v8"') >= 0, "v8 expression tag is missing");
assert(source.indexOf('var RIG_LINE_PREFIX = "ProxRig:v8;"') >= 0, "v8 metadata tag is missing");
assert(source.indexOf('var DRIVER_LINE_PREFIX = "ProxRigDriver:v8;"') >= 0,
    "driver identity metadata tag is missing");
assert(source.indexOf("comp.layers.addShape()") >= 0, "source-free Shape guide is missing");
assert(source.indexOf("comp.layers.addNull()") < 0, "ProxRig must not create Null helpers");
assert(source.indexOf("comp.layers.addSolid(") < 0, "ProxRig must not create Solid helpers");
assert(source.indexOf('"Set drivers"') >= 0, "compact Set drivers action is missing");
assert(source.indexOf('"Create reaction"') >= 0, "compact Create action is missing");
assert(source.indexOf('"Keep result"') >= 0, "Keep result action is missing");
assert(source.indexOf('"Remove reaction"') >= 0, "Remove reaction action is missing");
assert(source.indexOf("Set Selected as Driver") < 0, "old driver action remains");
assert(source.indexOf("Influence Radius:") < 0, "old numeric Range field remains");
assert(source.indexOf("Advanced") < 0, "old Advanced section remains");
assert(source.indexOf("Combine driver influence") < 0, "removed combine mode remains");
assert(source.indexOf("Reveal Controls") < 0, "removed Reveal action remains");
assert(source.indexOf('label: "Position"') >= 0, "Position label is not beginner-friendly");
assert(source.indexOf('label: "Rotation"') >= 0, "Rotation label is not beginner-friendly");
assert(source.indexOf("win.addEventListener(\"mousedown\"") >= 0, "panel-compatible refresh is missing");
assert(source.indexOf("win.layout.layout(true)") >= 0 && source.indexOf("win.layout.resize()") >= 0,
    "ScriptUI layout does not call layout and resize");
assert(source.indexOf("finally {\n            app.endUndoGroup();") >= 0,
    "undo groups are not closed through finally");
assert(source.indexOf("confirm(\n                    \"Remove this reaction?") >= 0,
    "Remove confirmation is missing");
assert(source.indexOf("user expression") >= 0, "foreign-expression rejection is missing");
assert(source.indexOf("separated Position dimensions") >= 0, "separated Position policy is missing");
assert(source.indexOf("parent with 0% Scale") >= 0, "zero-scale parent guard is missing");
assert(source.indexOf("MAX_BAKE_SAMPLES") >= 0, "Keep sample limit is missing");
assert(source.indexOf("propertyHasKeyInRange") >= 0, "user-key conflict check is missing");
assert(source.indexOf("reducedSampleIndexes") >= 0, "key reduction is missing");
assert(source.indexOf("LEGACY_EXPRESSION_PREFIX") >= 0, "legacy expression detection is missing");
assert(source.indexOf("LEGACY_CONTROL_PREFIX") >= 0, "v7 control cleanup support is missing");
assert(source.indexOf("OLDER_CONTROL_PREFIX") >= 0, "ProximityField control cleanup support is missing");
assert(source.indexOf("__PROXRIG_TEST_MODE__") >= 0, "in-app test API is missing");
assert(source.indexOf("function validateDriverControls(") >= 0 &&
    source.indexOf("Driver connections are animated") >= 0,
    "Update does not protect animated Driver connections");
assert(source.indexOf("contains an incompatible") >= 0,
    "Update does not protect conflicting guide controls");
assert(source.indexOf("animated or expression-controlled ProxRig connection") >= 0 &&
    source.indexOf("has a changed ProxRig connection") >= 0,
    "Update does not protect changed target connections");
assert(source.indexOf("removeOwnedEffect = property.numKeys === 0") >= 0,
    "Remove does not preserve user-modified driver identity controls");
assert(selfTest.indexOf("var EXPECTED_TESTS = 79;") >= 0,
    "ProxRig self-test count is stale");
assert(selfTest.indexOf("Remove preserves user content added to the guide") >= 0,
    "guide user-content preservation is not covered");
assert(selfTest.indexOf("Legacy cleanup preserves controls with user content") >= 0,
    "legacy guide user-content preservation is not covered");
assert(selfTest.indexOf("Update refuses duplicate Driver connections atomically") >= 0,
    "duplicate Driver-connection Update safety is not covered");
assert(selfTest.indexOf("Update refuses duplicate target connections atomically") >= 0,
    "duplicate target-connection Update safety is not covered");
assert(selfTest.indexOf("Remove preserves a redirected target connection") >= 0,
    "redirected target-connection preservation is not covered");
assert(source.indexOf("function controllerHasUserContent") >= 0 &&
    source.indexOf("function generatedEffectHasUserAnimation") >= 0 &&
    source.indexOf("function findControllers") >= 0 &&
    source.indexOf("controlsKept: controlsKept") >= 0,
    "Remove does not detach a guide containing user content");
new vm.Script(selfTest, {filename: "ProxRig-SelfTest.jsx"});

var metadataSource = extractBetween(
    "    function splitCommentLines(comment)",
    "    function propertyIdsFromData(data)"
);
assert(source.indexOf("function findUniqueEffect(") >= 0,
    "destructive effect cleanup must require an unambiguous match");
assert(source.indexOf("function driverControlSequenceIsSafe(") >= 0 &&
    source.indexOf("function validateUpdateControlIdentity(") >= 0,
    "damaged or duplicate ProxRig controls must be rejected safely");
var expressionOwnerSource = extractBetween(
    "    function expressionFirstLine(expression)",
    "    function layerRigId(layer)"
);
var metadataContext = {};
vm.runInNewContext(
    'var RIG_LINE_PREFIX="ProxRig:v8;";' +
    'var DRIVER_LINE_PREFIX="ProxRigDriver:v8;";' +
    'var EXPRESSION_PREFIX="// ProxRig:";' +
    'var EXPRESSION_TAG="// ProxRig:v8";' +
    'var LEGACY_EXPRESSION_PREFIX="// ProximityField:";' +
    metadataSource + expressionOwnerSource +
    "this.parseRigLine=parseRigLine;this.buildRigLine=buildRigLine;" +
    "this.writeRigData=writeRigData;this.clearRigData=clearRigData;" +
    "this.parseDriverIdentity=parseDriverIdentity;this.writeDriverIdentity=writeDriverIdentity;" +
    "this.stripDriverIdentity=stripDriverIdentity;" +
    "this.expressionInstanceId=expressionInstanceId;this.expressionKind=expressionKind;" +
    "this.expressionOwnedBy=expressionOwnedBy;this.expressionIsOurs=expressionIsOurs;",
    metadataContext
);

var line = metadataContext.buildRigLine({
    id: "pr_1",
    role: "target",
    linkName: "ProxRig Link 2",
    props: ["position", "scale"],
    offset: [1.5, -2, 0]
});
var parsed = metadataContext.parseRigLine("User note\n" + line);
assert(parsed.id === "pr_1" && parsed.role === "target", "metadata identity did not round-trip");
assert(parsed.link === "ProxRig Link 2", "metadata link did not round-trip");
assert(parsed.props === "position,scale", "metadata properties did not round-trip");
var commentLayer = { comment: "User note" };
metadataContext.writeRigData(commentLayer, { id: "pr_2", role: "controller", props: ["scale"] });
assert(commentLayer.comment.indexOf("User note") >= 0, "write removed the user comment");
metadataContext.clearRigData(commentLayer);
assert(commentLayer.comment === "User note", "cleanup did not restore the user comment");
metadataContext.writeDriverIdentity(commentLayer, "pr_1", "ProxRig driver link", 12345);
metadataContext.writeDriverIdentity(commentLayer, "pr_2", "ProxRig driver link 2", 67890);
assert(metadataContext.parseDriverIdentity(commentLayer.comment, "pr_1").token === "12345",
    "driver identity did not round-trip");
commentLayer.comment = metadataContext.stripDriverIdentity(commentLayer.comment, "pr_1");
assert(metadataContext.parseDriverIdentity(commentLayer.comment, "pr_1") === null,
    "one driver identity was not removed");
assert(metadataContext.parseDriverIdentity(commentLayer.comment, "pr_2") !== null,
    "another instance's driver identity was removed");
assert(metadataContext.expressionOwnedBy("// ProxRig:v8:pr_1:scale\nvalue", "pr_1", "scale"),
    "exact expression owner was not detected");
assert(!metadataContext.expressionOwnedBy("// ProxRig:v8:pr_10:scale\nvalue", "pr_1", "scale"),
    "instance id prefix collision was accepted");
assert(metadataContext.expressionIsOurs({ expression: "// ProxRig:v7\nvalue" }),
    "v7 expression was not recognized");
assert(metadataContext.expressionIsOurs({ expression: "// ProximityField:v6\nvalue" }),
    "ProximityField expression was not recognized");
assert(!metadataContext.expressionIsOurs({ expression: "// User\nvalue" }),
    "user expression was claimed");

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
    'var EXPRESSION_TAG="// ProxRig:v8";' +
    'var RESPONSE_NAME="Response";' +
    'var RANGE_NAME="Range";' +
    'var DRIVER_PREFIX="Driver ";' +
    helperSource + builderSource +
    "this.buildExpression=buildExpression;",
    builderContext
);

function scalarProperty(value) {
    var property = function () { return value; };
    return property;
}

function responseProperty(callback) {
    var property = function () { return property; };
    property.numKeys = 2;
    property.key = function (index) {
        return index === 1 ? { time: 0, value: 0 } : { time: 1, value: 100 };
    };
    property.valueAtTime = callback || function (time) { return time * 100; };
    return property;
}

function makeController(driverLayers, responseCallback) {
    return {
        effect: function (name) {
            if (name === "Range") return scalarProperty(200);
            if (name === "Response") return responseProperty(responseCallback);
            if (name === "Pull distance") return scalarProperty(50);
            if (name === "Scale amount") return scalarProperty(30);
            if (name === "Rotation amount") return scalarProperty(15);
            if (name === "Opacity amount") return scalarProperty(-50);
            if (name.indexOf("Driver ") === 0) {
                var index = parseInt(name.substring(7), 10) - 1;
                return scalarProperty(driverLayers[index]);
            }
            throw new Error("missing effect " + name);
        }
    };
}

function makeDriver(point, rect, token) {
    return {
        anchorPoint: [0, 0],
        sourceRectAtTime: function () { return rect || { left: 0, top: 0, width: 0, height: 0 }; },
        effect: function (name) {
            if (name !== "ProxRig driver link") throw new Error("missing driver identity");
            return scalarProperty(token || 101);
        },
        toWorld: function (value) { return [point[0] + value[0], point[1] + value[1], point[2] || 0]; }
    };
}

function makeCameraDriver(point) {
    return {
        effect: function () { return scalarProperty(101); },
        toWorld: function (value) {
            if (!value || value.length !== 3) throw new Error("camera needs a 3D local point");
            return [point[0] + value[0], point[1] + value[1], point[2] + value[2]];
        }
    };
}

function build(id, kind, dimensions, offset, driverCount) {
    var names = {
        position: "Pull distance",
        scale: "Scale amount",
        rotation: "Rotation amount",
        opacity: "Opacity amount"
    };
    var amounts = { position: 50, scale: 30, rotation: 15, opacity: -50 };
    return builderContext.buildExpression({
        instanceId: id,
        kind: kind,
        linkName: "ProxRig Link",
        amountName: names[kind],
        defaultAmount: amounts[kind],
        driverCount: driverCount === undefined ? 1 : driverCount,
        driverIdentities: driverCount === 2 ? [
            { name: "ProxRig driver link", token: 101 },
            { name: "ProxRig driver link", token: 102 }
        ] : [{ name: "ProxRig driver link", token: 101 }],
        dimensions: dimensions || 2,
        offset: offset || [0, 0, 0]
    });
}

function evaluate(expression, options) {
    var controller = options.controller;
    var layer = {
        hasParent: !!options.parent,
        parent: options.parent || null,
        anchorPoint: options.anchorPoint || [0, 0],
        effect: function (name) {
            if (name !== "ProxRig Link") throw new Error("wrong link");
            return scalarProperty(controller);
        },
        toWorld: options.toWorld || function (value) {
            return [options.position[0] + value[0], options.position[1] + value[1], value.length > 2 ? value[2] : 0];
        }
    };
    return vm.runInNewContext(expression, {
        value: options.value,
        thisLayer: layer,
        effect: layer.effect,
        thisComp: { layer: function (value) { return value; } },
        Math: Math,
        time: options.time || 0
    });
}

var driverA = makeDriver([100, 0, 0]);
var controller = makeController([driverA]);
var positionExpression = build("pr_test", "position", 2, [0, 0, 0]);
new vm.Script(positionExpression);
assert(positionExpression.indexOf("// ProxRig:v8:pr_test:position") === 0, "expression tag is not exact");
close(evaluate(positionExpression, {
    value: [0, 0],
    position: [0, 0],
    controller: controller
}), [25, 0], 0.001, "Position response is wrong");
var scaleExpression = build("pr_test", "scale", 2, [0, 0, 0]);
close(evaluate(scaleExpression, {
    value: [100, 100],
    position: [0, 0],
    controller: controller
}), [115, 115], 0.001, "Scale response is wrong");
close(evaluate(build("pr_test", "rotation", 2, [0, 0, 0]), {
    value: 0,
    position: [0, 0],
    controller: controller
}), 7.5, 0.001, "Rotation response is wrong");
close(evaluate(build("pr_test", "opacity", 2, [0, 0, 0]), {
    value: 100,
    position: [0, 0],
    controller: controller
}), 75, 0.001, "Opacity response is wrong");

var nearestController = makeController([
    makeDriver([500, 0, 0], null, 101),
    makeDriver([50, 0, 0], null, 102)
]);
close(evaluate(build("pr_near", "position", 2, [0, 0, 0], 2), {
    value: [0, 0],
    position: [0, 0],
    controller: nearestController
}), [37.5, 0], 0.001, "nearest driver was not used");

var staleDriver = makeDriver([100, 0, 0], null, 999);
close(evaluate(positionExpression, {
    value: [12, 34],
    position: [12, 34],
    controller: makeController([staleDriver])
}), [12, 34], 0.001, "a stale Layer Control was accepted as the original driver");

var curvedController = makeController([driverA], function (time) { return time * time * 100; });
close(evaluate(scaleExpression, {
    value: [100, 100],
    position: [0, 0],
    controller: curvedController
}), [107.5, 107.5], 0.001, "custom Response easing was ignored");

var visualDriver = makeDriver([80, 0, 0], { left: 0, top: 0, width: 40, height: 20 });
close(evaluate(positionExpression, {
    value: [0, 0],
    position: [0, 0],
    controller: makeController([visualDriver])
}), [24.75186, 2.47519], 0.001, "driver visible center was ignored");

close(evaluate(scaleExpression, {
    value: [100, 100],
    position: [0, 0],
    controller: makeController([makeCameraDriver([100, 0, 0])])
}), [115, 115], 0.001, "camera/light driver fallback was ignored");

var missingControllerLayer = {
    hasParent: false,
    parent: null,
    anchorPoint: [0, 0],
    effect: function () { throw new Error("deleted link"); },
    toWorld: function () { return [0, 0, 0]; }
};
close(vm.runInNewContext(positionExpression, {
    value: [12, 34],
    thisLayer: missingControllerLayer,
    thisComp: {},
    Math: Math,
    time: 0
}), [12, 34], 0.001, "missing controller fallback is unsafe");

var parent = {
    toWorld: function (value) { return [value[0] * 2 + 10, value[1] * 3 + 20, value[2] || 0]; },
    fromWorld: function (value) { return [(value[0] - 10) / 2, (value[1] - 20) / 3, value[2] || 0]; },
    toWorldVec: function (value) { return [value[0] * 2, value[1] * 3, value[2] || 0]; }
};
var parentController = makeController([makeDriver([110, 20, 0])]);
close(evaluate(positionExpression, {
    value: [0, 0],
    position: [0, 0],
    controller: parentController,
    parent: parent
}), [12.5, 0], 0.001, "parent-space Position conversion is wrong");

var bakeSource = extractBetween(
    "    function valueDistance(first, second)",
    "    function propertyHasKeyInRange(property, start, end)"
);
var bakeContext = {};
vm.runInNewContext(bakeSource + "this.reducedSampleIndexes=reducedSampleIndexes;", bakeContext);
var staticIndexes = bakeContext.reducedSampleIndexes([0, 1, 2], [10, 10, 10], 0.01);
assert(staticIndexes.length === 1 && staticIndexes[0] === 0, "static bake was not reduced to one value");
var linearIndexes = bakeContext.reducedSampleIndexes([0, 1, 2], [0, 5, 10], 0.01);
assert(linearIndexes.length === 2, "linear bake retained redundant samples");
var curvedIndexes = bakeContext.reducedSampleIndexes([0, 1, 2], [0, 9, 10], 0.01);
assert(curvedIndexes.length === 3, "curved bake discarded a required sample");

console.log("ProxRig smoke tests passed: " + passed);
