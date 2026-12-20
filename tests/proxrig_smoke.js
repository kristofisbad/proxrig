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
    if (/^"(\/\/ )?(ProxRig|RigStack|AutoCarousel):v/.test(literal)) continue;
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
assert(api.parseRigLine("MyProxRig:v10;id=x;role=target;") === null, "metadata matched without a line boundary");
var commentLayer = { comment: "User note" };
api.writeRigData(commentLayer, { id: "pr_2", role: "controller", props: ["scale"] });
assert(commentLayer.comment === "User note\n" + api.buildRigLine({ id: "pr_2", role: "controller", props: ["scale"] }),
    "metadata was not appended below the user comment");
api.clearRigData(commentLayer);
assert(commentLayer.comment === "User note", "metadata cleanup changed the user comment");
function wrapPrBlock(id, kind, body) {
    return "// RigStack:v1\nvar rigStackValue = value;\n// ProxRig:v10:" + id + ":" + kind +
        " begin\nrigStackValue = (function (value) {\n" + body + "\n})(rigStackValue);\n// ProxRig:v10 end\nrigStackValue;";
}
assert(api.expressionOwnedBy(wrapPrBlock("pr_1", "scale", "return value;"), "pr_1", "scale"), "exact owner was not detected");
assert(api.expressionOwnedBy(wrapPrBlock("pr_1", "pose:0", "return value;"), "pr_1", "pose:0"), "pose owner was not detected");
assert(!api.expressionOwnedBy(wrapPrBlock("pr_1", "scale", "return value;"), "pr_1", "opacity"), "owner ignored the kind");
assert(!api.expressionOwnedBy(wrapPrBlock("pr_12", "scale", "return value;"), "pr_1", "scale"), "owner matched an id prefix");
assert(!api.expressionOwnedBy("// ProxRig:v9:pr_1:scale\nvalue", "pr_1", "scale"), "a v9 expression was claimed");
assert(!api.expressionOwnedBy("// ProxRig:v8:pr_1:scale\nvalue", "pr_1", "scale"), "an old expression was claimed");
assert(!api.expressionIsOurs({ expression: "// ProxRig:v9:pr_1:scale\nvalue" }), "a v9 expression was claimed as ours");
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
    var transformFn = function (name) {
        if (name === "ADBE Position_0") return { value: options.position[0] };
        if (name === "ADBE Position_1") return { value: options.position[1] };
        if (name === "ADBE Position_2") return { value: options.position[2] || 0 };
        return null;
    };
    transformFn.position = { value: options.position };
    var layer = {
        index: 1,
        hasParent: false,
        parent: null,
        threeDLayer: !!options.threeDLayer,
        transform: transformFn,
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
assert(positionExpression.indexOf("// RigStack:v1\nvar rigStackValue = value;\n// ProxRig:v10:pr_test:position begin\n") === 0,
    "expression tag is not exact RigStack v10");
assert(positionExpression.indexOf("keyValue(") === -1 &&
    build("pr_test", "scale").indexOf("keyValue(") === -1,
    "generated expression must not use keyValue(");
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
// A nested group (another tool or a Motion MCP batch already holds one) must
// not reach AE: only the outermost pair opens and closes, and the shared
// depth returns to 0 even when the inner action throws.
undo.begin = undo.end = 0;
api.withUndoGroup("outer", function () {
    api.withUndoGroup("inner", function () {});
    try { api.withUndoGroup("inner", function () { throw new Error("boom"); }); } catch (error) {}
});
assert(undo.begin === 1 && undo.end === 1, "a nested undo group reached AE");
assert(host.$.global.__aeUndoDepth === 0, "the shared undo depth did not return to 0");
host.$.global.__aeUndoDepth = 1;
undo.begin = undo.end = 0;
api.withUndoGroup("x", function () {});
assert(undo.begin === 0 && undo.end === 0, "an outer group held elsewhere was not respected");
assert(host.$.global.__aeUndoDepth === 1, "the outer depth was changed");
host.$.global.__aeUndoDepth = 0;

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
assert(!/(applyButton|bakeButton|removeButton|setDriversButton|setPoseButton)\.enabled\s*=/.test(source),
    "Panel buttons must never be disabled");
assert(source.indexOf("labelAtMousedown = applyButton.text;") >= 0 &&
    source.indexOf("clickedLabel !== expected") >= 0,
    "A click on a relabeled Create/Update must not run the other action");

// The mousedown refresh must not walk every property of every selected layer
// on each click: rig ids come from a cache keyed by layer.id and dropped when
// the selection signature changes or an action forces a refresh.
var panelCode = extractPanel();
assert(panelCode.indexOf("var rigIdCache = {};") >= 0 &&
    panelCode.indexOf("var rigIdCacheSignature = \"\";") >= 0,
    "The panel must keep a rig id cache and its selection signature");
var signatureBody = panelCode.substring(panelCode.indexOf("function rigIdSignature(comp, layers)"),
    panelCode.indexOf("function primeRigIdCache(comp, layers, force)"));
assert(signatureBody.indexOf("String(comp.id)") >= 0 && signatureBody.indexOf("layers[i].id") >= 0 &&
    signatureBody.indexOf("layers[i].comment") >= 0,
    "The rig id cache signature must cover the comp id plus each layer id and comment");
assert(/if \(force \|\| key !== rigIdCacheSignature\) \{\s*rigIdCache = \{\};/.test(panelCode),
    "A forced refresh must drop the rig id cache");
var cachedBody = panelCode.substring(panelCode.indexOf("function cachedLayerRigId("),
    panelCode.indexOf("function contextKey(comp, layers)"));
assert(cachedBody.indexOf("rigIdCache.hasOwnProperty(key)") >= 0 &&
    cachedBody.indexOf("var id = layerRigId(layer);") >= 0 &&
    cachedBody.indexOf("rigIdCache[key] = id;") >= 0,
    "cachedLayerRigId must fall back to layerRigId and store the answer by layer id");
assert(panelCode.indexOf("cachedLayerRigId(layers[i])") >= 0 &&
    panelCode.indexOf("selectionRigIds(layers, cachedLayerRigId)") >= 0,
    "The panel refresh must read rig ids through the cache");
assert(panelCode.indexOf("function refreshContext(force)") >= 0 &&
    panelCode.indexOf("primeRigIdCache(comp, layers, force);") >= 0 &&
    panelCode.indexOf("primeRigIdCache(comp, layers, force);") <
    panelCode.indexOf("var signature = contextKey(comp, layers);"),
    "refreshContext must prime the cache before it builds the context key");
assert(panelCode.indexOf("selectionContext(comp, layers, cachedLayerRigId)") >= 0,
    "runAction must classify the selection through the cache too");
var actionButtons = ["setDriversButton", "setPoseButton", "applyButton", "bakeButton", "removeButton"];
for (var b = 0; b < actionButtons.length; b++) {
    var handlerStart = panelCode.indexOf(actionButtons[b] + ".onClick");
    assert(handlerStart >= 0, actionButtons[b] + " has no click handler");
    var handlerEnd = panelCode.indexOf(".onClick", handlerStart + actionButtons[b].length + 8);
    if (handlerEnd < 0) handlerEnd = panelCode.indexOf("win.addEventListener(", handlerStart);
    assert(panelCode.substring(handlerStart, handlerEnd).indexOf("runAction(") >= 0,
        actionButtons[b] + " must run through runAction");
}
var runActionBody = panelCode.substring(panelCode.indexOf("function runAction(action)"),
    panelCode.indexOf("function cleanupDetails(cleanup)"));
assert(runActionBody.indexOf("refreshContext(true);") >= 0 &&
    runActionBody.indexOf("primeRigIdCache(comp, layers, true);") >= 0,
    "runAction must classify from fresh reads and force a refresh so no cached rig id outlives a mutation");

// ---------- RigStack v1 (shared contract) ----------

var acBlock = "// AutoCarousel:v11:id=ac_1 begin\nrigStackValue = (function (value) {\nreturn [value[0] + 100, value[1]];\n})(rigStackValue);\n// AutoCarousel:v11 end";
var prBlock = "// ProxRig:v10:pr_1:scale begin\nrigStackValue = (function (value) {\nreturn [value[0] * 2, value[1] * 2];\n})(rigStackValue);\n// ProxRig:v10 end";

var stackAcFirst = api.rigStackWith(api.rigStackWith("", acBlock), prBlock);
var stackPrFirst = api.rigStackWith(api.rigStackWith("", prBlock), acBlock);
assert(stackAcFirst === stackPrFirst, "RigStack order depended on apply order");
assert(stackAcFirst.indexOf("// AutoCarousel:v11:id=ac_1 begin") < stackAcFirst.indexOf("// ProxRig:v10:pr_1:scale begin"),
    "AutoCarousel block must come before ProxRig block");
var parsedStack = api.rigStackParse(stackAcFirst);
assert(parsedStack && parsedStack.blocks.length === 2, "RigStack did not parse both blocks");
assert(parsedStack.blocks[0].owner === "AutoCarousel" && parsedStack.blocks[1].owner === "ProxRig",
    "RigStack block owners are wrong");
var onlyPr = api.rigStackWithout(stackAcFirst, "AutoCarousel");
assert(api.rigStackParse(onlyPr).blocks.length === 1 && api.rigStackParse(onlyPr).blocks[0].owner === "ProxRig",
    "Removing AutoCarousel did not leave ProxRig");
var onlyAc = api.rigStackWithout(stackAcFirst, "ProxRig");
assert(api.rigStackParse(onlyAc).blocks.length === 1 && api.rigStackParse(onlyAc).blocks[0].owner === "AutoCarousel",
    "Removing ProxRig did not leave AutoCarousel");
assert(api.rigStackWithout(onlyAc, "AutoCarousel") === "", "Removing the last block did not clear the expression");
assert(api.rigStackParse("value * 2;") === null, "Foreign expression was parsed as RigStack");
assert(api.rigStackParse("// ProxRig:v9:pr_1:scale\nvalue;") === null, "v9 expression was parsed as RigStack");
assert(api.rigStackParse("// RigStack:v1\nvar rigStackValue = value;\n// AutoCarousel:v10:id=x begin\n// AutoCarousel:v10 end\nrigStackValue;") === null,
    "Older AutoCarousel v10 block was parsed as RigStack");
assert(api.rigStackWith("value * 2;", prBlock) === null, "rigStackWith overwrote a foreign expression");
var stackedScaleExpr = api.buildExpression({
    instanceId: "pr_stack",
    kind: "scale",
    linkName: "ProxRig",
    amountName: "Scale",
    hasMove: false,
    driverCount: 1,
    dimensions: 2,
    offset: [0, 0, 0],
    lag: 0,
    seed: 0,
    existingExpression: api.rigStackWith("", "// AutoCarousel:v11:id=ac_1 begin\nrigStackValue = (function (value) {\nreturn [value[0] + 100, value[1] + 100];\n})(rigStackValue);\n// AutoCarousel:v11 end")
});
assert(api.rigStackParse(stackedScaleExpr).blocks.length === 2, "buildExpression did not preserve AutoCarousel block");
close(evaluate(stackedScaleExpr, { value: [100, 100], position: [0, 0], controller: staticController }),
    [245, 245], 0.001, "Stacked AutoCarousel + ProxRig Scale math is wrong");

// ---------- Pose math, matching, Time Remap, and conflicts ----------

function makeKeyedProp(restVal, fullVal) {
    return {
        numKeys: 2,
        key: function (k) { return { value: k === 1 ? restVal : fullVal }; }
    };
}
function buildPoseExprForTest(parts, options) {
    options = options || {};
    var expr = api.buildPoseExpression({
        instanceId: "pr_pose",
        kind: "pose:0",
        linkName: "ProxRig",
        hasMove: !!options.hasMove,
        isPosition: !!options.isPosition,
        separatedAxis: options.separatedAxis !== undefined ? options.separatedAxis : -1,
        driverCount: options.drivers ? options.drivers.length : 1,
        offset: [0, 0, 0],
        lag: options.lag || 0,
        seed: options.seed || 0,
        parts: parts,
        existingExpression: options.existingExpression || ""
    });
    assert(expr.indexOf("keyValue(") === -1, "Pose expression must not use keyValue(");
    return expr;
}
function evaluatePose(parts, poseProps, options) {
    options = options || {};
    // Support callable layer("ADBE Transform Group")("ADBE Scale") syntax in AE expressions.
    var poseFn = function (name) { return poseProps[name]; };
    poseFn.index = 50;
    poseFn.effect = function (name) { return poseProps[name]; };
    var ctrl = makeController(options.drivers || [driverA], options.controls);
    var origEffect = ctrl.effect;
    ctrl.effect = function (name) {
        if (name === "Pose") return scalarProperty(poseFn);
        return origEffect(name);
    };
    var expr = buildPoseExprForTest(parts, options);
    new vm.Script(expr);
    return evaluate(expr, {
        value: options.value,
        position: options.position || [0, 0],
        controller: ctrl,
        time: options.time || 0,
        threeDLayer: !!options.threeDLayer
    });
}
function makeGroup(children) {
    var fn = function (name) { return children[name]; };
    return fn;
}
// Additive (slider / Time Remap)
close(evaluatePose(
    [{ accessor: '("ADBE Time Remapping")', kind: 0, src: -1, dst: -1 }],
    { "ADBE Time Remapping": makeKeyedProp(0, 4) },
    { value: 1 }
), 4, 0.001, "Pose additive / Time Remap math is wrong");
// Proportional (Scale) + zero rest fallback
close(evaluatePose(
    [{ accessor: '("ADBE Transform Group")("ADBE Scale")', kind: 1, src: -1, dst: -1 }],
    { "ADBE Transform Group": makeGroup({ "ADBE Scale": makeKeyedProp([100, 100], [200, 150]) }) },
    { value: [50, 80] }
), [87.5, 110], 0.001, "Pose proportional math is wrong");
close(evaluatePose(
    [{ accessor: '("ADBE Transform Group")("ADBE Scale")', kind: 1, src: -1, dst: -1 }],
    { "ADBE Transform Group": makeGroup({ "ADBE Scale": makeKeyedProp([0, 100], [40, 200]) }) },
    { value: [10, 50] }
), [40, 87.5], 0.001, "Pose proportional zero-rest fallback is wrong");
// Color
close(evaluatePose(
    [{ accessor: '("ADBE Effect Parade")("Tint")("ADBE Tint-0001")', kind: 3, src: -1, dst: -1 }],
    { "ADBE Effect Parade": makeGroup({ Tint: makeGroup({ "ADBE Tint-0001": makeKeyedProp([0, 0, 0, 1], [1, 0, 0.4, 1]) }) }) },
    { value: [0.2, 0.4, 0, 1] }
), [0.8, 0.1, 0.3, 1], 0.001, "Pose color math is wrong");
// Exact (dropdown / hold): strength at [100,0] with Range=200 is 0.75 (>= 0.5), at [150,0] is 0.4375 (< 0.5)
assert(evaluatePose(
    [{ accessor: '("ADBE Effect Parade")("Menu")("ADBE Dropdown-0001")', kind: 2, src: -1, dst: -1 }],
    { "ADBE Effect Parade": makeGroup({ Menu: makeGroup({ "ADBE Dropdown-0001": makeKeyedProp(1, 3) }) }) },
    { value: 2, position: [0, 0] }
) === 3, "Pose exact math >= 0.5 did not pick full");
assert(evaluatePose(
    [{ accessor: '("ADBE Effect Parade")("Menu")("ADBE Dropdown-0001")', kind: 2, src: -1, dst: -1 }],
    { "ADBE Effect Parade": makeGroup({ Menu: makeGroup({ "ADBE Dropdown-0001": makeKeyedProp(1, 3) }) }) },
    { value: 2, position: [-150, 0] }
) === 2, "Pose exact math < 0.5 did not keep own");

// Stubbed property-tree matching (path, index fallback, separated Position, 3D->2D, Time Remap)
host.PropertyType = { PROPERTY: 1, INDEXED_GROUP: 2, NAMED_GROUP: 3 };
host.PropertyValueType = { OneD: 1, TwoD: 2, ThreeD: 3, TwoD_SPATIAL: 4, ThreeD_SPATIAL: 5, COLOR: 6, NO_VALUE: 7 };
host.KeyframeInterpolationType = { LINEAR: 1, BEZIER: 2, HOLD: 3 };
function stubLeaf(matchName, name, valueType, keys, extra) {
    var p = {
        propertyType: host.PropertyType.PROPERTY,
        matchName: matchName,
        name: name,
        propertyValueType: valueType,
        numKeys: keys || 0,
        canSetExpression: true,
        expression: "",
        keyInInterpolationType: function () { return host.KeyframeInterpolationType.LINEAR; },
        keyOutInterpolationType: function () { return host.KeyframeInterpolationType.LINEAR; }
    };
    for (var k in extra) p[k] = extra[k];
    return p;
}
function stubGroup(matchName, name, indexed, children) {
    var g = {
        propertyType: indexed ? host.PropertyType.INDEXED_GROUP : host.PropertyType.NAMED_GROUP,
        matchName: matchName,
        name: name,
        numProperties: children.length,
        property: function (key) {
            if (typeof key === "number") return children[key - 1] || null;
            for (var i = 0; i < children.length; i++) {
                if (children[i].matchName === key || children[i].name === key) return children[i];
            }
            return null;
        }
    };
    for (var i = 0; i < children.length; i++) children[i].propertyIndex = i + 1;
    return g;
}
function stubLayer(name, threeD, groups, extra) {
    var l = stubGroup("Layer", name, false, groups);
    l.threeDLayer = threeD;
    l.containingComp = fakeComp;
    for (var k in extra) l[k] = extra[k];
    return l;
}
var poseStub = stubLayer("Pose", true, [
    stubGroup("ADBE Transform Group", "Transform", false, [
        stubLeaf("ADBE Position", "Position", host.PropertyValueType.ThreeD_SPATIAL, 2, { dimensionsSeparated: true, isSeparationLeader: true }),
        stubLeaf("ADBE Position_0", "X Position", host.PropertyValueType.OneD, 2, { isSeparationFollower: true, separationLeader: { dimensionsSeparated: true } }),
        stubLeaf("ADBE Position_2", "Z Position", host.PropertyValueType.OneD, 2, { isSeparationFollower: true, separationLeader: { dimensionsSeparated: true } })
    ]),
    stubGroup("ADBE Effect Parade", "Effects", true, [
        stubGroup("ADBE Slider Control", "Renamed", false, [stubLeaf("ADBE Slider Control-0001", "Slider", host.PropertyValueType.OneD, 2)])
    ]),
    stubLeaf("ADBE Time Remapping", "Time Remap", host.PropertyValueType.OneD, 2),
    stubLeaf("ADBE Marker", "Marker", host.PropertyValueType.NO_VALUE, 2)
]);
var poseScanResult = api.scanPoseLayer(poseStub);
assert(poseScanResult.sources.length === 4, "scanPoseLayer wired wrong property count: " + poseScanResult.sources.length);
assert(poseScanResult.sources[3].matchName === "ADBE Time Remapping" && poseScanResult.sources[3].kind === 0,
    "Time Remap was not wired as additive");
var target2DStub = stubLayer("Target2D", false, [
    stubGroup("ADBE Transform Group", "Transform", false, [
        stubLeaf("ADBE Position", "Position", host.PropertyValueType.TwoD_SPATIAL, 0, { dimensionsSeparated: false })
    ]),
    stubGroup("ADBE Effect Parade", "Effects", true, [
        stubGroup("ADBE Slider Control", "OtherName", false, [stubLeaf("ADBE Slider Control-0001", "Slider", host.PropertyValueType.OneD, 0)])
    ]),
    stubLeaf("ADBE Time Remapping", "Time Remap", host.PropertyValueType.OneD, 0)
], { timeRemapEnabled: false });
var matched2D = api.matchFollower(target2DStub, poseScanResult.sources, "pr_1");
assert(matched2D.targets.length === 2, "matchFollower did not match separated X and ordinal-fallback Slider");
assert(matched2D.targets[0].parts[0].dst === 0, "Separated X did not map to dst 0 on combined 2D Position");
assert(matched2D.skipped.length === 1 && matched2D.skipped[0].indexOf("Time Remap") >= 0,
    "Disabled Time Remap on target was not skipped");

// Pose conflict refusals
assert(throwsRefusal(function () { api.validatePoseLayer(fakeComp, null, ["pose"]); }, "Missing pose layer") ===
    "Set a pose layer.", "wrong refusal without pose layer");
var emptyPose = stubLayer("EmptyPose", false, []);
assert(throwsRefusal(function () { api.validatePoseLayer(fakeComp, emptyPose, ["pose"]); }, "Empty pose layer") ===
    "The pose layer has no keyed properties.", "wrong refusal for empty pose layer");
var conflictPose = stubLayer("ConflictPose", false, [
    stubGroup("ADBE Transform Group", "Transform", false, [
        stubLeaf("ADBE Scale", "Scale", host.PropertyValueType.TwoD, 2)
    ])
]);
assert(throwsRefusal(function () { api.validatePoseLayer(fakeComp, conflictPose, ["scale", "pose"]); }, "Pose Scale conflict") ===
    "Pose and Scale both change Scale.", "wrong refusal for Pose+Scale conflict");
var conflictMovePose = stubLayer("ConflictMove", false, [
    stubGroup("ADBE Transform Group", "Transform", false, [
        stubLeaf("ADBE Position", "Position", host.PropertyValueType.TwoD_SPATIAL, 2)
    ])
]);
assert(throwsRefusal(function () { api.validatePoseLayer(fakeComp, conflictMovePose, ["position", "pose"]); }, "Pose Move conflict") ===
    "Pose and Move both change Move.", "wrong refusal for Pose+Move conflict");
var conflictRotPose = stubLayer("ConflictRot", false, [
    stubGroup("ADBE Transform Group", "Transform", false, [
        stubLeaf("ADBE Rotate Z", "Rotation", host.PropertyValueType.OneD, 2)
    ])
]);
assert(throwsRefusal(function () { api.validatePoseLayer(fakeComp, conflictRotPose, ["rotation", "pose"]); }, "Pose Rotate conflict") ===
    "Pose and Rotate both change Rotate.", "wrong refusal for Pose+Rotate conflict");
var conflictOpacityPose = stubLayer("ConflictOpacity", false, [
    stubGroup("ADBE Transform Group", "Transform", false, [
        stubLeaf("ADBE Opacity", "Opacity", host.PropertyValueType.OneD, 2)
    ])
]);
assert(throwsRefusal(function () { api.validatePoseLayer(fakeComp, conflictOpacityPose, ["opacity", "pose"]); }, "Pose Opacity conflict") ===
    "Pose and Opacity both change Opacity.", "wrong refusal for Pose+Opacity conflict");

// Pose layer cannot be a target
var targetPoseLayer = fakeLayer(fakeComp, 8, {
    locked: false,
    threeDLayer: false,
    property: function () { return { canAddProperty: function () { return true; } }; }
});
assert(throwsRefusal(function () {
    api.validateTarget(targetPoseLayer, [fakeLayer(fakeComp, 7, {})], ["pose"], "pr_1", 0, targetPoseLayer);
}, "Pose layer as target") === "The pose layer can't be a target.", "wrong refusal when pose layer is target");

// Pose on combined & separated Position uses base, never thisLayer.transform.position.value
var posePosExpr = buildPoseExprForTest(
    [{ accessor: '("ADBE Transform Group")("ADBE Position")', kind: 0, src: -1, dst: -1 }],
    { isPosition: true }
);
assert(posePosExpr.indexOf("thisLayer.transform.position.value") === -1,
    "Pose on combined Position must not read thisLayer.transform.position.value");
close(evaluatePose(
    [{ accessor: '("ADBE Transform Group")("ADBE Position")', kind: 0, src: -1, dst: -1 }],
    { "ADBE Transform Group": makeGroup({ "ADBE Position": makeKeyedProp([0, 0], [40, 20]) }) },
    { value: [0, 0], position: [0, 0], isPosition: true }
), [30, 15], 0.001, "Pose on combined Position math is wrong");

var poseSepPosExpr = buildPoseExprForTest(
    [{ accessor: '("ADBE Transform Group")("ADBE Position_0")', kind: 0, src: -1, dst: -1 }],
    { separatedAxis: 0 }
);
assert(poseSepPosExpr.indexOf("thisLayer.transform.position.value") === -1,
    "Pose on separated Position must not read thisLayer.transform.position.value");
close(evaluatePose(
    [{ accessor: '("ADBE Transform Group")("ADBE Position_0")', kind: 0, src: -1, dst: -1 }],
    { "ADBE Transform Group": makeGroup({ "ADBE Position_0": makeKeyedProp(0, 40) }) },
    { value: 0, position: [0, 0], separatedAxis: 0 }
), 30, 0.001, "Pose on separated Position math is wrong");

// Pose with Delay, Variation, and Combine
var delayedPoseDriver = makeDriver(function (t) { return [t < 0 ? 100 : 300, 0, 0]; });
close(evaluatePose(
    [{ accessor: '("ADBE Time Remapping")', kind: 0, src: -1, dst: -1 }],
    { "ADBE Time Remapping": makeKeyedProp(0, 4) },
    { value: 1, drivers: [delayedPoseDriver], lag: 200, controls: { Range: 200, Delay: 1 }, time: 0 }
), 4, 0.001, "Pose Delay math is wrong");
close(evaluatePose(
    [{ accessor: '("ADBE Time Remapping")', kind: 0, src: -1, dst: -1 }],
    { "ADBE Time Remapping": makeKeyedProp(0, 4) },
    { value: 1, seed: 0.5, controls: { Variation: 50 } }
), 1 + 0.75 * 1.25 * 4, 0.001, "Pose Variation math is wrong");
var driverB = makeDriver([-100, 0, 0]);
close(evaluatePose(
    [{ accessor: '("ADBE Time Remapping")', kind: 0, src: -1, dst: -1 }],
    { "ADBE Time Remapping": makeKeyedProp(0, 4) },
    { value: 1, drivers: [driverA, driverB], controls: { Combine: 1 } }
), 5, 0.001, "Pose Combine math is wrong");

// Pose stacked after AutoCarousel block + Remove of only Pose block clears expression
var stackedPoseExpr = buildPoseExprForTest(
    [{ accessor: '("ADBE Transform Group")("ADBE Scale")', kind: 1, src: -1, dst: -1 }],
    { existingExpression: api.rigStackWith("", acBlock) }
);
var parsedPoseStack = api.rigStackParse(stackedPoseExpr);
assert(parsedPoseStack && parsedPoseStack.blocks.length === 2, "Pose did not stack with AutoCarousel");
assert(parsedPoseStack.blocks[0].owner === "AutoCarousel" && parsedPoseStack.blocks[1].owner === "ProxRig",
    "Stacked Pose order is wrong");
assert(api.rigStackWithout(posePosExpr, "ProxRig") === "", "Removing the only Pose block did not clear the expression");

// 3D pose to 2D target matching & evaluation
var pose3DStub = stubLayer("Pose3D", true, [
    stubGroup("ADBE Transform Group", "Transform", false, [
        stubLeaf("ADBE Scale", "Scale", host.PropertyValueType.ThreeD, 2)
    ])
]);
var pose3DScan = api.scanPoseLayer(pose3DStub);
var target2DScaleStub = stubLayer("Target2DScale", false, [
    stubGroup("ADBE Transform Group", "Transform", false, [
        stubLeaf("ADBE Scale", "Scale", host.PropertyValueType.TwoD, 0)
    ])
]);
var matched3Dto2D = api.matchFollower(target2DScaleStub, pose3DScan.sources, "pr_1");
assert(matched3Dto2D.targets.length === 1 && matched3Dto2D.targets[0].parts.length === 1 &&
    matched3Dto2D.targets[0].parts[0].src === -1 && matched3Dto2D.targets[0].parts[0].dst === -1,
    "3D pose Scale to 2D target did not match");
close(evaluatePose(
    [{ accessor: '("ADBE Transform Group")("ADBE Scale")', kind: 1, src: -1, dst: -1 }],
    { "ADBE Transform Group": makeGroup({ "ADBE Scale": makeKeyedProp([100, 100, 100], [200, 150, 300]) }) },
    { value: [50, 80] }
), [87.5, 110], 0.001, "3D pose to 2D target Scale evaluation is wrong");

// layerHasConflictingOwnedExpression allows pose:0 on Scale for same instanceId
var poseOnScaleExpr = buildPoseExprForTest(
    [{ accessor: '("ADBE Transform Group")("ADBE Scale")', kind: 1, src: -1, dst: -1 }],
    {}
);
var poseScaleTarget = {
    numProperties: 1,
    property: function (key) {
        if (key === 1 || key === "ADBE Transform Group") {
            return stubGroup("ADBE Transform Group", "Transform", false, [
                stubLeaf("ADBE Scale", "Scale", host.PropertyValueType.TwoD, 0, { expression: poseOnScaleExpr })
            ]);
        }
        return null;
    }
};
assert(!api.layerHasConflictingOwnedExpression(poseScaleTarget, "pr_pose"),
    "Pose expression on Scale was wrongly flagged as conflicting for same instance");

// v9 selection context is refused as old; Bake refuses when AutoCarousel block is present
var v9Layer = fakeLayer(fakeComp, 4, {
    comment: "ProxRig:v9;id=pr_old;role=target;",
    numProperties: 0,
    property: function () { return null; }
});
assert(api.selectionContext(fakeComp, [v9Layer]).mode === "old", "v9 layer was not classified as old");

// A caller may supply its own rig id reader (the panel passes a cached one);
// without it selectionContext still walks the layer's properties.
var walkLayer = fakeLayer(fakeComp, 6, {
    id: 601,
    numProperties: 1,
    property: function (i) {
        if (i === 1) return {
            propertyType: host.PropertyType.PROPERTY,
            expression: wrapPrBlock("pr_walk", "scale", "return value;")
        };
        return null;
    }
});
assert(api.selectionContext(fakeComp, [walkLayer]).id === "pr_walk",
    "layerRigId did not fall back to the owned expressions");
var lookupCalls = 0;
var cachedContext = api.selectionContext(fakeComp, [walkLayer], function () { lookupCalls++; return "pr_cached"; });
assert(cachedContext.id === "pr_cached" && lookupCalls === 1,
    "selectionContext ignored the caller's rig id lookup");
assert(api.selectionContext(fakeComp, [walkLayer], function () { return ""; }).mode === "new",
    "selectionContext fell back to the property walk despite the lookup");
var stackedMember = fakeLayer(fakeComp, 5, {
    comment: "ProxRig:v10;id=pr_ac;role=target;props=scale;",
    numProperties: 1,
    property: function (i) {
        if (i === 1) return {
            propertyType: host.PropertyType.PROPERTY,
            expression: api.rigStackWith(
                api.rigStackWith("", "// AutoCarousel:v11:id=ac_1 begin\nrigStackValue = (function (value) { return value; })(rigStackValue);\n// AutoCarousel:v11 end"),
                "// ProxRig:v10:pr_ac:scale begin\nrigStackValue = (function (value) { return value; })(rigStackValue);\n// ProxRig:v10 end"
            )
        };
        return null;
    }
});
var acComp = { id: 9, numLayers: 1, layer: function () { return stackedMember; } };
assert(throwsRefusal(function () { api.bakePlansForRig(acComp, "pr_ac", [0, 1]); }, "Bake with AutoCarousel block") ===
    "Bake the carousel first.", "wrong refusal when AutoCarousel block is present");

// ---------- Library mode (PROXRIG_LIBRARY) and createRigCore ----------

var libUndo = { begin: 0, end: 0 };
var libUiCalls = 0;
var libHost = {
    $: { global: {} },
    app: {
        beginUndoGroup: function () { libUndo.begin++; },
        endUndoGroup: function () { libUndo.end++; }
    },
    Window: function () { libUiCalls++; throw new Error("Window should not be constructed in library mode"); },
    alert: function () { libUiCalls++; throw new Error("alert should not be called in library mode"); },
    confirm: function () { libUiCalls++; throw new Error("confirm should not be called in library mode"); }
};
var wrappedLibrarySource = "(function () {\nvar PROXRIG_LIBRARY = {};\n" + source + "\nreturn PROXRIG_LIBRARY;\n})();";
var lib = vm.runInNewContext(wrappedLibrarySource, libHost, { filename: "ProxRig-Library.jsx" });
assert(libUiCalls === 0, "library mode touched UI functions");
assert(!libHost.$.global.__PROXRIG_TEST_API__, "library mode should not populate __PROXRIG_TEST_API__");
assert(lib && lib.version === 10, "library mode did not export major version 10");
assert(typeof lib.createRigCore === "function", "library mode did not export createRigCore");
assert(typeof lib.findController === "function" && typeof lib.findControllers === "function" &&
    typeof lib.findRigMembers === "function" && typeof lib.rigStructureIsComplete === "function" &&
    typeof lib.selectionContext === "function" && typeof lib.layerRigId === "function" &&
    typeof lib.parseRigLine === "function" && typeof lib.controllerDrivers === "function" &&
    typeof lib.controllerPoseLayer === "function" && typeof lib.targetProperty === "function" &&
    typeof lib.findEffect === "function" && typeof lib.expressionOwnedBy === "function" &&
    typeof lib.expressionIsOurs === "function" && typeof lib.setFault === "function",
    "library mode is missing read-only helpers");

function makeStubEffectParade(layer) {
    var items = [];
    var parade = {
        canAddProperty: function () { return true; },
        addProperty: function (matchName) {
            var val = 0;
            var prop = {
                value: 0,
                expression: "",
                expressionEnabled: false,
                expressionError: "",
                numKeys: 0,
                setValue: function (v) { val = v; prop.value = v; },
                valueAtTime: function () { return val; }
            };
            var eff = {
                name: "",
                matchName: matchName,
                property: function (idx) { return idx === 1 ? prop : null; },
                moveTo: function (newPos) {
                    var idx = items.indexOf(eff);
                    if (idx >= 0) {
                        items.splice(idx, 1);
                        items.splice(newPos - 1, 0, eff);
                    }
                },
                remove: function () {
                    var idx = items.indexOf(eff);
                    if (idx >= 0) items.splice(idx, 1);
                }
            };
            Object.defineProperty(prop, "value", {
                get: function () { return val; },
                set: function (v) { val = v; }
            });
            items.push(eff);
            return eff;
        },
        property: function (idx) { return items[idx - 1] || null; }
    };
    Object.defineProperty(parade, "numProperties", { get: function () { return items.length; } });
    return parade;
}

function makeFullStubLayer(comp, index, name) {
    var parade = makeStubEffectParade(null);
    var scaleProp = {
        matchName: "ADBE Scale",
        canSetExpression: true,
        expression: "",
        expressionEnabled: false,
        expressionError: "",
        numKeys: 0,
        value: [100, 100],
        valueAtTime: function () { return [100, 100]; }
    };
    var posProp = {
        matchName: "ADBE Position",
        canSetExpression: true,
        dimensionsSeparated: false,
        expression: "",
        expressionEnabled: false,
        expressionError: "",
        numKeys: 0,
        value: [0, 0],
        valueAtTime: function () { return [0, 0]; }
    };
    var anchorProp = {
        matchName: "ADBE Anchor Point",
        value: [0, 0],
        valueAtTime: function () { return [0, 0]; }
    };
    var rotProp = {
        matchName: "ADBE Rotate Z",
        canSetExpression: true,
        expression: "",
        expressionEnabled: false,
        expressionError: "",
        numKeys: 0,
        value: 0,
        valueAtTime: function () { return 0; }
    };
    var transformGroup = {
        property: function (key) {
            if (key === "ADBE Scale") return scaleProp;
            if (key === "ADBE Position") return posProp;
            if (key === "ADBE Anchor Point") return anchorProp;
            if (key === "ADBE Rotate Z") return rotProp;
            return null;
        }
    };
    var layer = {
        index: index,
        name: name,
        comment: "",
        locked: false,
        selected: false,
        guideLayer: false,
        threeDLayer: false,
        containingComp: comp,
        sourceRectAtTime: function () { return { left: 0, top: 0, width: 100, height: 100 }; },
        property: function (key) {
            if (key === "ADBE Effect Parade") return parade;
            if (key === "ADBE Transform Group") return transformGroup;
            return null;
        },
        remove: function () {
            var idx = comp.layersList.indexOf(layer);
            if (idx >= 0) {
                comp.layersList.splice(idx, 1);
                for (var k = 0; k < comp.layersList.length; k++) comp.layersList[k].index = k + 1;
            }
        }
    };
    return layer;
}

function makeFullStubComp(id) {
    var comp = {
        id: id,
        time: 0,
        layersList: [],
        layer: function (i) { return comp.layersList[i - 1] || null; },
        layers: {
            addShape: function () {
                var shape = makeFullStubLayer(comp, comp.layersList.length + 1, "Shape Layer");
                // Simulate AE selecting the newly created layer.
                for (var i = 0; i < comp.layersList.length; i++) comp.layersList[i].selected = false;
                shape.selected = true;
                comp.layersList.push(shape);
                return shape;
            }
        }
    };
    Object.defineProperty(comp, "numLayers", { get: function () { return comp.layersList.length; } });
    Object.defineProperty(comp, "selectedLayers", {
        get: function () {
            var sel = [];
            for (var i = 0; i < comp.layersList.length; i++) {
                if (comp.layersList[i].selected) sel.push(comp.layersList[i]);
            }
            return sel;
        }
    });
    return comp;
}

var libComp = makeFullStubComp(42);
var libDriver = makeFullStubLayer(libComp, 1, "Driver");
var libTarget = makeFullStubLayer(libComp, 2, "Target");
libComp.layersList.push(libDriver, libTarget);
libTarget.selected = true; // Initial selection: [libTarget]

libUndo.begin = libUndo.end = 0;
var coreResult = lib.createRigCore(libComp, [libDriver], [libTarget], ["scale"]);
assert(libUndo.begin === 0 && libUndo.end === 0, "createRigCore opened an undo group");
assert(coreResult && coreResult.id && coreResult.controller && coreResult.count === 1,
    "createRigCore returned an incomplete result");
assert(coreResult.targets && coreResult.targets.length === 1 && coreResult.targets[0] === libTarget,
    "createRigCore did not return affected target layer objects");
assert(Array.isArray(coreResult.skipped) && coreResult.skipped.length === 0,
    "createRigCore skipped should be an empty array");
assert(!libDriver.selected && libTarget.selected && !coreResult.controller.selected,
    "createRigCore did not preserve the initial layer selection");
assert(lib.rigStructureIsComplete(libComp, coreResult.id), "createRigCore did not build a complete rig");
assert(lib.findController(libComp, coreResult.id) === coreResult.controller, "findController did not find core rig");
assert(lib.findRigMembers(libComp, coreResult.id).length === 1, "findRigMembers did not find core target");

// Forced-rollback hook works in createRigCore and leaves selection intact.
var faultTarget = makeFullStubLayer(libComp, libComp.layersList.length + 1, "FaultTarget");
libComp.layersList.push(faultTarget);
var layerCountBeforeFault = libComp.numLayers;
lib.setFault("create");
var faultThrew = false;
try {
    lib.createRigCore(libComp, [libDriver], [faultTarget], ["scale"]);
} catch (faultError) {
    faultThrew = true;
} finally {
    lib.setFault("");
}
assert(faultThrew, "setFault('create') did not throw in createRigCore");
assert(libComp.numLayers === layerCountBeforeFault, "createRigCore rollback did not remove controller");
assert(faultTarget.comment === "" && lib.targetProperty(faultTarget, "scale").expression === "",
    "createRigCore rollback did not restore target state");
assert(libTarget.selected && !faultTarget.selected, "createRigCore rollback did not preserve selection");
assert(libUndo.begin === 0 && libUndo.end === 0, "createRigCore rollback opened an undo group");

// Standalone createRig still opens one undo group and selects the controller.
var standaloneTarget = makeFullStubLayer(libComp, libComp.layersList.length + 1, "StandaloneTarget");
libComp.layersList.push(standaloneTarget);
undo.begin = undo.end = 0;
var standaloneResult = api.createRig(libComp, [libDriver], [standaloneTarget], ["scale"]);
assert(undo.begin === 1 && undo.end === 1, "createRig did not open exactly one undo group");
assert(standaloneResult.controller.selected && !libTarget.selected,
    "createRig did not select the created controller");

// RigStack drift guard: the marked section must stay byte-identical to
// AutoCarousel's copy. Skips (with a note) only when the sibling checkout is
// missing, as AutoCarousel's own smoke test does for ProxRig.
(function () {
    var startTag = "// ---- RigStack v1 (shared with AutoCarousel) ----";
    var endTag = "// ---- end of RigStack v1 ----";
    var acPath = path.join(root, "..", "autocarousel", "AutoCarousel-CEP", "jsx", "RigStack.jsx");
    if (!fs.existsSync(acPath)) {
        console.log("Note: " + acPath + " not found; skipped byte-identical RigStack check.");
        return;
    }
    var acSource = fs.readFileSync(acPath, "utf8");
    function block(text) {
        var start = text.indexOf(startTag);
        var end = text.indexOf(endTag);
        return start === -1 || end === -1 ? null : text.substring(start, end + endTag.length);
    }
    var mine = block(source);
    assert(mine !== null, "ProxRig.jsx lost its RigStack section markers");
    assert(mine === block(acSource),
        "ProxRig.jsx RigStack section is not byte-identical to AutoCarousel-CEP/jsx/RigStack.jsx");
})();

console.log("ProxRig smoke tests passed: " + passed);
