//@target aftereffects

/*
 * ProxRig in-app self-test.
 *
 * Unattended: node <skill>/scripts/run-ae-selftest.mjs [--shots <dir>] tests/ProxRig-SelfTest.jsx
 * Manual: File > Scripts > Run Script File, then read the summary alert.
 *
 * All fixtures live in one project folder that is removed afterwards. In a
 * manual run, failed fixtures are kept for inspection.
 */

(function proxRigSelfTest() {
    var TEST_NAME = "ProxRig Self-Test";
    var FIXTURE_PREFIX = "__ProxRig_SelfTest_";
    var EXPECTED_TESTS = 74;
    var selftest = $.global.AE_SELFTEST;
    var unattended = !!(selftest && selftest.unattended);
    var sessionId = "prst_" + new Date().getTime();
    var testFolder = null;
    var currentFixture = null;
    var currentFixtureName = "";
    var extraItems = [];
    var openWindows = [];
    var api = null;
    var passed = 0;
    var failed = 0;
    var skipped = 0;
    var testsRun = 0;
    var results = [];
    var failureLines = [];
    var failedFixtures = [];
    var originalActiveItem = app.project ? app.project.activeItem : null;
    var rootItemIds = {};
    for (var rootIndex = 1; rootIndex <= app.project.numItems; rootIndex++) {
        rootItemIds[app.project.item(rootIndex).id] = true;
    }

    // Panel host: records dialogs instead of showing them.
    var dialogs = { alerts: [], confirms: [], confirmAnswer: true };
    var panelHost = {
        alert: function (message) { dialogs.alerts.push(message); },
        confirm: function (message) {
            dialogs.confirms.push(message);
            return dialogs.confirmAnswer;
        }
    };

    function SkipTest(message) { this.message = message; }

    function errorText(error) {
        var text = error ? (error.description || error.message || error.toString()) : "Unknown error";
        if (error && error.line !== undefined) text += " (line " + error.line + ")";
        return text;
    }

    function twoDigits(value) {
        return value < 10 ? "0" + value : String(value);
    }

    function assertTrue(condition, message) {
        if (!condition) throw new Error(message || "Assertion failed.");
    }

    function assertEqual(actual, expected, message) {
        if (actual !== expected) throw new Error(message + " (expected \"" + expected + "\", got \"" + actual + "\")");
    }

    function assertNear(actual, expected, epsilon, message) {
        var tolerance = epsilon === undefined ? 0.05 : epsilon;
        var actualArray = actual !== null && actual !== undefined && typeof actual.length === "number";
        var expectedArray = expected !== null && expected !== undefined && typeof expected.length === "number";
        if (actualArray || expectedArray) {
            assertTrue(actualArray && expectedArray && actual.length >= expected.length, message + " (dimension mismatch)");
            for (var i = 0; i < expected.length; i++) {
                if (Math.abs(actual[i] - expected[i]) > tolerance) {
                    throw new Error(message + " (component " + i + ": expected " + expected[i] + ", got " + actual[i] + ")");
                }
            }
            return;
        }
        if (Math.abs(actual - expected) > tolerance) {
            throw new Error(message + " (expected " + expected + ", got " + actual + ")");
        }
    }

    function assertThrows(callback, message) {
        var threw = false;
        try { callback(); } catch (error) { threw = true; }
        assertTrue(threw, message);
    }

    function makeFixture(name, frameRate) {
        currentFixtureName = FIXTURE_PREFIX + sessionId + "_" + name;
        currentFixture = testFolder.items.addComp(currentFixtureName, 960, 540, 1, 8, frameRate || 25);
        currentFixture.workAreaStart = 0;
        currentFixture.workAreaDuration = 2;
        return currentFixture;
    }

    function closeWindows() {
        for (var i = 0; i < openWindows.length; i++) {
            try { openWindows[i].close(); } catch (closeError) {}
        }
        openWindows = [];
    }

    function removeExtraItems() {
        for (var i = extraItems.length - 1; i >= 0; i--) {
            try { extraItems[i].remove(); } catch (removeError) {}
        }
        extraItems = [];
    }

    function test(name, callback) {
        testsRun++;
        var id = "P" + twoDigits(testsRun);
        var selftest = $.global.AE_SELFTEST;
        if (selftest && selftest.wants && !selftest.wants(id, name)) return;
        currentFixture = null;
        currentFixtureName = "";
        dialogs.alerts = [];
        dialogs.confirms = [];
        dialogs.confirmAnswer = true;
        var keepFixture = false;
        try {
            callback();
            passed++;
            results.push("PASS " + id + " - " + name);
        } catch (error) {
            if (error instanceof SkipTest) {
                skipped++;
                results.push("SKIP " + id + " - " + name + ": " + error.message);
            } else {
                failed++;
                var line = "FAIL " + id + " - " + name + ": " + errorText(error);
                results.push(line);
                failureLines.push(line);
                keepFixture = !unattended && currentFixture !== null;
                if (keepFixture) failedFixtures.push(currentFixtureName);
            }
        }
        try { api.setFault(""); } catch (faultError) {}
        closeWindows();
        if (currentFixture && !keepFixture) {
            try { currentFixture.remove(); } catch (cleanupError) {}
        }
        removeExtraItems();
    }

    function transform(layer, matchName) {
        return layer.property("ADBE Transform Group").property(matchName);
    }

    function position(layer) { return transform(layer, "ADBE Position"); }
    function scale(layer) { return transform(layer, "ADBE Scale"); }
    function rotation(layer) { return transform(layer, "ADBE Rotate Z"); }
    function opacity(layer) { return transform(layer, "ADBE Opacity"); }

    function addLayer(comp, name, point, threeD) {
        var layer = comp.layers.addShape();
        layer.name = name;
        layer.threeDLayer = !!threeD;
        transform(layer, "ADBE Anchor Point").setValue(threeD ? [0, 0, 0] : [0, 0]);
        position(layer).setValue(point || (threeD ? [100, 100, 0] : [100, 100]));
        scale(layer).setValue(threeD ? [100, 100, 100] : [100, 100]);
        rotation(layer).setValue(0);
        opacity(layer).setValue(100);
        return layer;
    }

    function addBox(comp, name, point, size, rectanglePosition) {
        var layer = addLayer(comp, name, point, false);
        var group = layer.property("ADBE Root Vectors Group").addProperty("ADBE Vector Group");
        var contents = group.property("ADBE Vectors Group");
        var rectangle = contents.addProperty("ADBE Vector Shape - Rect");
        rectangle.property("ADBE Vector Rect Size").setValue(size || [100, 100]);
        rectangle.property("ADBE Vector Rect Position").setValue(rectanglePosition || [0, 0]);
        contents.addProperty("ADBE Vector Graphic - Fill");
        return layer;
    }

    function effect(layer, name) {
        return api.findEffect(layer, name, null);
    }

    function effectCount(layer) {
        var effects = layer.property("ADBE Effect Parade");
        return effects ? effects.numProperties : 0;
    }

    function evaluated(property, time) {
        return property.valueAtTime(time, false);
    }

    function keyTimeExists(property, time) {
        for (var i = 1; i <= property.numKeys; i++) {
            if (Math.abs(property.keyTime(i) - time) < 0.0001) return true;
        }
        return false;
    }

    function bake(comp, id) {
        var times = api.workAreaTimes(comp);
        var plans = api.bakePlansForRig(comp, id, times);
        var result = api.bakeRig(comp, id, plans);
        return { keys: result.keys, samples: times.length, plans: plans };
    }

    function guideCount(comp) {
        var count = 0;
        for (var i = 1; i <= comp.numLayers; i++) {
            var data = api.parseRigLine(comp.layer(i).comment);
            if (data && data.role === "controller") count++;
        }
        return count;
    }

    // ---------- Panel driving ----------

    function activate(comp) {
        comp.openInViewer();
        var active = app.project.activeItem;
        assertTrue(active && active.id === comp.id, "The fixture comp did not become the active item.");
    }

    function select(comp, layers) {
        for (var i = 1; i <= comp.numLayers; i++) comp.layer(i).selected = false;
        for (i = 0; i < layers.length; i++) layers[i].selected = true;
    }

    function newPanel() {
        var win = new Window("palette", "ProxRig", undefined, { resizeable: true });
        var ui = api.buildPanel(win, panelHost);
        openWindows.push(win);
        return ui;
    }

    // Mimics a click: AE's mousedown refresh does not fire on notify, so run
    // the same non-forced refresh first.
    function click(ui, control) {
        ui.refresh(false);
        control.notify("onClick");
    }

    function reselect(ui, comp, layers) {
        select(comp, layers);
        ui.refresh(false);
    }

    function setChecks(ui, ids) {
        var all = ["position", "scale", "rotation", "opacity"];
        for (var i = 0; i < all.length; i++) {
            var wanted = false;
            for (var j = 0; j < ids.length; j++) if (ids[j] === all[i]) wanted = true;
            ui.propertyChecks[i].value = wanted;
        }
    }

    function checkedIds(ui) {
        var all = ["position", "scale", "rotation", "opacity"];
        var ids = [];
        for (var i = 0; i < all.length; i++) if (ui.propertyChecks[i].value) ids.push(all[i]);
        return ids.join(",");
    }

    function assertStatus(ui, expected, message) {
        assertEqual(ui.status.text, expected, message || "Status is wrong");
    }

    function assertNoAlerts() {
        assertTrue(dialogs.alerts.length === 0, "Unexpected alert: " + dialogs.alerts.join(" | "));
    }

    function guideOf(comp, layer) {
        return api.findController(comp, api.layerRigId(layer));
    }

    app.beginUndoGroup(TEST_NAME);
    try {
        var scriptFile = new File(new File($.fileName).parent.parent.fullName + "/ProxRig.jsx");
        assertTrue(scriptFile.exists, "ProxRig.jsx was not found beside tests.");
        $.global.__PROXRIG_TEST_MODE__ = true;
        $.evalFile(scriptFile);
        api = $.global.__PROXRIG_TEST_API__;
        delete $.global.__PROXRIG_TEST_MODE__;
        assertTrue(api, "ProxRig test API did not load.");
        testFolder = app.project.items.addFolder(FIXTURE_PREFIX + sessionId);

        // ========== Core: Create ==========

        test("Create makes one empty source-free guide named ProxRig", function () {
            var comp = makeFixture("Guide");
            var projectItems = app.project.numItems;
            var rig = api.createRig(comp,
                [addLayer(comp, "Driver", [300, 200], false)],
                [addLayer(comp, "Target", [100, 200], false)], ["scale"]);
            assertTrue(rig.controller instanceof ShapeLayer, "Guide is not a Shape layer.");
            assertEqual(rig.controller.name, "ProxRig", "Guide name is wrong");
            assertTrue(rig.controller.guideLayer, "Guide Layer is disabled.");
            assertTrue(rig.controller.property("ADBE Root Vectors Group").numProperties === 0, "Guide contains shapes.");
            assertTrue(app.project.numItems === projectItems, "Create added a Project panel item.");
            assertTrue(rig.controller.selected, "Create did not select the guide.");
        });

        test("Driver layers remain untouched", function () {
            var comp = makeFixture("Driver_Untouched");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            driver.comment = "User driver note";
            var beforeEffects = effectCount(driver);
            var rig = api.createRig(comp, [driver], [addLayer(comp, "Target", [100, 200], false)], ["scale"]);
            assertTrue(driver.comment === "User driver note", "Create changed the driver comment.");
            assertTrue(effectCount(driver) === beforeEffects, "Create added a driver effect.");
            api.updateRig(comp, rig.id, [driver], ["scale", "opacity"]);
            api.removeRig(comp, rig.id);
            assertTrue(driver.comment === "User driver note", "Update or Remove changed the driver comment.");
            assertTrue(effectCount(driver) === beforeEffects, "Update or Remove changed driver effects.");
        });

        test("Create writes exact v10 ownership", function () {
            var comp = makeFixture("Ownership");
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = api.createRig(comp, [addLayer(comp, "Driver", [300, 200], false)], [target], ["scale"]);
            assertTrue(api.layerRigId(rig.controller) === rig.id, "Guide id is missing.");
            assertTrue(api.layerRigId(target) === rig.id, "Target id is missing.");
            assertTrue(scale(target).expression.indexOf("// RigStack:v1\nvar rigStackValue = value;\n// ProxRig:v10:" + rig.id + ":scale begin\n") === 0,
                "Expression ownership header is not exact.");
            assertTrue(api.expressionIsOurs(scale(target)), "Current expression was not recognized.");
        });

        test("Create preserves user comments", function () {
            var comp = makeFixture("Comments");
            var target = addLayer(comp, "Target", [100, 200], false);
            target.comment = "Important user note";
            var rig = api.createRig(comp, [addLayer(comp, "Driver", [300, 200], false)], [target], ["scale"]);
            assertTrue(target.comment.indexOf("Important user note") === 0, "Create changed the user comment.");
            api.removeRig(comp, rig.id);
            assertTrue(target.comment === "Important user note", "Remove did not restore the user comment.");
        });

        test("Target receives one collision-safe ProxRig link", function () {
            var comp = makeFixture("Target_Link");
            var target = addLayer(comp, "Target", [100, 200], false);
            var userEffect = target.property("ADBE Effect Parade").addProperty("ADBE Slider Control");
            userEffect.name = "ProxRig";
            userEffect.property(1).setValue(37);
            var rig = api.createRig(comp, [addLayer(comp, "Driver", [300, 200], false)], [target], ["scale"]);
            assertEqual(api.parseRigLine(target.comment).link, "ProxRig 2", "Owned link did not avoid the user effect");
            assertTrue(api.findEffect(target, "ProxRig 2", "ADBE Layer Control") !== null, "Owned link is missing.");
            assertNear(api.findEffect(target, "ProxRig", "ADBE Slider Control").property(1).value, 37, 0.001,
                "User effect changed.");
            assertTrue(api.rigStructureIsComplete(comp, rig.id), "New reaction is not complete.");
        });

        test("Guide controls are exact and ordered", function () {
            var comp = makeFixture("Controls");
            var rig = api.createRig(comp,
                [addLayer(comp, "Driver A", [300, 200], false), addLayer(comp, "Driver B", [500, 200], false)],
                [addLayer(comp, "Target", [100, 200], false)],
                ["position", "scale", "rotation", "opacity"]);
            var effects = rig.controller.property("ADBE Effect Parade");
            var expected = ["Range", "Inner Range", "Delay", "Variation", "Combine",
                "Move", "Scale", "Rotate", "Opacity", "Driver 1", "Driver 2"];
            assertTrue(effects.numProperties === expected.length, "Guide has extra or missing controls.");
            for (var i = 0; i < expected.length; i++) {
                assertEqual(effects.property(i + 1).name, expected[i], "Guide control order is wrong at " + (i + 1));
            }
            assertNear(effects.property(1).property(1).value, 500, 0.001, "Range default is wrong.");
        });

        test("Two rapid creates receive distinct ids and names", function () {
            var comp = makeFixture("Unique_Ids");
            var first = api.createRig(comp,
                [addLayer(comp, "Driver A", [200, 200], false)],
                [addLayer(comp, "Target A", [100, 200], false)], ["scale"]);
            var second = api.createRig(comp,
                [addLayer(comp, "Driver B", [400, 200], false)],
                [addLayer(comp, "Target B", [500, 200], false)], ["scale"]);
            assertTrue(first.id !== second.id, "Two instances received the same id.");
            assertEqual(second.controller.name, "ProxRig 2", "Second guide name is wrong");
        });

        // ========== Core: reaction behavior ==========

        test("All four reactions evaluate safely", function () {
            var comp = makeFixture("All_Reactions");
            var target = addLayer(comp, "Target", [100, 200], false);
            rotation(target).setValue(20);
            api.createRig(comp, [addLayer(comp, "Driver", [100, 200], false)], [target],
                ["position", "scale", "rotation", "opacity"]);
            assertTrue(position(target).expressionError === "" && scale(target).expressionError === "" &&
                rotation(target).expressionError === "" && opacity(target).expressionError === "",
                "A reaction expression has an error.");
            assertNear(evaluated(scale(target), 0), [130, 130], 0.05, "Scale did not react at full strength.");
            assertNear(evaluated(rotation(target), 0), 35, 0.05, "Rotate did not add to the base value.");
            assertNear(evaluated(opacity(target), 0), 50, 0.05, "Opacity did not react.");
        });

        test("Move does not change other reaction strengths", function () {
            var comp = makeFixture("Independent_Reactions");
            var parent = addLayer(comp, "Parent", [400, 250], false);
            rotation(parent).setValue(30);
            scale(parent).setValue([150, 70]);
            var target = addLayer(comp, "Target", [0, 0], false);
            target.parent = parent;
            position(target).setValue([0, 0]);
            var rig = api.createRig(comp, [addLayer(comp, "Driver", [550, 250], false)], [target],
                ["position", "scale", "rotation", "opacity"]);
            var withMoveScale = evaluated(scale(target), 0);
            var withMoveRotation = evaluated(rotation(target), 0);
            var withMoveOpacity = evaluated(opacity(target), 0);
            effect(rig.controller, "Move").property(1).setValue(0);
            assertNear(evaluated(scale(target), 0), withMoveScale, 0.05, "Move changed Scale strength.");
            assertNear(evaluated(rotation(target), 0), withMoveRotation, 0.05, "Move changed Rotate strength.");
            assertNear(evaluated(opacity(target), 0), withMoveOpacity, 0.05, "Move changed Opacity strength.");
        });

        test("Nearest driver wins with fixed ease-out falloff", function () {
            var comp = makeFixture("Nearest");
            var target = addLayer(comp, "Target", [400, 200], false);
            var rig = api.createRig(comp,
                [addLayer(comp, "Far", [0, 200], false), addLayer(comp, "Near", [500, 200], false)],
                [target], ["position"]);
            effect(rig.controller, "Range").property(1).setValue(200);
            assertNear(evaluated(position(target), 0), [437.5, 200], 0.2, "Nearest direction or midpoint falloff is wrong.");
        });

        test("Range and amount inputs: zero, negative, fractional, huge", function () {
            var comp = makeFixture("Inputs");
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = api.createRig(comp, [addLayer(comp, "Driver", [200, 200], false)], [target],
                ["position", "scale", "opacity"]);
            var range = effect(rig.controller, "Range").property(1);
            range.setValue(0);
            assertNear(evaluated(scale(target), 0), [100, 100], 0.01, "Range 0 reacted at a distance.");
            range.setValue(-100);
            assertNear(evaluated(scale(target), 0), [100, 100], 0.01, "Negative Range reacted.");
            range.setValue(1000000);
            assertNear(evaluated(scale(target), 0), [130, 130], 0.01, "Huge Range was not full strength.");
            effect(rig.controller, "Scale").property(1).setValue(12.5);
            assertNear(evaluated(scale(target), 0), [112.5, 112.5], 0.01, "Fractional amount is wrong.");
            effect(rig.controller, "Opacity").property(1).setValue(-500);
            assertNear(evaluated(opacity(target), 0), 0, 0.01, "Opacity was not clamped at 0.");
            effect(rig.controller, "Move").property(1).setValue(-50);
            assertTrue(evaluated(position(target), 0)[0] < 100, "Negative Move did not push away.");
        });

        test("2D drivers and targets use visible bounds centers", function () {
            var comp = makeFixture("Bounds_2D");
            var driver = addBox(comp, "Driver", [200, 200], [100, 100], [0, 100]);
            var target = addBox(comp, "Target", [100, 200], [100, 100], [80, 0]);
            api.createRig(comp, [driver], [target], ["position", "scale"]);
            assertTrue(api.parseRigLine(target.comment).offset.indexOf("80") >= 0, "Visible-center offset was not stored.");
            assertTrue(evaluated(position(target), 0)[1] > 200, "2D driver visible center was ignored.");
        });

        test("3D drivers and targets use anchor-based distance", function () {
            var comp = makeFixture("Anchor_3D");
            var target = addLayer(comp, "Target", [100, 200, 50], true);
            api.createRig(comp, [addLayer(comp, "Driver", [200, 200, 100], true)], [target], ["position", "scale"]);
            assertEqual(api.parseRigLine(target.comment).offset, "0,0,0", "3D target stored a bounds offset");
            assertTrue(evaluated(position(target), 0).length === 3, "3D Move lost its Z component.");
            assertTrue(evaluated(scale(target), 0).length === 3, "3D Scale lost its Z component.");
        });

        test("Parented 2D and 3D targets stay finite", function () {
            var comp = makeFixture("Parenting");
            var parent2D = addLayer(comp, "Parent 2D", [400, 250], false);
            rotation(parent2D).setValue(35);
            scale(parent2D).setValue([160, 65]);
            var target2D = addLayer(comp, "Target 2D", [0, 0], false);
            target2D.parent = parent2D;
            position(target2D).setValue([0, 0]);
            var parent3D = addLayer(comp, "Parent 3D", [400, 250, 20], true);
            transform(parent3D, "ADBE Orientation").setValue([15, 25, 5]);
            scale(parent3D).setValue([140, 70, 120]);
            var target3D = addLayer(comp, "Target 3D", [0, 0, 0], true);
            target3D.parent = parent3D;
            position(target3D).setValue([0, 0, 0]);
            api.createRig(comp, [addLayer(comp, "Driver", [600, 250, 100], true)], [target2D, target3D], ["position"]);
            var a = evaluated(position(target2D), 0);
            var b = evaluated(position(target3D), 0);
            assertTrue(isFinite(a[0]) && isFinite(a[1]), "Parented 2D Move is not finite.");
            assertTrue(b.length === 3 && isFinite(b[0]) && isFinite(b[1]) && isFinite(b[2]), "Parented 3D Move is not finite.");
        });

        test("Layer kinds: solid, text, null, precomp, adjustment, shy, hidden, trimmed, stretched", function () {
            var comp = makeFixture("Layer_Kinds");
            var precompItem = testFolder.items.addComp(FIXTURE_PREFIX + sessionId + "_Precomp", 200, 200, 1, 8, 25);
            extraItems.push(precompItem);
            var driver = comp.layers.addNull();
            driver.name = "Null driver";
            extraItems.push(driver.source);
            position(driver).setValue([480, 270]);
            var solid = comp.layers.addSolid([1, 0, 0], "Solid", 100, 100, 1);
            extraItems.push(solid.source);
            var text = comp.layers.addText("ProxRig");
            var precomp = comp.layers.add(precompItem);
            var adjustment = addLayer(comp, "Adjustment", [400, 270], false);
            adjustment.adjustmentLayer = true;
            var shy = addLayer(comp, "Shy", [420, 270], false);
            shy.shy = true;
            var hidden = addLayer(comp, "Hidden", [440, 270], false);
            hidden.enabled = false;
            var trimmed = addLayer(comp, "Trimmed", [460, 270], false);
            trimmed.inPoint = 1;
            var stretched = addLayer(comp, "Stretched", [500, 270], false);
            stretched.stretch = 200;
            var threeD = addLayer(comp, "3D", [520, 270, 0], true);
            var targets = [solid, text, precomp, adjustment, shy, hidden, trimmed, stretched, threeD];
            var rig = api.createRig(comp, [driver], targets, ["scale", "opacity"]);
            assertTrue(api.rigStructureIsComplete(comp, rig.id), "Mixed layer kinds did not make a complete reaction.");
            for (var i = 0; i < targets.length; i++) {
                assertEqual(scale(targets[i]).expressionError, "", targets[i].name + " Scale expression error");
                assertEqual(opacity(targets[i]).expressionError, "", targets[i].name + " Opacity expression error");
            }
            assertTrue(evaluated(scale(adjustment), 0)[0] > 100, "Null driver did not drive a nearby target.");
            var result = api.removeRig(comp, rig.id);
            assertTrue(result.layers === targets.length && result.expressions === targets.length * 2,
                "Remove did not clear every layer kind.");
        });

        test("Missing guide and driver fall back to underlying values", function () {
            var comp = makeFixture("Missing_Resources");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = api.createRig(comp, [driver], [target], ["scale"]);
            effect(rig.controller, "Driver 1").property(1).setValue(0);
            assertNear(evaluated(scale(target), 0), [100, 100], 0.01, "Missing driver fallback changed Scale.");
            effect(rig.controller, "Driver 1").property(1).setValue(driver.index);
            rig.controller.remove();
            assertNear(evaluated(scale(target), 0), [100, 100], 0.01, "Missing guide fallback changed Scale.");
        });

        test("Deleted Range or amount control switches the reaction off", function () {
            var comp = makeFixture("Missing_Controls");
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = api.createRig(comp, [addLayer(comp, "Driver", [100, 200], false)], [target], ["scale", "opacity"]);
            effect(rig.controller, "Scale").remove();
            assertNear(evaluated(scale(target), 0), [100, 100], 0.01, "Deleted Scale control still reacted.");
            assertTrue(evaluated(opacity(target), 0) < 100, "Opacity stopped reacting.");
            effect(rig.controller, "Range").remove();
            assertNear(evaluated(opacity(target), 0), 100, 0.01, "Deleted Range still reacted.");
            assertTrue(!api.rigStructureIsComplete(comp, rig.id), "A rig without Range was treated as complete.");
        });

        test("Direct Driver control replacement works", function () {
            var comp = makeFixture("Direct_Driver");
            var left = addLayer(comp, "Left", [0, 200], false);
            var right = addLayer(comp, "Right", [500, 200], false);
            var target = addLayer(comp, "Target", [300, 200], false);
            var rig = api.createRig(comp, [left], [target], ["position"]);
            var before = evaluated(position(target), 0)[0];
            effect(rig.controller, "Driver 1").property(1).setValue(right.index);
            var after = evaluated(position(target), 0)[0];
            assertTrue(before < 300 && after > 300, "Direct replacement did not change the live driver.");
            assertTrue(api.controllerDrivers(rig.controller, comp)[0].index === right.index,
                "Direct replacement was not recognized.");
        });

        // ========== Core: refusals ==========

        test("Camera and light drivers are refused atomically", function () {
            var comp = makeFixture("Invalid_Drivers");
            var target = addLayer(comp, "Target", [100, 200], false);
            var camera = comp.layers.addCamera("Camera", [480, 270]);
            var light = comp.layers.addLight("Light", [480, 270]);
            var before = comp.numLayers;
            assertThrows(function () { api.createRig(comp, [camera], [target], ["scale"]); }, "Camera driver was accepted.");
            assertThrows(function () { api.createRig(comp, [light], [target], ["scale"]); }, "Light driver was accepted.");
            assertTrue(scale(target).expression === "" && comp.numLayers === before, "Refusal changed the comp.");
        });

        test("Camera, light, and locked targets are refused atomically", function () {
            var comp = makeFixture("Invalid_Targets");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var camera = comp.layers.addCamera("Camera", [480, 270]);
            var light = comp.layers.addLight("Light", [480, 270]);
            var free = addLayer(comp, "Free", [100, 200], false);
            var locked = addLayer(comp, "Locked", [100, 200], false);
            locked.locked = true;
            var before = comp.numLayers;
            assertThrows(function () { api.createRig(comp, [driver], [camera], ["scale"]); }, "Camera target was accepted.");
            assertThrows(function () { api.createRig(comp, [driver], [light], ["scale"]); }, "Light target was accepted.");
            assertThrows(function () { api.createRig(comp, [driver], [free, locked], ["scale"]); }, "Locked target was accepted.");
            assertTrue(comp.numLayers === before && scale(free).expression === "", "A refusal changed the comp.");
            locked.locked = false;
        });

        test("Separated Move and zero-scale parents are refused", function () {
            var comp = makeFixture("Move_Guards");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var separated = addLayer(comp, "Separated", [100, 200], false);
            position(separated).dimensionsSeparated = true;
            assertThrows(function () { api.createRig(comp, [driver], [separated], ["position"]); }, "Separated Move was accepted.");
            var parent = addLayer(comp, "Zero Parent", [0, 0], false);
            scale(parent).setValue([0, 100]);
            var child = addLayer(comp, "Child", [0, 0], false);
            child.parent = parent;
            assertThrows(function () { api.createRig(comp, [driver], [child], ["position"]); }, "Zero-scale parent was accepted.");
            api.createRig(comp, [driver], [child], ["scale"]);
            assertTrue(scale(child).expression !== "", "A zero-scale parent blocked a Scale reaction.");
        });

        test("Foreign expressions make Create atomic", function () {
            var comp = makeFixture("Foreign_Expression");
            var first = addLayer(comp, "First", [100, 200], false);
            var second = addLayer(comp, "Second", [200, 200], false);
            scale(second).expression = "value * 2;";
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var before = comp.numLayers;
            assertThrows(function () { api.createRig(comp, [driver], [first, second], ["scale"]); },
                "Foreign expression was overwritten.");
            assertTrue(scale(first).expression === "" && scale(second).expression === "value * 2;", "Failed Create changed expressions.");
            assertTrue(comp.numLayers === before, "Failed Create added a guide.");
        });

        test("Create twice on the same target is refused", function () {
            var comp = makeFixture("Create_Twice");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            api.createRig(comp, [driver], [target], ["scale"]);
            var expression = scale(target).expression;
            var guides = guideCount(comp);
            assertThrows(function () { api.createRig(comp, [driver], [target], ["scale"]); }, "Second Create was accepted.");
            assertTrue(scale(target).expression === expression && guideCount(comp) === guides, "Second Create changed the rig.");
        });

        test("Old reactions are detected and refused", function () {
            var comp = makeFixture("Old_Refusal");
            var target = addLayer(comp, "Old Target", [100, 200], false);
            scale(target).expression = "// ProxRig:v8:old:scale\nvalue;";
            target.comment = "ProxRig:v8;id=old;role=target;";
            assertTrue(api.selectionContext(comp, [target]).mode === "old", "Old ProxRig was not detected.");
            assertTrue(!api.expressionIsOurs(scale(target)), "Old expression was claimed as v10.");
            assertThrows(function () {
                api.createRig(comp, [addLayer(comp, "Driver", [300, 200], false)], [target], ["scale"]);
            }, "Create overwrote an old reaction.");
            assertTrue(scale(target).expression.indexOf("// ProxRig:v8:") === 0, "Old expression changed.");
            var v9Target = addLayer(comp, "v9 Target", [200, 200], false);
            scale(v9Target).expression = "// ProxRig:v9:old9:scale\nvalue;";
            v9Target.comment = "ProxRig:v9;id=old9;role=target;";
            assertTrue(api.selectionContext(comp, [v9Target]).mode === "old", "v9 ProxRig was not detected as old.");
            assertTrue(!api.expressionIsOurs(scale(v9Target)), "v9 expression was claimed as v10.");
        });

        test("Mixed v10 reactions are refused by selection context", function () {
            var comp = makeFixture("Mixed");
            var firstTarget = addLayer(comp, "First", [100, 200], false);
            var secondTarget = addLayer(comp, "Second", [500, 200], false);
            api.createRig(comp, [addLayer(comp, "Driver A", [200, 200], false)], [firstTarget], ["scale"]);
            api.createRig(comp, [addLayer(comp, "Driver B", [400, 200], false)], [secondTarget], ["scale"]);
            assertTrue(api.selectionContext(comp, [firstTarget, secondTarget]).mode === "mixed",
                "Mixed instances were treated as one reaction.");
        });

        // ========== Core: Update ==========

        test("Update adds and removes only selected reactions", function () {
            var comp = makeFixture("Update_Reactions");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = api.createRig(comp, [driver], [target], ["scale"]);
            api.updateRig(comp, rig.id, [driver], ["position", "opacity"]);
            assertTrue(scale(target).expression === "", "Update left the removed Scale live.");
            assertTrue(position(target).expression !== "" && opacity(target).expression !== "", "Update did not add reactions.");
            assertTrue(effect(rig.controller, "Scale") === null && effect(rig.controller, "Move") !== null,
                "Update did not reconcile amount controls.");
            assertTrue(api.rigStructureIsComplete(comp, rig.id), "Updated reaction is not complete.");
        });

        test("Update twice is idempotent", function () {
            var comp = makeFixture("Update_Twice");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = api.createRig(comp, [driver], [target], ["position", "scale"]);
            api.updateRig(comp, rig.id, [driver], ["position", "scale"]);
            var expression = scale(target).expression;
            var comment = target.comment;
            var effects = effectCount(rig.controller);
            api.updateRig(comp, rig.id, [driver], ["position", "scale"]);
            assertTrue(scale(target).expression === expression && target.comment === comment &&
                effectCount(rig.controller) === effects && effectCount(target) === 1, "A second Update changed the rig.");
        });

        test("Update preserves Range and amount animation", function () {
            var comp = makeFixture("Update_Keys");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var rig = api.createRig(comp, [driver], [addLayer(comp, "Target", [100, 200], false)], ["scale"]);
            var range = effect(rig.controller, "Range").property(1);
            var amount = effect(rig.controller, "Scale").property(1);
            range.setValueAtTime(0, 200);
            range.setValueAtTime(1, 800);
            amount.setValueAtTime(0, 10);
            amount.setValueAtTime(1, 40);
            api.updateRig(comp, rig.id, [driver], ["scale", "rotation"]);
            range = effect(rig.controller, "Range").property(1);
            amount = effect(rig.controller, "Scale").property(1);
            assertTrue(range.numKeys === 2 && amount.numKeys === 2, "Update changed key counts.");
            assertNear(range.keyValue(2), 800, 0.001, "Update changed Range keys.");
            assertNear(amount.keyValue(2), 40, 0.001, "Update changed Scale keys.");
        });

        test("Update changes the driver count and keeps the guide locked", function () {
            var comp = makeFixture("Update_Drivers");
            var a = addLayer(comp, "A", [300, 200], false);
            var b = addLayer(comp, "B", [500, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = api.createRig(comp, [a, b], [target], ["scale"]);
            rig.controller.locked = true;
            api.updateRig(comp, rig.id, [b], ["scale"]);
            assertTrue(effect(rig.controller, "Driver 2") === null, "Update left an obsolete Driver control.");
            assertEqual(api.controllerDrivers(rig.controller, comp)[0].name, "B", "Update did not set the new driver");
            assertTrue(rig.controller.locked, "Update did not restore the guide lock.");
            rig.controller.locked = false;
        });

        test("Duplicate Driver controls make Update atomic", function () {
            var comp = makeFixture("Duplicate_Driver");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = api.createRig(comp, [driver], [target], ["scale"]);
            var duplicate = rig.controller.property("ADBE Effect Parade").addProperty("ADBE Layer Control");
            duplicate.name = "Driver 1";
            duplicate.property(1).setValue(driver.index);
            var expression = scale(target).expression;
            assertThrows(function () { api.updateRig(comp, rig.id, [driver], ["rotation"]); }, "Duplicate Driver control was accepted.");
            assertTrue(scale(target).expression === expression && rotation(target).expression === "",
                "Refused Update changed target expressions.");
        });

        test("Changed target links make Update atomic", function () {
            var comp = makeFixture("Changed_Link");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            var other = addLayer(comp, "Other", [500, 200], false);
            var rig = api.createRig(comp, [driver], [target], ["scale"]);
            var data = api.parseRigLine(target.comment);
            api.findEffect(target, data.link, "ADBE Layer Control").property(1).setValue(other.index);
            var expression = scale(target).expression;
            assertThrows(function () { api.updateRig(comp, rig.id, [driver], ["rotation"]); },
                "Changed target link was overwritten.");
            assertTrue(scale(target).expression === expression && rotation(target).expression === "",
                "Refused Update changed reactions.");
            var effects = rig.controller.property("ADBE Effect Parade");
            var expected = ["Range", "Inner Range", "Delay", "Variation", "Combine", "Scale", "Driver 1"];
            assertTrue(effects.numProperties === expected.length, "Refused Update changed the guide control count.");
            for (var e = 0; e < expected.length; e++) {
                assertEqual(effects.property(e + 1).name, expected[e], "Refused Update did not restore control " + (e + 1));
            }
            assertTrue(!api.rigStructureIsComplete(comp, rig.id), "Changed link was treated as complete.");
        });

        test("Update adds new targets, and refuses an invalid one atomically", function () {
            var comp = makeFixture("Update_Add");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var first = addLayer(comp, "First", [100, 200], false);
            var second = addLayer(comp, "Second", [150, 200], false);
            var locked = addLayer(comp, "Locked", [200, 200], false);
            locked.locked = true;
            var rig = api.createRig(comp, [driver], [first], ["scale"]);
            var expression = scale(first).expression;
            assertThrows(function () { api.updateRig(comp, rig.id, [driver], ["scale"], [second, locked]); },
                "A locked addition was accepted.");
            assertTrue(scale(second).expression === "" && effectCount(second) === 0 && scale(first).expression === expression,
                "The refused Update changed layers.");
            locked.locked = false;
            var result = api.updateRig(comp, rig.id, [driver], ["scale"], [second]);
            assertTrue(result.added === 1 && result.count === 2, "Update did not report the added target.");
            assertTrue(api.layerRigId(second) === rig.id && scale(second).expression !== "", "The added target is not live.");
            assertTrue(api.rigStructureIsComplete(comp, rig.id), "The grown reaction is not complete.");
        });

        test("Remove with selected targets keeps the rest of the reaction", function () {
            var comp = makeFixture("Remove_Partial");
            var first = addLayer(comp, "First", [100, 200], false);
            var second = addLayer(comp, "Second", [150, 200], false);
            var rig = api.createRig(comp, [addLayer(comp, "Driver", [300, 200], false)], [first, second], ["scale"]);
            var result = api.removeRig(comp, rig.id, [first]);
            assertTrue(result.partial && result.layers === 1, "Partial Remove counts are wrong.");
            assertTrue(scale(first).expression === "" && effectCount(first) === 0 && api.layerRigId(first) === "",
                "The removed target kept the reaction.");
            assertTrue(scale(second).expression !== "" && guideCount(comp) === 1, "Partial Remove touched the rest.");
            assertTrue(api.rigStructureIsComplete(comp, rig.id), "The remaining reaction is not complete.");
            result = api.removeRig(comp, rig.id, [second]);
            assertTrue(!result.partial && guideCount(comp) === 0, "Removing the last target left the guide.");
        });

        test("Options: Inner Range, Combine, Variation, and Delay", function () {
            var comp = makeFixture("Options");
            var left = addLayer(comp, "Left", [0, 200], false);
            var right = addLayer(comp, "Right", [400, 200], false);
            var target = addLayer(comp, "Target", [200, 200], false);
            var rig = api.createRig(comp, [left, right], [target], ["scale"]);
            effect(rig.controller, "Range").property(1).setValue(400);
            assertNear(evaluated(scale(target), 0), [122.5, 122.5], 0.05, "Default falloff is wrong.");
            effect(rig.controller, "Inner Range").property(1).setValue(250);
            assertNear(evaluated(scale(target), 0), [130, 130], 0.05, "Inner Range did not give full strength.");
            effect(rig.controller, "Inner Range").property(1).setValue(0);
            effect(rig.controller, "Combine").property(1).setValue(1);
            assertNear(evaluated(scale(target), 0), [130, 130], 0.05, "Combine did not add both drivers.");
            effect(rig.controller, "Combine").property(1).setValue(0);
            var seed = parseFloat(api.parseRigLine(target.comment).seed);
            assertTrue(seed >= -1 && seed <= 1, "The stored seed is out of range.");
            effect(rig.controller, "Variation").property(1).setValue(50);
            var varied = 100 + 22.5 * (1 + 0.5 * seed);
            assertNear(evaluated(scale(target), 0), [varied, varied], 0.05, "Variation did not follow the seed.");
            effect(rig.controller, "Variation").property(1).setValue(0);
            assertNear(parseFloat(api.parseRigLine(target.comment).lag), 200, 0.5, "Lag was not measured to the nearest driver.");
            // Only the moving driver in range, so Delay decides the result.
            position(left).setValue([-1000, 200]);
            position(right).setValueAtTime(0, [400, 200]);
            position(right).setValueAtTime(2, [600, 200]);
            var lagSeconds = 0.8 * 200 / 400;
            var early = evaluated(scale(target), 1 - lagSeconds);
            var now = evaluated(scale(target), 1);
            assertTrue(Math.abs(now[0] - early[0]) > 1, "The Delay fixture does not move enough to test Delay.");
            effect(rig.controller, "Delay").property(1).setValue(0.8);
            assertNear(evaluated(scale(target), 1), early, 0.05, "Delay did not read the earlier driver position.");
        });

        test("Rigs without option controls stay complete, and Update adds them", function () {
            var comp = makeFixture("Options_Missing");
            var driver = addLayer(comp, "Driver", [100, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = api.createRig(comp, [driver], [target], ["scale"]);
            var names = ["Inner Range", "Delay", "Variation", "Combine"];
            for (var n = 0; n < names.length; n++) effect(rig.controller, names[n]).remove();
            assertTrue(api.rigStructureIsComplete(comp, rig.id), "A rig without options was treated as damaged.");
            assertNear(evaluated(scale(target), 0), [130, 130], 0.05, "Missing options changed the reaction.");
            api.updateRig(comp, rig.id, [driver], ["scale"]);
            for (n = 0; n < names.length; n++) {
                assertTrue(effect(rig.controller, names[n]) !== null, "Update did not add " + names[n] + ".");
            }
        });

        // ========== Core: forced mid-operation failures ==========

        test("Forced Create failure rolls back without debris", function () {
            var comp = makeFixture("Fault_Create");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var first = addLayer(comp, "First", [100, 200], false);
            var second = addLayer(comp, "Second", [150, 200], false);
            first.comment = "Note";
            var before = comp.numLayers;
            api.setFault("create");
            assertThrows(function () { api.createRig(comp, [driver], [first, second], ["scale", "opacity"]); },
                "Forced failure did not throw.");
            assertTrue(comp.numLayers === before, "Failed Create left a guide.");
            assertTrue(scale(first).expression === "" && opacity(first).expression === "", "Failed Create left expressions.");
            assertTrue(first.comment === "Note" && second.comment === "", "Failed Create left metadata.");
            assertTrue(effectCount(first) === 0 && effectCount(second) === 0, "Failed Create left links.");
        });

        test("Forced Update failure restores the previous rig", function () {
            var comp = makeFixture("Fault_Update");
            var a = addLayer(comp, "A", [300, 200], false);
            var b = addLayer(comp, "B", [500, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = api.createRig(comp, [a], [target], ["scale"]);
            var expression = scale(target).expression;
            var comment = target.comment;
            api.setFault("update");
            assertThrows(function () { api.updateRig(comp, rig.id, [a, b], ["scale", "rotation"]); },
                "Forced failure did not throw.");
            assertTrue(scale(target).expression === expression && rotation(target).expression === "",
                "Failed Update left changed expressions.");
            assertTrue(target.comment === comment, "Failed Update changed metadata.");
            assertTrue(effect(rig.controller, "Rotate") === null && effect(rig.controller, "Driver 2") === null,
                "Failed Update left guide controls.");
            assertTrue(api.rigStructureIsComplete(comp, rig.id), "Failed Update damaged the rig.");

            var poseA = addLayer(comp, "PoseA", [500, 200], false);
            var poseB = addLayer(comp, "PoseB", [500, 200], false);
            scale(poseA).setValuesAtTimes([0, 1], [[100, 100], [140, 140]]);
            scale(poseB).setValuesAtTimes([0, 1], [[100, 100], [180, 180]]);
            var poseTarget = addLayer(comp, "PoseTarget", [100, 200], false);
            var poseRig = api.createRig(comp, [a], [poseTarget], ["pose"], poseA);
            api.setFault("update");
            assertThrows(function () { api.updateRig(comp, poseRig.id, [a], ["pose"], [], poseB); },
                "Forced Pose Update failure did not throw.");
            assertTrue(api.findEffect(poseRig.controller, "Pose", "ADBE Layer Control").property(1).value === poseA.index,
                "Failed Update did not restore the Pose Layer Control.");
            assertTrue(api.rigStructureIsComplete(comp, poseRig.id), "Failed Pose Update damaged the rig.");
        });

        test("Forced Bake failure restores the live reaction", function () {
            var comp = makeFixture("Fault_Bake");
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = api.createRig(comp, [addLayer(comp, "Driver", [100, 200], false)], [target], ["scale"]);
            var expression = scale(target).expression;
            api.setFault("bake");
            assertThrows(function () { bake(comp, rig.id); }, "Forced failure did not throw.");
            assertTrue(scale(target).expression === expression && scale(target).numKeys === 0,
                "Failed Bake did not restore the reaction.");
            assertTrue(api.rigStructureIsComplete(comp, rig.id), "Failed Bake detached the rig.");
        });

        // ========== Core: Remove ==========

        test("Remove deletes exact v10 resources only", function () {
            var comp = makeFixture("Remove");
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = api.createRig(comp, [addLayer(comp, "Driver", [300, 200], false)], [target], ["scale", "opacity"]);
            var layers = comp.numLayers;
            var result = api.removeRig(comp, rig.id);
            assertTrue(result.expressions === 2 && result.layers === 1, "Remove counts are wrong.");
            assertTrue(scale(target).expression === "" && opacity(target).expression === "", "Owned expressions remain.");
            assertTrue(api.parseRigLine(target.comment) === null, "Target metadata remains.");
            assertTrue(effectCount(target) === 0, "Owned target link remains.");
            assertTrue(comp.numLayers === layers - 1, "The unedited guide was not deleted.");
            var again = api.removeRig(comp, rig.id);
            assertTrue(again.layers === 0 && again.expressions === 0, "A second Remove found something.");
        });

        test("Remove preserves unrelated target content", function () {
            var comp = makeFixture("Remove_User_Target");
            var target = addLayer(comp, "Target", [100, 200], false);
            target.comment = "User note";
            opacity(target).expression = "value / 2;";
            var userEffect = target.property("ADBE Effect Parade").addProperty("ADBE Slider Control");
            userEffect.name = "User control";
            userEffect.property(1).setValue(42);
            var rig = api.createRig(comp, [addLayer(comp, "Driver", [300, 200], false)], [target], ["scale"]);
            api.removeRig(comp, rig.id);
            assertTrue(target.comment === "User note", "Remove changed the user comment.");
            assertTrue(opacity(target).expression === "value / 2;", "Remove changed an unrelated expression.");
            assertNear(effect(target, "User control").property(1).value, 42, 0.001, "Remove changed a user effect.");
        });

        test("Remove keeps and detaches a guide with user content", function () {
            var comp = makeFixture("Remove_User_Guide");
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = api.createRig(comp, [addLayer(comp, "Driver", [300, 200], false)], [target], ["scale"]);
            var userEffect = rig.controller.property("ADBE Effect Parade").addProperty("ADBE Slider Control");
            userEffect.name = "User control";
            userEffect.property(1).setValue(31);
            var result = api.removeRig(comp, rig.id);
            assertTrue(result.controlsKept === 1, "The edited guide was not reported as kept.");
            assertTrue(api.parseRigLine(rig.controller.comment) === null, "Detached guide still has metadata.");
            assertNear(effect(rig.controller, "User control").property(1).value, 31, 0.001, "Remove changed guide user content.");
        });

        test("Remove preserves a redirected target link", function () {
            var comp = makeFixture("Remove_Redirected_Link");
            var target = addLayer(comp, "Target", [100, 200], false);
            var other = addLayer(comp, "Other", [500, 200], false);
            var rig = api.createRig(comp, [addLayer(comp, "Driver", [300, 200], false)], [target], ["scale"]);
            var data = api.parseRigLine(target.comment);
            api.findEffect(target, data.link, "ADBE Layer Control").property(1).setValue(other.index);
            var result = api.removeRig(comp, rig.id);
            assertTrue(result.linksKept === 1, "Redirected link was not reported.");
            assertTrue(api.findEffect(target, data.link, "ADBE Layer Control") !== null, "Redirected link was deleted.");
        });

        test("Remove cleans a rig whose guide was deleted", function () {
            var comp = makeFixture("Remove_Deleted_Guide");
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = api.createRig(comp, [addLayer(comp, "Driver", [300, 200], false)], [target], ["scale"]);
            rig.controller.remove();
            var result = api.removeRig(comp, rig.id);
            assertTrue(result.layers === 1 && result.expressions === 1, "Remove did not find the orphaned target.");
            assertTrue(result.linksKept === 0 && effectCount(target) === 0, "The orphaned link was kept.");
            assertTrue(api.parseRigLine(target.comment) === null, "Orphaned metadata remains.");
        });

        test("Remove cleans a target whose metadata was deleted", function () {
            var comp = makeFixture("Remove_Lost_Metadata");
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = api.createRig(comp, [addLayer(comp, "Driver", [300, 200], false)], [target], ["scale"]);
            target.comment = "";
            assertTrue(api.layerRigId(target) === rig.id, "The target was not recognized from its expression.");
            assertTrue(!api.rigStructureIsComplete(comp, rig.id), "Lost metadata was treated as complete.");
            api.removeRig(comp, rig.id);
            assertTrue(scale(target).expression === "" && effectCount(target) === 0, "Remove left the reaction.");
        });

        test("Duplicate guides are never complete and are detached", function () {
            var comp = makeFixture("Damaged");
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = api.createRig(comp, [addLayer(comp, "Driver", [300, 200], false)], [target], ["scale"]);
            var duplicate = rig.controller.duplicate();
            assertTrue(!api.rigStructureIsComplete(comp, rig.id), "Duplicate guides were treated as complete.");
            assertThrows(function () { api.updateRig(comp, rig.id, [comp.layer("Driver")], ["scale"]); },
                "Update accepted duplicate guides.");
            var result = api.removeRig(comp, rig.id);
            assertTrue(result.controlsKept === 2, "Ambiguous guides were not detached.");
            assertTrue(duplicate.containingComp.id === comp.id, "Duplicate guide was deleted.");
        });

        // ========== Core: Bake ==========

        test("Static Bake writes one value", function () {
            var comp = makeFixture("Bake_Static");
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = api.createRig(comp, [addLayer(comp, "Driver", [100, 200], false)], [target], ["scale"]);
            var bakedValue = evaluated(scale(target), 0);
            var result = bake(comp, rig.id);
            assertTrue(result.keys === 0 && scale(target).numKeys === 0, "Static Bake wrote keyframes.");
            assertTrue(scale(target).expression === "", "Static Bake left a live expression.");
            assertNear(scale(target).value, bakedValue, 0.01, "Static Bake changed the result.");
            assertTrue(guideCount(comp) === 0 && effectCount(target) === 0, "Bake did not detach the rig.");
        });

        test("Animated Bake reduces keys and matches at 23.976, 29.97, and 60 fps", function () {
            var rates = [23.976, 29.97, 60];
            for (var r = 0; r < rates.length; r++) {
                var comp = makeFixture("Bake_" + rates[r]);
                comp.displayStartTime = 10;
                var driver = addLayer(comp, "Driver", [100, 200], false);
                position(driver).setValueAtTime(0, [100, 200]);
                position(driver).setValueAtTime(2, [700, 200]);
                var target = addLayer(comp, "Target", [300, 200], false);
                var rig = api.createRig(comp, [driver], [target], ["position", "scale"]);
                var result = bake(comp, rig.id);
                assertTrue(result.keys > 2 && result.keys < result.samples * 2,
                    rates[r] + " fps Bake did not reduce keys (" + result.keys + " of " + result.samples * 2 + ").");
                for (var p = 0; p < result.plans.length; p++) {
                    var plan = result.plans[p];
                    assertTrue(plan.property.expression === "", rates[r] + " fps Bake left an expression.");
                    for (var t = 0; t < plan.times.length; t += 7) {
                        assertNear(plan.property.valueAtTime(plan.times[t], false), plan.values[t], plan.tolerance + 0.05,
                            rates[r] + " fps baked value drifted at " + plan.times[t]);
                    }
                }
                currentFixture.remove();
                currentFixture = null;
            }
        });

        test("Bake refuses user keys inside the work area", function () {
            var comp = makeFixture("Bake_Conflict");
            var target = addLayer(comp, "Target", [100, 200], false);
            scale(target).setValueAtTime(1, [110, 110]);
            var rig = api.createRig(comp, [addLayer(comp, "Driver", [100, 200], false)], [target], ["scale"]);
            assertThrows(function () { api.bakePlansForRig(comp, rig.id, api.workAreaTimes(comp)); },
                "Bake accepted a user key in the work area.");
            assertTrue(scale(target).expression !== "", "Refused Bake removed the expression.");
        });

        test("Bake preserves keys outside both work-area boundaries", function () {
            var comp = makeFixture("Bake_Boundaries");
            comp.workAreaStart = 1;
            comp.workAreaDuration = 1;
            var target = addLayer(comp, "Target", [100, 200], false);
            scale(target).setValueAtTime(0, [90, 90]);
            scale(target).setValueAtTime(3, [120, 120]);
            var rig = api.createRig(comp, [addLayer(comp, "Driver", [100, 200], false)], [target], ["scale"]);
            bake(comp, rig.id);
            assertTrue(keyTimeExists(scale(target), 0), "Earlier user key was removed.");
            assertTrue(keyTimeExists(scale(target), 3), "Later user key was removed.");
        });

        // ========== Panel ==========

        test("Panel: no comp shows Open a comp.", function () {
            var placeholder = app.project.importPlaceholder(FIXTURE_PREFIX + sessionId + "_Footage", 100, 100, 25, 1);
            extraItems.push(placeholder);
            placeholder.parentFolder = testFolder;
            try { placeholder.openInViewer(); } catch (openError) {}
            if (app.project.activeItem instanceof CompItem) {
                throw new SkipTest("After Effects kept a comp active; no-comp state is a manual check.");
            }
            var ui = newPanel();
            assertStatus(ui, "Open a comp.");
            assertTrue(ui.applyButton.enabled && !ui.secondaryRow.visible,
                "Create must stay clickable without a comp; a disabled button swallows the click.");
            click(ui, ui.setDriversButton);
            assertStatus(ui, "Open a comp.");
            click(ui, ui.applyButton);
            assertStatus(ui, "Open a comp.");
            assertNoAlerts();
        });

        test("Panel: Set drivers refuses empty selection and cameras without dialogs", function () {
            var comp = makeFixture("Panel_Set_Drivers");
            var camera = comp.layers.addCamera("Camera", [480, 270]);
            addLayer(comp, "Layer", [100, 200], false);
            activate(comp);
            select(comp, []);
            var ui = newPanel();
            assertStatus(ui, "Select drivers.");
            assertTrue(ui.applyButton.enabled && ui.applyButton.text === "Create",
                "Create must stay clickable without drivers.");
            click(ui, ui.applyButton);
            assertStatus(ui, "Set drivers first.");
            click(ui, ui.setDriversButton);
            assertStatus(ui, "Select one or more drivers.");
            reselect(ui, comp, [camera]);
            click(ui, ui.setDriversButton);
            assertStatus(ui, "Camera can't be a driver.");
            assertNoAlerts();
        });

        test("Panel: Create flow keeps selection order for drivers", function () {
            var comp = makeFixture("Panel_Create");
            var a = addLayer(comp, "Driver A", [600, 200], false);
            var b = addLayer(comp, "Driver B", [800, 200], false);
            var t1 = addLayer(comp, "Target 1", [100, 200], false);
            var t2 = addLayer(comp, "Target 2", [150, 200], false);
            activate(comp);
            var ui = newPanel();
            // A has the higher index, so this order differs from index order.
            reselect(ui, comp, [a, b]);
            click(ui, ui.setDriversButton);
            assertStatus(ui, "2 drivers set.");
            reselect(ui, comp, [t1, t2]);
            assertStatus(ui, "2 drivers \u00b7 2 targets ready.");
            setChecks(ui, ["position", "scale"]);
            click(ui, ui.applyButton);
            assertStatus(ui, "Reaction created.");
            assertNoAlerts();
            var guide = guideOf(comp, t1);
            assertTrue(guide !== null && guide.selected, "Create did not select one guide.");
            var drivers = api.controllerDrivers(guide, comp);
            assertTrue(drivers.length === 2 && drivers[0].name === "Driver A", "Driver 1 did not follow selection order.");
            assertTrue(position(t2).expression !== "" && scale(t2).expression !== "", "Create did not apply the checked reactions.");
            ui.refresh(false);
            assertEqual(ui.applyButton.text, "Update", "Selected guide did not switch to Update");
            assertTrue(ui.secondaryRow.visible && ui.bakeButton.enabled && ui.removeButton.enabled,
                "Bake and Remove are not available for the new reaction.");
        });

        test("Panel: refusals show in the status line without dialogs", function () {
            var comp = makeFixture("Panel_Refusals");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            scale(target).expression = "value;";
            activate(comp);
            var ui = newPanel();
            reselect(ui, comp, [driver]);
            click(ui, ui.setDriversButton);
            reselect(ui, comp, [target]);
            setChecks(ui, ["scale"]);
            click(ui, ui.applyButton);
            assertStatus(ui, "Target has a Scale expression.");
            setChecks(ui, []);
            click(ui, ui.applyButton);
            assertStatus(ui, "Choose at least one reaction.");
            reselect(ui, comp, []);
            setChecks(ui, ["scale"]);
            click(ui, ui.applyButton);
            assertStatus(ui, "Select targets.");
            assertTrue(guideCount(comp) === 0 && scale(target).expression === "value;", "A refusal changed the comp.");
            assertNoAlerts();
        });

        test("Panel: selecting a rig syncs checkboxes but keeps the set drivers", function () {
            var comp = makeFixture("Panel_Keep_Drivers");
            var oldDriver = addLayer(comp, "Old driver", [300, 200], false);
            var newDriver = addLayer(comp, "New driver", [500, 200], false);
            var rigTarget = addLayer(comp, "Rig target", [100, 200], false);
            var freeTarget = addLayer(comp, "Free target", [700, 200], false);
            api.createRig(comp, [oldDriver], [rigTarget], ["opacity"]);
            activate(comp);
            var ui = newPanel();
            reselect(ui, comp, [newDriver]);
            click(ui, ui.setDriversButton);
            reselect(ui, comp, [rigTarget]);
            assertEqual(checkedIds(ui), "opacity", "Checkboxes did not sync from the rig");
            assertStatus(ui, "Update to 1 driver.");
            reselect(ui, comp, [freeTarget]);
            assertStatus(ui, "1 driver \u00b7 1 target ready.");
            click(ui, ui.applyButton);
            assertStatus(ui, "Reaction created.");
            assertEqual(api.controllerDrivers(guideOf(comp, freeTarget), comp)[0].name, "New driver",
                "Selecting a rig replaced the set drivers");
            assertNoAlerts();
        });

        test("Panel: Update keeps rig drivers, or uses newly set ones", function () {
            var comp = makeFixture("Panel_Update");
            var first = addLayer(comp, "First", [300, 200], false);
            var second = addLayer(comp, "Second", [500, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            api.createRig(comp, [first], [target], ["scale"]);
            activate(comp);
            var ui = newPanel();
            reselect(ui, comp, [target]);
            assertStatus(ui, "1 driver \u00b7 1 target.");
            setChecks(ui, ["scale", "rotation"]);
            // A mousedown refresh before the click must not undo the change.
            ui.refresh(false);
            assertEqual(checkedIds(ui), "scale,rotation", "A refresh re-synced over the user's click");
            click(ui, ui.applyButton);
            assertStatus(ui, "Reaction updated.");
            assertTrue(rotation(target).expression !== "", "Update did not add Rotate.");
            assertEqual(api.controllerDrivers(guideOf(comp, target), comp)[0].name, "First", "Update changed the drivers");
            reselect(ui, comp, [second]);
            click(ui, ui.setDriversButton);
            reselect(ui, comp, [target]);
            assertStatus(ui, "Update to 1 driver.");
            click(ui, ui.applyButton);
            assertStatus(ui, "Reaction updated.");
            assertEqual(api.controllerDrivers(guideOf(comp, target), comp)[0].name, "Second", "Update ignored the set drivers");
            reselect(ui, comp, [target]);
            assertStatus(ui, "1 driver \u00b7 1 target.");
            assertNoAlerts();
        });

        test("Panel: a damaged rig allows only Remove", function () {
            var comp = makeFixture("Panel_Damaged");
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = api.createRig(comp, [addLayer(comp, "Driver", [300, 200], false)], [target], ["scale"]);
            rig.controller.remove();
            activate(comp);
            var ui = newPanel();
            reselect(ui, comp, [target]);
            assertStatus(ui, "Damaged reaction selected.");
            assertTrue(ui.applyButton.enabled && ui.bakeButton.enabled && ui.removeButton.enabled,
                "Damaged rig buttons must stay clickable.");
            click(ui, ui.applyButton);
            assertStatus(ui, "Damaged reaction selected.");
            click(ui, ui.bakeButton);
            assertStatus(ui, "Select one complete reaction.");
            click(ui, ui.removeButton);
            assertStatus(ui, "Reaction removed.");
            assertTrue(scale(target).expression === "" && effectCount(target) === 0, "Remove left the damaged reaction.");
            assertNoAlerts();
        });

        test("Panel: a deleted driver layer switches off and shows A driver is missing.", function () {
            var comp = makeFixture("Panel_Deleted_Driver");
            var driver = addLayer(comp, "Driver", [100, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = api.createRig(comp, [driver], [target], ["scale"]);
            assertTrue(evaluated(scale(target), 0)[0] > 100, "The reaction did not start live.");
            driver.remove();
            assertNear(evaluated(scale(target), 0), [100, 100], 0.01, "The guide acted as a driver after deletion.");
            assertTrue(api.controllerDrivers(rig.controller, comp).length === 0, "The deleted driver still counts.");
            activate(comp);
            var ui = newPanel();
            reselect(ui, comp, [target]);
            assertStatus(ui, "A driver is missing.");
            assertTrue(ui.applyButton.enabled && ui.bakeButton.enabled && ui.removeButton.enabled,
                "Deleted-driver buttons must stay clickable.");
            click(ui, ui.applyButton);
            assertStatus(ui, "A driver is missing.");
        });

        test("Panel: Update adds selected new targets", function () {
            var comp = makeFixture("Panel_Add");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var first = addLayer(comp, "First", [100, 200], false);
            var second = addLayer(comp, "Second", [150, 200], false);
            api.createRig(comp, [driver], [first], ["scale"]);
            activate(comp);
            var ui = newPanel();
            reselect(ui, comp, [first, second, driver]);
            assertStatus(ui, "Update adds 1 target.");
            click(ui, ui.applyButton);
            assertStatus(ui, "Reaction updated.");
            assertTrue(scale(second).expression !== "" && api.layerRigId(second) === api.layerRigId(first),
                "Update did not add the selected layer.");
            assertTrue(api.layerRigId(driver) === "", "Update added the rig's own driver.");
            assertNoAlerts();
        });

        test("Panel: Remove takes out only the selected targets", function () {
            var comp = makeFixture("Panel_Remove_Partial");
            var first = addLayer(comp, "First", [100, 200], false);
            var second = addLayer(comp, "Second", [150, 200], false);
            api.createRig(comp, [addLayer(comp, "Driver", [300, 200], false)], [first, second], ["scale"]);
            activate(comp);
            var ui = newPanel();
            reselect(ui, comp, [first]);
            click(ui, ui.removeButton);
            assertStatus(ui, "1 target removed.");
            assertTrue(scale(first).expression === "" && scale(second).expression !== "", "Remove took the wrong targets.");
            reselect(ui, comp, [guideOf(comp, second)]);
            click(ui, ui.removeButton);
            assertStatus(ui, "Reaction removed.");
            assertTrue(scale(second).expression === "" && guideCount(comp) === 0, "Removing via the guide left the reaction.");
            assertNoAlerts();
        });

        test("Panel: mixed and old selections disable actions", function () {
            var comp = makeFixture("Panel_Mixed_Old");
            var first = addLayer(comp, "First", [100, 200], false);
            var second = addLayer(comp, "Second", [500, 200], false);
            var old = addLayer(comp, "Old", [300, 300], false);
            old.comment = "ProxRig:v8;id=old;role=target;";
            api.createRig(comp, [addLayer(comp, "Driver A", [200, 200], false)], [first], ["scale"]);
            api.createRig(comp, [addLayer(comp, "Driver B", [400, 200], false)], [second], ["scale"]);
            activate(comp);
            var ui = newPanel();
            reselect(ui, comp, [first, second]);
            assertStatus(ui, "Mixed reactions selected.");
            assertTrue(ui.applyButton.enabled && !ui.secondaryRow.visible, "Mixed selection must keep Update clickable.");
            click(ui, ui.applyButton);
            assertStatus(ui, "Mixed reactions selected.");
            reselect(ui, comp, [old]);
            assertStatus(ui, "Old reaction found.");
            assertTrue(ui.applyButton.enabled && !ui.secondaryRow.visible, "Old selection must keep Create clickable.");
            click(ui, ui.applyButton);
            assertStatus(ui, "Old reaction found.");
        });

        test("Panel: Bake asks once, can be cancelled, then bakes", function () {
            var comp = makeFixture("Panel_Bake");
            var target = addLayer(comp, "Target", [100, 200], false);
            api.createRig(comp, [addLayer(comp, "Driver", [100, 200], false)], [target], ["scale"]);
            activate(comp);
            var ui = newPanel();
            reselect(ui, comp, [target]);
            dialogs.confirmAnswer = false;
            click(ui, ui.bakeButton);
            assertStatus(ui, "Bake cancelled.");
            assertTrue(scale(target).expression !== "", "Cancelled Bake changed the reaction.");
            dialogs.confirmAnswer = true;
            click(ui, ui.bakeButton);
            assertStatus(ui, "Reaction baked.");
            assertTrue(dialogs.confirms.length === 2 && dialogs.confirms[0] === "Bake this reaction over the work area?",
                "Bake confirmation is wrong.");
            assertTrue(scale(target).expression === "" && guideCount(comp) === 0, "Bake did not detach the reaction.");
            assertNoAlerts();
        });

        test("Panel: Remove on a complete rig", function () {
            var comp = makeFixture("Panel_Remove");
            var target = addLayer(comp, "Target", [100, 200], false);
            api.createRig(comp, [addLayer(comp, "Driver", [300, 200], false)], [target], ["scale"]);
            activate(comp);
            var ui = newPanel();
            reselect(ui, comp, [target]);
            click(ui, ui.removeButton);
            assertStatus(ui, "Reaction removed.");
            assertTrue(scale(target).expression === "" && guideCount(comp) === 0, "Remove left the reaction.");
            ui.refresh(true);
            assertStatus(ui, "Select drivers.");
            assertNoAlerts();
        });

        test("Panel layout at narrow and wide widths", function () {
            var comp = makeFixture("Panel_Layout");
            var drivers = [addLayer(comp, "Driver A", [300, 200], false), addLayer(comp, "Driver B", [500, 200], false)];
            var targets = [addLayer(comp, "Target 1", [100, 200], false), addLayer(comp, "Target 2", [150, 200], false),
                addLayer(comp, "Target 3", [200, 200], false)];
            api.createRig(comp, drivers, targets, ["position", "scale"]);
            activate(comp);
            var widths = [["narrow", 190], ["wide", 360]];
            for (var w = 0; w < widths.length; w++) {
                var ui = newPanel();
                reselect(ui, comp, [targets[0]]);
                assertStatus(ui, "2 drivers \u00b7 3 targets.");
                // Resize the shown window the way a user drag does.
                ui.win.show();
                ui.win.size = [widths[w][1], ui.win.size.height];
                ui.win.layout.resize();
                var inner = ui.win.size.width;
                assertTrue(Math.abs(inner - widths[w][1]) <= 2, widths[w][0] + " width did not apply (" + inner + ").");
                var controls = [ui.setDriversButton, ui.setPoseButton, ui.applyButton, ui.secondaryRow, ui.status];
                for (var c = 0; c < controls.length; c++) {
                    var bounds = controls[c].bounds;
                    assertTrue(bounds.left >= 0 && bounds.right <= inner, widths[w][0] + " layout clips a control.");
                }
                assertTrue(ui.status.size.width >= inner - 24, widths[w][0] + " status line does not fill the width.");
                if (selftest && selftest.keepOpen) {
                    selftest.keepOpen(ui.win, widths[w][0]);
                    openWindows.pop();
                }
            }
        });

        // ========== v10: Pose and RigStack ==========

        test("Pose on Roundness, Tint amount, Scale and Time Remap of precomp targets", function () {
            var comp = makeFixture("Pose_Kinds");
            var precomp = app.project.items.addComp(FIXTURE_PREFIX + sessionId + "_Precomp", 100, 100, 1, 2, 24);
            precomp.parentFolder = testFolder;
            var driver = addLayer(comp, "Driver", [100, 200], false);
            var pose = addBox(comp, "Pose", [500, 200], [100, 100]);
            var target = addBox(comp, "Target", [100, 200], [100, 100]);

            var pRound = pose.property("ADBE Root Vectors Group").property(1).property("ADBE Vectors Group").property(1)
                .property("ADBE Vector Rect Roundness");
            pRound.setValuesAtTimes([0, 1], [0, 20]);
            var tRound = target.property("ADBE Root Vectors Group").property(1).property("ADBE Vectors Group").property(1)
                .property("ADBE Vector Rect Roundness");
            tRound.setValue(5);

            var pTint = pose.property("ADBE Effect Parade").addProperty("ADBE Tint");
            pTint.property("ADBE Tint-0003").setValuesAtTimes([0, 1], [0, 50]);
            var tTint = target.property("ADBE Effect Parade").addProperty("ADBE Tint");
            tTint.property("ADBE Tint-0003").setValue(10);

            scale(pose).setValuesAtTimes([0, 1], [[100, 100], [150, 200]]);
            scale(target).setValue([80, 60]);

            var posePre = comp.layers.add(precomp);
            posePre.timeRemapEnabled = true;
            // Enabling Time Remap adds a start and an end key: pose them 0 -> 1.5 s.
            posePre.property("ADBE Time Remapping").setValueAtKey(1, 0);
            posePre.property("ADBE Time Remapping").setValueAtKey(2, 1.5);

            var targetPre = comp.layers.add(precomp);
            position(targetPre).setValue([100, 200]);
            targetPre.timeRemapEnabled = true;
            var targetRemap = targetPre.property("ADBE Time Remapping");
            // Enabling Time Remap adds two keys; hold the target at 0.2 s.
            for (var rk = 1; rk <= targetRemap.numKeys; rk++) targetRemap.setValueAtKey(rk, 0.2);

            var noRemapPre = comp.layers.add(precomp);
            position(noRemapPre).setValue([100, 200]);
            noRemapPre.timeRemapEnabled = false;

            var rig = api.createRig(comp, [driver], [target], ["pose"], pose);
            assertNear(tRound.value, 25, 0.1, "Pose Roundness did not evaluate at full strength");
            // Adding the link effect invalidates earlier effect references.
            tTint = target.property("ADBE Effect Parade").property("ADBE Tint");
            assertNear(tTint.property("ADBE Tint-0003").value, 60, 0.1, "Pose Tint amount did not evaluate");
            assertNear(scale(target).value[0], 120, 0.1, "Pose proportional Scale did not evaluate");
            assertNear(scale(target).value[1], 120, 0.1, "Pose proportional Scale Y did not evaluate");
            assertTrue(rig.controller !== null, "Pose rig guide was not created");

            var remapRig = api.createRig(comp, [driver], [targetPre, noRemapPre], ["pose"], posePre);
            assertNear(targetPre.property("ADBE Time Remapping").value, 1.7, 0.05, "Pose Time Remap did not evaluate");
            assertTrue(remapRig.skipped.length > 0, "Layer without Time Remap did not report skipped");
        });

        test("Pose live re-point of Pose control", function () {
            var comp = makeFixture("Pose_Repoint");
            var driver = addLayer(comp, "Driver", [100, 200], false);
            var poseA = addLayer(comp, "Pose A", [500, 200], false);
            var poseB = addLayer(comp, "Pose B", [500, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            scale(poseA).setValuesAtTimes([0, 1], [[100, 100], [200, 200]]);
            scale(poseB).setValuesAtTimes([0, 1], [[100, 100], [50, 50]]);
            scale(target).setValue([100, 100]);
            var rig = api.createRig(comp, [driver], [target], ["pose"], poseA);
            assertNear(scale(target).value[0], 200, 0.1, "Initial pose did not evaluate");
            api.findEffect(rig.controller, "Pose", "ADBE Layer Control").property(1).setValue(poseB.index);
            assertNear(scale(target).value[0], 50, 0.1, "Re-pointed Pose control did not update live");
        });

        test("Update after keying a new pose property", function () {
            var comp = makeFixture("Pose_Update");
            var driver = addLayer(comp, "Driver", [100, 200], false);
            var pose = addLayer(comp, "Pose", [500, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            scale(pose).setValuesAtTimes([0, 1], [[100, 100], [150, 150]]);
            var rig = api.createRig(comp, [driver], [target], ["pose"], pose);
            assertTrue(opacity(target).expression === "", "Opacity was wired before keying");
            opacity(pose).setValuesAtTimes([0, 1], [100, 40]);
            api.updateRig(comp, rig.id, [driver], ["pose"], [], pose);
            assertTrue(api.expressionIsOurs(opacity(target)), "Update did not wire newly keyed pose property");
            assertNear(opacity(target).value, 40, 0.1, "Newly wired Pose Opacity did not evaluate");
        });

        test("Bake and Remove of Pose", function () {
            var comp = makeFixture("Pose_Bake_Remove");
            var driver = addLayer(comp, "Driver", [100, 200], false);
            var pose = addLayer(comp, "Pose", [500, 200], false);
            var targetA = addLayer(comp, "Target A", [100, 200], false);
            var targetB = addLayer(comp, "Target B", [100, 200], false);
            scale(pose).setValuesAtTimes([0, 1], [[100, 100], [160, 160]]);
            var rigA = api.createRig(comp, [driver], [targetA], ["pose"], pose);
            comp.workAreaStart = 0;
            comp.workAreaDuration = 0.5;
            bake(comp, rigA.id);
            assertTrue(scale(targetA).expression === "", "Bake left Pose expression");
            assertNear(scale(targetA).value[0], 160, 0.2, "Baked Pose value is wrong");

            var rigB = api.createRig(comp, [driver], [targetB], ["pose"], pose);
            api.removeRig(comp, rigB.id);
            assertTrue(scale(targetB).expression === "", "Remove left Pose expression");
            assertTrue(guideCount(comp) === 0, "Remove left Pose guide");
        });

        test("Bake of a Pose on a checkbox holds and switches with the reaction", function () {
            var comp = makeFixture("Pose_Checkbox_Bake");
            var driver = addLayer(comp, "Driver", [100, 200], false);
            var pose = addLayer(comp, "Pose", [500, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            var poseBox = pose.property("ADBE Effect Parade").addProperty("ADBE Checkbox Control").property(1);
            poseBox.setValuesAtTimes([0, 1], [0, 1]);
            target.property("ADBE Effect Parade").addProperty("ADBE Checkbox Control");
            position(driver).setValuesAtTimes([0, 1], [[100, 200], [1500, 200]]);
            comp.workAreaStart = 0;
            comp.workAreaDuration = 1;
            var rig = api.createRig(comp, [driver], [target], ["pose"], pose);
            var times = api.workAreaTimes(comp);
            var live = [];
            var box = target.property("ADBE Effect Parade").property("ADBE Checkbox Control").property(1);
            for (var i = 0; i < times.length; i++) live.push(box.valueAtTime(times[i], false));
            assertTrue(live[0] === 1 && live[live.length - 1] === 0, "The reaction does not switch the checkbox");
            bake(comp, rig.id);
            box = target.property("ADBE Effect Parade").property("ADBE Checkbox Control").property(1);
            assertTrue(box.expression === "", "Bake left the expression");
            assertEqual(box.numKeys, 2, "One key per change");
            for (i = 0; i < times.length; i++) assertEqual(box.valueAtTime(times[i], false), live[i], "Baked checkbox at " + times[i]);
        });

        test("A failed Create or Update restores Pose expressions on effect parameters", function () {
            var comp = makeFixture("Pose_Effect_Rollback");
            var driver = addLayer(comp, "Driver", [100, 200], false);
            var pose = addLayer(comp, "Pose", [500, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            var added = addLayer(comp, "Added", [100, 200], false);
            pose.property("ADBE Effect Parade").addProperty("ADBE Slider Control").property(1).setValuesAtTimes([0, 1], [0, 50]);
            target.property("ADBE Effect Parade").addProperty("ADBE Slider Control").property(1).setValue(10);
            added.property("ADBE Effect Parade").addProperty("ADBE Slider Control").property(1).setValue(10);
            function slider(layer) { return layer.property("ADBE Effect Parade").property("ADBE Slider Control").property(1); }
            var threw = false;
            api.setFault("create");
            try { api.createRig(comp, [driver], [target], ["pose"], pose); } catch (createError) { threw = true; }
            api.setFault("");
            assertTrue(threw, "The forced Create failure did not happen");
            assertEqual(slider(target).expression, "", "Create left its expression on the slider");
            assertEqual(slider(target).value, 10, "Slider value");

            var rig = api.createRig(comp, [driver], [target], ["pose"], pose);
            var before = slider(target).expression;
            threw = false;
            api.setFault("update");
            try { api.updateRig(comp, rig.id, [driver], ["pose"], [added], pose); } catch (updateError) { threw = true; }
            api.setFault("");
            assertTrue(threw, "The forced Update failure did not happen");
            assertEqual(slider(target).expression, before, "Update changed the rig's slider");
            assertEqual(slider(added).expression, "", "Update left its expression on the new target");
        });

        test("RigStack with synthetic AutoCarousel block", function () {
            var comp = makeFixture("RigStack_AutoCarousel");
            var driver = addLayer(comp, "Driver", [100, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            var acBlock = "// AutoCarousel:v11:id=ac_test begin\nrigStackValue = (function (value) {\n" +
                "return [value[0] + 50, value[1] + 50];\n})(rigStackValue);\n// AutoCarousel:v11 end";
            scale(target).expression = api.rigStackWith("", acBlock);
            var rig = api.createRig(comp, [driver], [target], ["scale"]);
            var parsed = api.rigStackParse(scale(target).expression);
            assertTrue(parsed !== null && parsed.blocks.length === 2, "AutoCarousel + ProxRig did not stack");
            assertTrue(parsed.blocks[0].owner === "AutoCarousel" && parsed.blocks[1].owner === "ProxRig",
                "Stack order is wrong");
            assertThrows(function () { bake(comp, rig.id); }, "Bake did not refuse with AutoCarousel block");
            api.removeRig(comp, rig.id);
            var afterRemove = api.rigStackParse(scale(target).expression);
            assertTrue(afterRemove !== null && afterRemove.blocks.length === 1 &&
                afterRemove.blocks[0].owner === "AutoCarousel",
                "Remove did not preserve the AutoCarousel block");
        });

        test("Panel: Set pose and Pose checkbox flow", function () {
            var comp = makeFixture("Panel_Pose");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var pose = addLayer(comp, "Pose", [500, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            rotation(pose).setValuesAtTimes([0, 1], [0, 45]);
            activate(comp);
            var ui = newPanel();
            reselect(ui, comp, [driver]);
            click(ui, ui.setDriversButton);
            reselect(ui, comp, [pose]);
            click(ui, ui.setPoseButton);
            assertTrue(ui.status.text.indexOf("Pose: Pose.") >= 0, "Status did not show set pose layer");
            reselect(ui, comp, [target]);
            setChecks(ui, []);
            ui.poseCheck.value = true;
            click(ui, ui.applyButton);
            assertStatus(ui, "Reaction created.");
            var guide = guideOf(comp, target);
            assertTrue(api.findEffect(guide, "Pose", "ADBE Layer Control") !== null, "Pose control missing on guide");
            assertTrue(api.expressionIsOurs(rotation(target)), "Pose did not wire Rotation");
            reselect(ui, comp, [guide]);
            ui.refresh(true);
            assertTrue(ui.status.text.indexOf("Pose: Pose.") >= 0, "Selected Pose rig status did not show Pose layer: " + ui.status.text);
            assertNoAlerts();
        });

        test("Pose layer cannot be a target in Create or Update", function () {
            var comp = makeFixture("Pose_NotTarget");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var pose = addLayer(comp, "Pose", [500, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            scale(pose).setValuesAtTimes([0, 1], [[100, 100], [150, 150]]);
            assertThrows(function () { api.createRig(comp, [driver], [pose], ["pose"], pose); },
                "Create allowed pose layer as target");
            var rig = api.createRig(comp, [driver], [target], ["pose"], pose);
            assertThrows(function () { api.updateRig(comp, rig.id, [driver], ["pose"], [pose], pose); },
                "Update allowed pose layer as target");
        });

        test("Pose on Position evaluates without self-reference", function () {
            var comp = makeFixture("Pose_Position");
            var driver = addLayer(comp, "Driver", [100, 200], false);
            var pose = addLayer(comp, "Pose", [500, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            position(pose).setValuesAtTimes([0, 1], [[0, 0], [50, 0]]);
            api.createRig(comp, [driver], [target], ["pose"], pose);
            assertTrue(position(target).expressionError === "", "Pose on combined Position threw expression error");
            assertNear(position(target).value, [150, 200], 0.1, "Pose on combined Position did not evaluate");

            var poseSep = addLayer(comp, "PoseSep", [500, 200], false);
            var targetSep = addLayer(comp, "TargetSep", [100, 200], false);
            position(poseSep).dimensionsSeparated = true;
            position(targetSep).dimensionsSeparated = true;
            var px = transform(poseSep, "ADBE Position_0");
            var tx = transform(targetSep, "ADBE Position_0");
            px.setValuesAtTimes([0, 1], [0, 40]);
            api.createRig(comp, [driver], [targetSep], ["pose"], poseSep);
            assertTrue(tx.expressionError === "", "Pose on separated Position threw expression error");
            assertNear(tx.value, 140, 0.1, "Pose on separated Position did not evaluate");
        });

        test("Pose on Position stacked after AutoCarousel measures from the carousel position", function () {
            var comp = makeFixture("Pose_Position_Stacked");
            var driver = addLayer(comp, "Driver", [100, 200], false);
            var pose = addLayer(comp, "Pose", [500, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            position(pose).setValuesAtTimes([0, 1], [[0, 0], [50, 0]]);
            // The carousel moves the target far from the driver: the field must
            // be measured there, not at the pre-carousel Position under it.
            var acBlock = "// AutoCarousel:v11:id=ac_pos begin\nrigStackValue = (function (value) {\n" +
                "return [value[0] + 5000, value[1]];\n})(rigStackValue);\n// AutoCarousel:v11 end";
            position(target).expression = api.rigStackWith("", acBlock);
            api.createRig(comp, [driver], [target], ["pose"], pose);
            var parsed = api.rigStackParse(position(target).expression);
            assertTrue(parsed !== null && parsed.blocks.length === 2 && parsed.blocks[1].owner === "ProxRig",
                "Pose did not stack after AutoCarousel on Position");
            assertTrue(position(target).expressionError === "", "Stacked Position pose threw expression error");
            assertNear(position(target).value, [5100, 200], 0.1,
                "Stacked Position pose reacted at the pre-carousel position");
        });

        if (testsRun !== EXPECTED_TESTS) {
            failed++;
            var metaLine = "FAIL META - Expected " + EXPECTED_TESTS + " tests but ran " + testsRun + ".";
            results.push(metaLine);
            failureLines.push(metaLine);
        }
    } catch (fatalError) {
        failed++;
        var fatalLine = "FAIL FATAL - " + errorText(fatalError);
        results.push(fatalLine);
        failureLines.push(fatalLine);
    } finally {
        closeWindows();
        try { api.setFault(""); } catch (faultError) {}
        try { delete $.global.__PROXRIG_TEST_MODE__; } catch (modeError) {}
        try { delete $.global.__PROXRIG_TEST_API__; } catch (apiError) {}
        try {
            if (testFolder && failedFixtures.length === 0) testFolder.remove();
        } catch (folderError) {}
        // Remove an empty Solids folder that the layer-kind fixtures created.
        for (var item = app.project.numItems; item >= 1; item--) {
            try {
                var candidate = app.project.item(item);
                if (!rootItemIds[candidate.id] && candidate instanceof FolderItem &&
                        candidate.name === "Solids" && candidate.numItems === 0) {
                    candidate.remove();
                }
            } catch (solidsError) {}
        }
        try { if (originalActiveItem) originalActiveItem.openInViewer(); } catch (activeError) {}
        app.endUndoGroup();
    }

    var summary = passed + " passed, " + failed + " failed" + (skipped ? ", " + skipped + " skipped" : "") +
        " (AE " + app.version + ")";
    var reportLines = [TEST_NAME, "Session: " + sessionId, summary, ""];
    if (failedFixtures.length > 0) {
        reportLines.push("Failed fixtures kept in the project folder " + FIXTURE_PREFIX + sessionId + ":");
        for (var f = 0; f < failedFixtures.length; f++) reportLines.push("- " + failedFixtures[f]);
        reportLines.push("");
    }
    reportLines.push("Results:");
    for (var r = 0; r < results.length; r++) reportLines.push(results[r]);
    reportLines.push("");
    reportLines.push("Manual checks: one-step Undo for each action, docked-panel layout, mouse-driven refresh.");

    var reportFile = new File(Folder.temp.fsName + "/ProxRig-SelfTest-" + sessionId + ".txt");
    try {
        reportFile.encoding = "UTF-8";
        reportFile.open("w");
        reportFile.write(reportLines.join("\n"));
        reportFile.close();
    } catch (reportError) {}

    if (unattended) {
        var skipLines = [];
        for (var s = 0; s < results.length; s++) if (results[s].indexOf("SKIP") === 0) skipLines.push(results[s]);
        selftest.report(failed === 0, summary, failureLines.concat(skipLines));
    } else {
        alert(TEST_NAME + "\n\n" + summary + "\n\n" +
            (failedFixtures.length > 0 ? "Failed fixtures were kept.\n\n" : "") +
            "Report: " + reportFile.fsName);
    }

})(this);
