// Node smoke test for ProxRig.jsx. Loads the script's test API with a stubbed
// After Effects host and checks behavior that does not need real AE.
var fs = require("fs");
var path = require("path");
var vm = require("vm");

var root = path.join(__dirname, "..");
var source = fs.readFileSync(path.join(root, "ProxRig.jsx"), "utf8");
var selfTest = fs.readFileSync(path.join(__dirname, "ProxRig-SelfTest.jsx"), "utf8");
var readme = fs.readFileSync(path.join(root, "README.md"), "utf8");
var passed = 0;

function assert(condition, message) {
    if (!condition) throw new Error(message);
    passed++;
}

function close(actual, expected, epsilon, message) {
    if (Array.isArray(expected)) {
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

function throwsRefusal(callback, message) {
    try {
        callback();
    } catch (error) {
        assert(error.proxRigRefusal === true, message + " threw an unexpected error: " + error.message);
        return error.message;
    }
    throw new Error(message + " did not refuse");
}

// ---------- Source guards ----------

// Strip comments, strings, and regex literals so prose cannot trip the checks.
function codeOnly(text) {
    return text
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/\/\/[^\n]*/g, "")
        .replace(/"(?:[^"\\\n]|\\.)*"/g, "\"\"")
        .replace(/'(?:[^'\\\n]|\\.)*'/g, "''");
}

var code = codeOnly(source);
var es3Violations = [
    [/=>/, "arrow function"], [/\blet\s/, "let"], [/\bconst\s/, "const"], [/`/, "template literal"],
    [/\bclass\s/, "class"], [/\.\.\.[A-Za-z_$]/, "spread"],
    [/\.(forEach|map|filter|reduce|some|every|find|includes|trim|startsWith|endsWith)\(/, "post-ES3 method"],
    [/\bJSON\./, "JSON"], [/\bObject\.(keys|assign|values|entries|defineProperty)\b/, "post-ES3 Object API"]
];
for (var v = 0; v < es3Violations.length; v++) {
    var match = es3Violations[v][0].exec(code);
    assert(!match, "ProxRig.jsx uses ES3-incompatible syntax: " + es3Violations[v][1]);
}
var selfTestCode = codeOnly(selfTest);
for (v = 0; v < es3Violations.length; v++) {
    assert(!es3Violations[v][0].test(selfTestCode),
        "ProxRig-SelfTest.jsx uses ES3-incompatible syntax: " + es3Violations[v][1]);
}
new vm.Script(selfTest, { filename: "ProxRig-SelfTest.jsx" });
assert(!/[^\x00-\x7f]/.test(source) && !/[^\x00-\x7f]/.test(selfTest),
    "ExtendScript files must be ASCII; write non-ASCII characters as \\uXXXX escapes");

assert(code.indexOf("addNull(") < 0 && code.indexOf("addSolid(") < 0, "helpers must be source-free Shape layers");
assert(code.indexOf("scheduleTask") < 0, "the panel must not poll");
assert(!/addEventListener\("mouse(over|move)"/.test(source) && /addEventListener\("mousedown"/.test(source),
    "the panel must not refresh on mouseover or mousemove");
assert(code.split("beginUndoGroup(").length === 2, "undo groups must open only through withUndoGroup");
assert(!/[^.]\b(alert|confirm)\(/.test(extractPanel()),
    "panel code must go through host.alert and host.confirm");

function extractPanel() {
    var start = source.indexOf("    function buildPanel(");
    var end = source.indexOf("    // ========== ENTRY POINT");
    assert(start > 0 && end > start, "panel builder markers are missing");
    return codeOnly(source.substring(start, end));
}

// No visible version numbers: only the hidden ownership tags may carry one.
var literals = source.match(/"(?:[^"\\\n]|\\.)*"/g) || [];
for (var l = 0; l < literals.length; l++) {
    var literal = literals[l];
    if (/^"(\/\/ )?ProxRig:v/.test(literal)) continue;
    assert(!/\bv\d+\b/i.test(literal), "visible version number in " + literal);
}
assert(!/\bv\d+\b/.test(readme), "README shows a version number");
assert(!/\bv\d+\b/.test(source.split("\n").slice(0, 5).join("\n")), "the script header shows a version number");

// ---------- Load the test API ----------

var undo = { begin: 0, end: 0 };
var host = {
    $: { global: { __PROXRIG_TEST_MODE__: true } },
    app: {
        beginUndoGroup: function () { undo.begin++; },
        endUndoGroup: function () { undo.end++; }
    }
};
vm.runInNewContext(source, host, { filename: "ProxRig.jsx" });
var api = host.$.global.__PROXRIG_TEST_API__;
assert(api && typeof api.buildPanel === "function", "test API did not load");

// ---------- Ownership metadata ----------

var line = api.buildRigLine({
    id: "pr_1",
    role: "target",
    linkName: "ProxRig 2",
    props: ["position", "scale"],
    offset: [1.5, -2, 0]
});
var parsed = api.parseRigLine("User note\n" + line);
assert(parsed.id === "pr_1" && parsed.role === "target", "metadata identity did not round-trip");
assert(parsed.link === "ProxRig 2", "metadata link did not round-trip");
assert(parsed.props === "position,scale", "metadata properties did not round-trip");
assert(api.parseRigLine("MyProxRig:v9;id=x;role=target;") === null, "metadata matched without a line boundary");
var commentLayer = { comment: "User note" };
api.writeRigData(commentLayer, { id: "pr_2", role: "controller", props: ["scale"] });
assert(commentLayer.comment === "User note\n" + api.buildRigLine({ id: "pr_2", role: "controller", props: ["scale"] }),
    "metadata was not appended below the user comment");
api.clearRigData(commentLayer);
assert(commentLayer.comment === "User note", "metadata cleanup changed the user comment");
assert(api.expressionOwnedBy("// ProxRig:v9:pr_1:scale\nvalue", "pr_1", "scale"), "exact owner was not detected");
assert(!api.expressionOwnedBy("// ProxRig:v9:pr_1:scale\nvalue", "pr_1", "opacity"), "owner ignored the kind");
assert(!api.expressionOwnedBy("// ProxRig:v9:pr_12:scale\nvalue", "pr_1", "scale"), "owner matched an id prefix");
assert(!api.expressionOwnedBy("// ProxRig:v8:pr_1:scale\nvalue", "pr_1", "scale"), "an old expression was claimed");
assert(!api.expressionIsOurs({ expression: "// ProximityField:v6\nvalue" }), "a ProximityField expression was claimed");

// ---------- Reaction math ----------

function scalarProperty(value) {
    return function () { return value; };
}

// A guide stub. Omitted amounts behave like deleted controls.
function makeController(driverLayers, values) {
    values = values || {};
    var amounts = { Range: 200, Scale: 30, Rotate: 15, Opacity: -50 };
    for (var key in values) amounts[key] = values[key];
    return {
        index: 99,
        effect: function (name) {
            if (name.indexOf("Driver ") === 0) return scalarProperty(driverLayers[parseInt(name.substring(7), 10) - 1]);
            if (amounts[name] === undefined || amounts[name] === null) throw new Error("missing effect " + name);
            return scalarProperty(amounts[name]);
        }
    };
}

// A driver at `point`, or at point(t) when `point` is a function of time.
var driverIndex = 10;
function makeDriver(point, rect, threeD) {
    var at = typeof point === "function" ? point : function () { return point; };
    var anchor = threeD ? [0, 0, 0] : [0, 0];
    anchor.valueAtTime = function () { return threeD ? [0, 0, 0] : [0, 0]; };
    return {
        index: driverIndex++,
        hasVideo: true,
        anchorPoint: anchor,
        sourceRectAtTime: function () { return rect || { left: 0, top: 0, width: 0, height: 0 }; },
        toWorld: function (value, t) {
            var p = at(t || 0);
            return [p[0] + value[0], p[1] + value[1], (p[2] || 0) + (value[2] || 0)];
        }
    };
}

function build(id, kind, options) {
    options = options || {};
    var names = { position: "Move", scale: "Scale", rotation: "Rotate", opacity: "Opacity" };
    return api.buildExpression({
        instanceId: id,
        kind: kind,
        linkName: "ProxRig",
        amountName: names[kind],
        hasMove: options.hasMove !== false,
        driverCount: options.driverCount || 1,
        dimensions: options.dimensions || 2,
        offset: options.offset || [0, 0, 0],
        lag: options.lag || 0,
        seed: options.seed || 0
    });
}

function evaluate(expression, options) {
    var layer = {
        index: 1,
        hasParent: false,
        parent: null,
        transform: { position: { value: options.position } },
        anchorPoint: options.anchorPoint || [0, 0],
        effect: function (name) {
            if (name !== "ProxRig") throw new Error("wrong link");
            return scalarProperty(options.controller);
        },
        toWorld: function (value) {
            var z = (options.position.length > 2 ? options.position[2] : 0) + (value.length > 2 ? value[2] : 0);
            return [options.position[0] + value[0], options.position[1] + value[1], z];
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
var controller = makeController([driverA], { Move: 50 });
var staticController = makeController([driverA]);
var positionExpression = build("pr_test", "position");
new vm.Script(positionExpression);
assert(positionExpression.indexOf("// ProxRig:v9:pr_test:position\n") === 0, "expression tag is not exact");
close(evaluate(positionExpression, { value: [0, 0], position: [0, 0], controller: controller }),
    [37.5, 0], 0.001, "Move response is wrong");
close(evaluate(build("pr_test", "scale"), { value: [100, 100], position: [0, 0], controller: staticController }),
    [122.5, 122.5], 0.001, "Scale response is wrong");
close(evaluate(build("pr_test", "rotation"), { value: 0, position: [0, 0], controller: staticController }),
    11.25, 0.001, "Rotate response is wrong");
close(evaluate(build("pr_test", "opacity"), { value: 100, position: [0, 0], controller: staticController }),
    62.5, 0.001, "Opacity response is wrong");
close(evaluate(build("pr_test", "opacity"), {
    value: 100, position: [0, 0], controller: makeController([driverA], { Opacity: 80 })
}), 100, 0.001, "Opacity was not clamped to 100");

// Move must not change the strength of the other reactions.
var movedPosition = evaluate(positionExpression, { value: [0, 0], position: [0, 0], controller: controller });
close(evaluate(build("pr_test", "scale"), { value: [100, 100], position: movedPosition, controller: controller }),
    [122.5, 122.5], 0.001, "Move changed Scale proximity");
close(evaluate(build("pr_test", "rotation"), { value: 0, position: movedPosition, controller: controller }),
    11.25, 0.001, "Move changed Rotate proximity");
var pushController = makeController([driverA], { Move: -50 });
var pushedPosition = evaluate(positionExpression, { value: [0, 0], position: [0, 0], controller: pushController });
close(pushedPosition, [-37.5, 0], 0.001, "negative Move did not push away");
close(evaluate(build("pr_test", "scale"), { value: [100, 100], position: pushedPosition, controller: pushController }),
    [122.5, 122.5], 0.001, "negative Move changed Scale proximity");
var multiController = makeController([makeDriver([-300, 0, 0]), driverA], { Move: 50 });
var multiMoved = evaluate(build("pr_multi", "position", { driverCount: 2 }),
    { value: [0, 0], position: [0, 0], controller: multiController });
close(evaluate(build("pr_multi", "scale", { driverCount: 2 }),
    { value: [100, 100], position: multiMoved, controller: multiController }),
    [122.5, 122.5], 0.001, "multiple drivers changed shared proximity");
var controller3D = makeController([makeDriver([100, 0, 100], null, true)], { Move: 50 });
var moved3D = evaluate(build("pr_3d", "position", { dimensions: 3 }),
    { value: [0, 0, 0], position: [0, 0, 0], anchorPoint: [0, 0, 0], controller: controller3D });
assert(moved3D.length === 3, "3D Move lost its Z component");
close(evaluate(build("pr_3d", "scale", { dimensions: 3 }),
    { value: [100, 100, 100], position: moved3D, anchorPoint: [0, 0, 0], controller: controller3D }),
    [115, 115, 115], 0.001, "3D Move changed Scale proximity");
assert(build("pr_test", "scale", { hasMove: false }).indexOf("function unmove") < 0,
    "the Move solver was emitted without a Move reaction");

// Falloff, nearest driver, and driver centers.
close(evaluate(build("pr_out", "scale"), {
    value: [100, 100], position: [0, 0], controller: makeController([makeDriver([300, 0, 0])])
}), [100, 100], 0.001, "falloff did not reach zero at Range");
close(evaluate(build("pr_near", "position", { driverCount: 2 }), {
    value: [0, 0], position: [0, 0],
    controller: makeController([makeDriver([500, 0, 0]), makeDriver([50, 0, 0])], { Move: 50 })
}), [46.875, 0], 0.001, "nearest driver was not used");
var replaceable = [driverA];
var replaceableController = makeController(replaceable, { Move: 50 });
evaluate(positionExpression, { value: [0, 0], position: [0, 0], controller: replaceableController });
replaceable[0] = makeDriver([-100, 0, 0]);
close(evaluate(positionExpression, { value: [0, 0], position: [0, 0], controller: replaceableController }),
    [-37.5, 0], 0.001, "direct Driver control replacement did not take effect");
close(evaluate(positionExpression, {
    value: [0, 0], position: [0, 0],
    controller: makeController([makeDriver([80, 0, 0], { left: 0, top: 0, width: 40, height: 20 }, false)], { Move: 50 })
}), [37.189515, 3.7189515], 0.001, "2D driver visible center was ignored");
close(evaluate(positionExpression, {
    value: [0, 0], position: [0, 0],
    controller: makeController([makeDriver([80, 0, 0], { left: 0, top: 0, width: 40, height: 20 }, true)], { Move: 50 })
}), [42, 0], 0.001, "3D driver did not use its anchor");
close(evaluate(build("pr_off", "scale", { offset: [100, 0, 0] }), {
    value: [100, 100], position: [0, 0], controller: makeController([makeDriver([100, 0, 0])])
}), [130, 130], 0.001, "2D target visible-center offset was ignored");

// Missing resources fall back to the underlying value.
close(evaluate(positionExpression, {
    value: [12, 34], position: [12, 34],
    controller: makeController([{ hasVideo: false, toWorld: function () { return [100, 0, 0]; } }], { Move: 50 })
}), [12, 34], 0.001, "invalid driver fallback is unsafe");
close(evaluate(build("pr_test", "scale"), {
    value: [100, 100], position: [0, 0], controller: makeController([driverA], { Scale: null })
}), [100, 100], 0.001, "a deleted amount control still reacted");
close(evaluate(build("pr_test", "scale"), {
    value: [100, 100], position: [0, 0], controller: makeController([driverA], { Range: null })
}), [100, 100], 0.001, "a deleted Range control still reacted");
close(evaluate(build("pr_test", "scale"), {
    value: [100, 100], position: [0, 0], controller: makeController([driverA], { Range: 0 })
}), [100, 100], 0.001, "Range 0 still reacted at a distance");
close(evaluate(build("pr_test", "scale"), {
    value: [100, 100], position: [0, 0], controller: makeController([driverA], { Range: 1e9 })
}), [130, 130], 0.001, "a huge Range did not give full strength");

// Inner Range: full strength inside it, easing out to Range.
function scaleAt(options) {
    return evaluate(build("pr_opt", "scale", options), {
        value: [100, 100], position: options.position || [0, 0], controller: options.controller, time: options.time
    });
}
close(scaleAt({ controller: makeController([driverA], { "Inner Range": 50 }) }),
    [126.666667, 126.666667], 0.001, "Inner Range falloff is wrong");
close(scaleAt({ controller: makeController([driverA], { "Inner Range": 150 }) }),
    [130, 130], 0.001, "a driver inside Inner Range was not full strength");
close(scaleAt({ controller: makeController([driverA], { "Inner Range": 500 }) }),
    [130, 130], 0.001, "Inner Range beyond Range broke the falloff");
close(scaleAt({ controller: makeController([makeDriver([300, 0, 0])], { "Inner Range": 500 }) }),
    [100, 100], 0.001, "Inner Range beyond Range reacted outside Range");

// Combine: strengths add (capped at 1) and pulls add (capped at length 1).
var left = makeDriver([-100, 0, 0]);
close(scaleAt({ driverCount: 2, controller: makeController([left, driverA]) }),
    [122.5, 122.5], 0.001, "nearest mode added drivers");
close(scaleAt({ driverCount: 2, controller: makeController([left, driverA], { Combine: 1 }) }),
    [130, 130], 0.001, "Combine did not add driver strengths");
close(evaluate(build("pr_opt", "position", { driverCount: 2 }), {
    value: [0, 0], position: [0, 0], controller: makeController([left, driverA], { Combine: 1, Move: 50 })
}), [0, 0], 0.001, "Combine pulls from opposite drivers did not cancel");
var corner = makeController([makeDriver([150, 0, 0]), makeDriver([0, 150, 0])], { Combine: 1, Move: 50 });
var cornerMoved = evaluate(build("pr_opt", "position", { driverCount: 2 }),
    { value: [0, 0], position: [0, 0], controller: corner });
close(cornerMoved, [21.875, 21.875], 0.001, "Combine pull is wrong");
close(scaleAt({ driverCount: 2, position: cornerMoved, controller: corner }),
    [126.25, 126.25], 0.001, "Move changed Scale proximity in Combine mode");

// AE returns Property objects, which are always truthy: options must read
// their .value, or Combine turns on for every rig.
function propertyObject(value) {
    return { value: value, valueOf: function () { return value; } };
}
var objectControls = makeController([left, driverA]);
objectControls.effect = (function (original) {
    return function (name) {
        if (name === "Combine" || name === "Inner Range") return function () { return propertyObject(0); };
        return original(name);
    };
}(objectControls.effect));
close(scaleAt({ driverCount: 2, controller: objectControls }),
    [122.5, 122.5], 0.001, "an off Combine Property object turned Combine on");

// Variation scales each target's amounts by 1 + Variation% * seed.
close(scaleAt({ seed: 1, controller: makeController([driverA], { Variation: 50 }) }),
    [133.75, 133.75], 0.001, "positive Variation is wrong");
close(scaleAt({ seed: -1, controller: makeController([driverA], { Variation: 50 }) }),
    [111.25, 111.25], 0.001, "negative Variation is wrong");
close(scaleAt({ seed: 1, controller: makeController([driverA]) }),
    [122.5, 122.5], 0.001, "a seed changed the result without Variation");
var varied = makeController([driverA], { Variation: 100, Move: 50 });
var variedMoved = evaluate(build("pr_opt", "position", { seed: 0.5 }),
    { value: [0, 0], position: [0, 0], controller: varied });
close(variedMoved, [56.25, 0], 0.001, "Variation did not scale Move");
close(scaleAt({ seed: 0.5, position: variedMoved, controller: varied }),
    [133.75, 133.75], 0.001, "Variation broke the Move inversion");

// Delay reads the drivers Delay * lag / Range seconds earlier.
var moving = makeDriver(function (t) { return [100 + 100 * t, 0, 0]; });
close(scaleAt({ time: 1, lag: 100, controller: makeController([moving]) }),
    [100, 100], 0.001, "a lag changed the result without Delay");
close(scaleAt({ time: 1, lag: 100, controller: makeController([moving], { Delay: 1 }) }),
    [113.125, 113.125], 0.001, "Delay did not read the earlier driver position");
close(scaleAt({ time: 1, lag: 100, controller: makeController([moving], { Delay: -1 }) }),
    [100, 100], 0.001, "a negative Delay looked into the future");
var delayed = makeController([moving], { Delay: 1, Move: 50 });
var delayedMoved = evaluate(build("pr_opt", "position", { lag: 100 }),
    { value: [0, 0], position: [0, 0], controller: delayed, time: 1 });
close(delayedMoved, [21.875, 0], 0.001, "Delay did not apply to Move");
close(scaleAt({ time: 1, lag: 100, position: delayedMoved, controller: delayed }),
    [113.125, 113.125], 0.001, "Delay broke the Move inversion");

// AE re-points a deleted guide or driver link to the control's own layer.
var selfLinkedLayer = {
    index: 1,
    hasParent: false,
    transform: { position: { value: [0, 0] } },
    anchorPoint: [0, 0],
    // A target that happens to hold Range, Scale, and Driver-like controls.
    effect: function (name) {
        var values = { ProxRig: null, Range: 200, Scale: 30, "Driver 1": driverA };
        return function () {
            if (name === "ProxRig") return selfLinkedLayer;
            return values[name] === undefined ? 0 : values[name];
        };
    },
    toWorld: function (value) { return [value[0], value[1], 0]; }
};
close(vm.runInNewContext(build("pr_test", "scale"), {
    value: [100, 100], thisLayer: selfLinkedLayer, effect: selfLinkedLayer.effect, thisComp: {}, Math: Math, time: 0
}), [100, 100], 0.001, "a self-linked target still reacted");
var guideAsDriver = makeController([driverA], {});
guideAsDriver.effect = (function (original) {
    return function (name) { return name === "Driver 1" ? function () { return guideAsDriver; } : original(name); };
}(guideAsDriver.effect));
guideAsDriver.hasVideo = true;
guideAsDriver.anchorPoint = [0, 0];
guideAsDriver.anchorPoint.valueAtTime = function () { return [0, 0]; };
guideAsDriver.sourceRectAtTime = function () { return { left: 0, top: 0, width: 0, height: 0 }; };
guideAsDriver.toWorld = function (value) { return [value[0], value[1], 0]; };
close(evaluate(build("pr_test", "scale"), { value: [100, 100], position: [0, 0], controller: guideAsDriver }),
    [100, 100], 0.001, "a deleted driver made the guide act as a driver");
var deletedGuideLayer = {
    hasParent: false,
    anchorPoint: [0, 0],
    effect: function () { throw new Error("deleted link"); },
    toWorld: function () { return [0, 0, 0]; }
};
close(vm.runInNewContext(positionExpression, {
    value: [12, 34], thisLayer: deletedGuideLayer, effect: deletedGuideLayer.effect, thisComp: {}, Math: Math, time: 0
}), [12, 34], 0.001, "missing guide fallback is unsafe");

// ---------- Bake reduction ----------

assert(api.reducedSampleIndexes([0, 1, 2], [10, 10, 10], 0.01).length === 1, "static Bake was not reduced to one value");
assert(api.reducedSampleIndexes([0, 1, 2], [0, 5, 10], 0.01).length === 2, "linear Bake kept redundant samples");
assert(api.reducedSampleIndexes([0, 1, 2], [0, 9, 10], 0.01).length === 3, "curved Bake dropped a required sample");
// Build array values inside the script's realm so `instanceof Array` holds.
assert(api.reducedSampleIndexes([0, 1, 2], vm.runInContext("[[0, 0], [5, 5], [10, 10]]", host), 0.01).length === 2,
    "array Bake kept redundant samples");
assert(api.workAreaTimes({ workAreaStart: 1, workAreaDuration: 1, frameDuration: 0.5 }).join(",") === "1,1.5,2",
    "work-area sampling is wrong");
throwsRefusal(function () {
    api.workAreaTimes({ workAreaStart: 0, workAreaDuration: 100000, frameDuration: 1 / 30 });
}, "an overlong work area");

// ---------- Undo groups ----------

undo.begin = undo.end = 0;
api.withUndoGroup("x", function () {});
try { api.withUndoGroup("x", function () { throw new Error("boom"); }); } catch (error) {}
assert(undo.begin === 2 && undo.end === 2, "undo groups are unbalanced when an action throws");

// Refused actions validate before opening an undo group.
function fakeLayer(comp, index, props) {
    var layer = { index: index, name: "Layer " + index, comment: "", locked: false, containingComp: comp };
    for (var key in props) layer[key] = props[key];
    return layer;
}
var fakeComp = { id: 7, numLayers: 0, time: 0, layers: [] };
fakeComp.layer = function (index) { return fakeComp.layers[index - 1]; };
var driver = fakeLayer(fakeComp, 1);
var target = fakeLayer(fakeComp, 2);
var locked = fakeLayer(fakeComp, 3, { locked: true, name: "Locked" });
fakeComp.layers = [driver, target, locked];
fakeComp.numLayers = 3;
var otherComp = { id: 8 };
undo.begin = undo.end = 0;
assert(throwsRefusal(function () { api.createRig(fakeComp, [], [target], ["scale"]); }, "Create without drivers") ===
    "Set drivers first.", "wrong refusal without drivers");
assert(throwsRefusal(function () { api.createRig(fakeComp, [driver], [], ["scale"]); }, "Create without targets") ===
    "Select targets.", "wrong refusal without targets");
assert(throwsRefusal(function () { api.createRig(fakeComp, [driver], [target], []); }, "Create without reactions") ===
    "Choose at least one reaction.", "wrong refusal without reactions");
assert(throwsRefusal(function () { api.createRig(fakeComp, [driver], [locked], ["scale"]); }, "Create on a locked target") ===
    "Locked is locked.", "wrong refusal for a locked target");
assert(throwsRefusal(function () { api.createRig(fakeComp, [driver], [driver], ["scale"]); }, "Create on a driver") ===
    "Layer 1 is a driver and a target.", "wrong refusal for a driver target");
throwsRefusal(function () { api.createRig(fakeComp, [fakeLayer(otherComp, 1)], [target], ["scale"]); },
    "Create with a driver from another comp");
throwsRefusal(function () { api.updateRig(fakeComp, "pr_missing", [driver], ["scale"]); }, "Update without a guide");
assert(undo.begin === 0 && undo.end === 0, "a refused action opened an undo group");


// A disabled ScriptUI button swallows the click before the mousedown refresh
// can enable it, so panel buttons must never be disabled, and a relabeled
// Create/Update must not run the other action.
assert(!/(applyButton|bakeButton|removeButton|setDriversButton)\.enabled\s*=/.test(source),
    "Panel buttons must never be disabled");
assert(source.indexOf("labelAtMousedown = applyButton.text;") >= 0 &&
    source.indexOf("clickedLabel !== expected") >= 0,
    "A click on a relabeled Create/Update must not run the other action");

console.log("ProxRig smoke tests passed: " + passed);
