//@target aftereffects

/*
 * Comprehensive ProxRig v9 in-app self-test.
 *
 * Run from File > Scripts > Run Script File. Passing fixtures are removed.
 * Failed fixtures remain inside one clearly named project folder.
 */

(function proxRigSelfTest() {
    var TEST_NAME = "ProxRig Self-Test v9";
    var FIXTURE_PREFIX = "__ProxRig_SelfTest_";
    var EXPECTED_TESTS = 35;
    var sessionId = "prst_" + new Date().getTime();
    var testFolder = null;
    var currentFixture = null;
    var currentFixtureName = "";
    var api = null;
    var passed = 0;
    var failed = 0;
    var testsRun = 0;
    var results = [];
    var failedFixtures = [];
    var originalActiveItem = app.project ? app.project.activeItem : null;

    function errorText(error) {
        var text = error ? error.toString() : "Unknown error";
        if (error && error.line !== undefined) text += " (line " + error.line + ")";
        return text;
    }

    function twoDigits(value) {
        return value < 10 ? "0" + value : String(value);
    }

    function assertTrue(condition, message) {
        if (!condition) throw new Error(message || "Assertion failed.");
    }

    function assertNear(actual, expected, epsilon, message) {
        var tolerance = epsilon === undefined ? 0.05 : epsilon;
        var actualArray = actual !== null && actual !== undefined && typeof actual.length === "number";
        var expectedArray = expected !== null && expected !== undefined && typeof expected.length === "number";
        if (actualArray || expectedArray) {
            assertTrue(actualArray && expectedArray && actual.length >= expected.length,
                message + " (dimension mismatch)");
            for (var i = 0; i < expected.length; i++) {
                if (Math.abs(actual[i] - expected[i]) > tolerance) {
                    throw new Error(message + " (component " + i + ": expected " +
                        expected[i] + ", got " + actual[i] + ")");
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

    function makeFixture(name) {
        currentFixtureName = FIXTURE_PREFIX + sessionId + "_" + name;
        currentFixture = testFolder.items.addComp(currentFixtureName, 960, 540, 1, 8, 25);
        currentFixture.workAreaStart = 0;
        currentFixture.workAreaDuration = 2;
        return currentFixture;
    }

    function test(name, callback) {
        testsRun++;
        var id = "P" + twoDigits(testsRun);
        currentFixture = null;
        currentFixtureName = "";
        try {
            callback();
            passed++;
            results.push("PASS " + id + " - " + name);
            if (currentFixture) {
                try { currentFixture.remove(); } catch (cleanupError) {}
            }
        } catch (error) {
            failed++;
            results.push("FAIL " + id + " - " + name + ": " + errorText(error));
            if (currentFixture) failedFixtures.push(currentFixtureName);
        }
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

    function bakeRig(comp, id) {
        var times = api.workAreaTimes(comp);
        var plans = api.bakePlansForRig(comp, id, times);
        var members = api.findRigMembers(comp, id);
        var keys = 0;
        api.withLayersUnlocked(members, function () {
            keys = api.bakePlans(plans);
            api.removeRig(comp, id);
        });
        return {keys: keys, samples: times.length, plans: plans.length};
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

        test("Create makes one empty source-free guide named ProxRig", function () {
            var comp = makeFixture("Guide");
            var projectItems = app.project.numItems;
            var rig = api.createRig(comp,
                [addLayer(comp, "Driver", [300, 200], false)],
                [addLayer(comp, "Target", [100, 200], false)], ["scale"]);
            assertTrue(rig.controller instanceof ShapeLayer, "Guide is not a Shape layer.");
            assertTrue(rig.controller.name === "ProxRig", "Guide name is wrong.");
            assertTrue(rig.controller.guideLayer, "Guide Layer is disabled.");
            assertTrue(rig.controller.property("ADBE Root Vectors Group").numProperties === 0,
                "Guide contains visible shapes.");
            assertTrue(app.project.numItems === projectItems, "Create added a Project panel source item.");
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

        test("Create writes exact v9 ownership", function () {
            var comp = makeFixture("Ownership");
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = api.createRig(comp, [addLayer(comp, "Driver", [300, 200], false)], [target], ["scale"]);
            assertTrue(api.layerRigId(rig.controller) === rig.id, "Guide id is missing.");
            assertTrue(api.layerRigId(target) === rig.id, "Target id is missing.");
            assertTrue(scale(target).expression.indexOf("// ProxRig:v9:" + rig.id + ":scale") === 0,
                "Expression ownership header is not exact.");
            assertTrue(api.expressionIsOurs(scale(target)), "Current expression was not recognized.");
        });

        test("Create preserves user comments", function () {
            var comp = makeFixture("Comments");
            var target = addLayer(comp, "Target", [100, 200], false);
            target.comment = "Important user note";
            var rig = api.createRig(comp, [addLayer(comp, "Driver", [300, 200], false)], [target], ["scale"]);
            assertTrue(target.comment.indexOf("Important user note") >= 0, "Create removed the user comment.");
            api.removeRig(comp, rig.id);
            assertTrue(target.comment === "Important user note", "Remove did not restore the user comment.");
        });

        test("Target receives one collision-safe ProxRig connection", function () {
            var comp = makeFixture("Target_Link");
            var target = addLayer(comp, "Target", [100, 200], false);
            var userEffect = target.property("ADBE Effect Parade").addProperty("ADBE Slider Control");
            userEffect.name = "ProxRig";
            userEffect.property(1).setValue(37);
            var rig = api.createRig(comp, [addLayer(comp, "Driver", [300, 200], false)], [target], ["scale"]);
            var data = api.parseRigLine(target.comment);
            assertTrue(data.link === "ProxRig 2", "Owned connection did not avoid the user effect.");
            assertTrue(api.findEffect(target, "ProxRig 2", "ADBE Layer Control") !== null,
                "Owned connection is missing.");
            assertNear(api.findEffect(target, "ProxRig", "ADBE Slider Control").property(1).value,
                37, 0.001, "User effect changed.");
            assertTrue(api.rigStructureIsComplete(comp, rig.id), "New reaction is not complete.");
        });

        test("Guide controls are exact and ordered", function () {
            var comp = makeFixture("Controls");
            var rig = api.createRig(comp,
                [addLayer(comp, "Driver A", [300, 200], false), addLayer(comp, "Driver B", [500, 200], false)],
                [addLayer(comp, "Target", [100, 200], false)],
                ["position", "scale", "rotation", "opacity"]);
            var effects = rig.controller.property("ADBE Effect Parade");
            var expected = ["Range", "Move", "Scale", "Rotate", "Opacity", "Driver 1", "Driver 2"];
            assertTrue(effects.numProperties === expected.length, "Guide has extra or missing controls.");
            for (var i = 0; i < expected.length; i++) {
                assertTrue(effects.property(i + 1).name === expected[i], "Guide control order is wrong at " + (i + 1) + ".");
            }
        });

        test("All four reactions evaluate safely", function () {
            var comp = makeFixture("All_Reactions");
            var target = addLayer(comp, "Target", [100, 200], false);
            rotation(target).setValue(20);
            api.createRig(comp, [addLayer(comp, "Driver", [100, 200], false)], [target],
                ["position", "scale", "rotation", "opacity"]);
            assertTrue(position(target).expressionError === "" && scale(target).expressionError === "" &&
                rotation(target).expressionError === "" && opacity(target).expressionError === "",
                "A reaction expression has an error.");
            assertTrue(evaluated(scale(target), 0)[0] > 125, "Scale did not react.");
            assertTrue(evaluated(rotation(target), 0) > 34, "Rotate did not add to the base value.");
            assertTrue(evaluated(opacity(target), 0) < 55, "Opacity did not react.");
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

        test("Move supports negative values", function () {
            var comp = makeFixture("Move_Negative");
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = api.createRig(comp, [addLayer(comp, "Driver", [200, 200], false)], [target], ["position"]);
            effect(rig.controller, "Move").property(1).setValue(-50);
            assertTrue(evaluated(position(target), 0)[0] < 100, "Negative Move did not push away.");
        });

        test("Nearest driver wins with fixed ease-out falloff", function () {
            var comp = makeFixture("Nearest");
            var target = addLayer(comp, "Target", [400, 200], false);
            var rig = api.createRig(comp,
                [addLayer(comp, "Far", [0, 200], false), addLayer(comp, "Near", [500, 200], false)],
                [target], ["position"]);
            effect(rig.controller, "Range").property(1).setValue(200);
            assertNear(evaluated(position(target), 0), [437.5, 200], 0.2,
                "Nearest-driver direction or ease-out midpoint falloff is wrong.");
        });

        test("2D drivers and targets use visible bounds centers", function () {
            var comp = makeFixture("Bounds_2D");
            var driver = addBox(comp, "Driver", [200, 200], [100, 100], [0, 100]);
            var target = addBox(comp, "Target", [100, 200], [100, 100], [80, 0]);
            api.createRig(comp, [driver], [target], ["position", "scale"]);
            assertTrue(api.parseRigLine(target.comment).offset.indexOf("80") >= 0,
                "2D target visible-center offset was not stored.");
            assertTrue(evaluated(position(target), 0)[1] > 200, "2D driver visible center was ignored.");
        });

        test("3D drivers and targets use anchor-based distance", function () {
            var comp = makeFixture("Anchor_3D");
            var target = addLayer(comp, "Target", [100, 200, 50], true);
            api.createRig(comp, [addLayer(comp, "Driver", [200, 200, 100], true)], [target], ["position", "scale"]);
            assertTrue(api.parseRigLine(target.comment).offset === "0,0,0", "3D target stored a bounds offset.");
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
            assertTrue(b.length === 3 && isFinite(b[0]) && isFinite(b[1]) && isFinite(b[2]),
                "Parented 3D Move is not finite.");
        });

        test("Camera and light drivers are rejected atomically", function () {
            var comp = makeFixture("Invalid_Drivers");
            var target = addLayer(comp, "Target", [100, 200], false);
            var before = comp.numLayers;
            assertThrows(function () {
                api.createRig(comp, [comp.layers.addCamera("Camera", [480, 270])], [target], ["scale"]);
            }, "Camera driver was accepted.");
            var cameraAddedCount = comp.numLayers;
            assertThrows(function () {
                api.createRig(comp, [comp.layers.addLight("Light", [480, 270])], [target], ["scale"]);
            }, "Light driver was accepted.");
            assertTrue(scale(target).expression === "", "Invalid driver rejection changed the target.");
            assertTrue(before + 1 === cameraAddedCount, "Camera fixture setup is inconsistent.");
        });

        test("Camera and light targets are rejected atomically", function () {
            var comp = makeFixture("Invalid_Targets");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var camera = comp.layers.addCamera("Camera", [480, 270]);
            var light = comp.layers.addLight("Light", [480, 270]);
            var before = comp.numLayers;
            assertThrows(function () { api.createRig(comp, [driver], [camera], ["scale"]); }, "Camera target was accepted.");
            assertThrows(function () { api.createRig(comp, [driver], [light], ["scale"]); }, "Light target was accepted.");
            assertTrue(comp.numLayers === before, "Invalid target rejection added a guide.");
        });

        test("Separated Move and zero-scale parents are rejected", function () {
            var comp = makeFixture("Move_Guards");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var separated = addLayer(comp, "Separated", [100, 200], false);
            position(separated).dimensionsSeparated = true;
            assertThrows(function () { api.createRig(comp, [driver], [separated], ["position"]); },
                "Separated Move was accepted.");
            var parent = addLayer(comp, "Zero Parent", [0, 0], false);
            scale(parent).setValue([0, 100]);
            var child = addLayer(comp, "Child", [0, 0], false);
            child.parent = parent;
            assertThrows(function () { api.createRig(comp, [driver], [child], ["position"]); },
                "Zero-scale parent was accepted.");
        });

        test("Foreign expressions make Create atomic", function () {
            var comp = makeFixture("Foreign_Expression");
            var first = addLayer(comp, "First", [100, 200], false);
            var second = addLayer(comp, "Second", [200, 200], false);
            scale(second).expression = "value * 2;";
            var before = comp.numLayers;
            assertThrows(function () {
                api.createRig(comp, [addLayer(comp, "Driver", [300, 200], false)], [first, second], ["scale"]);
            }, "Foreign expression was overwritten.");
            assertTrue(scale(first).expression === "" && scale(second).expression === "value * 2;",
                "Failed Create changed expressions.");
            assertTrue(comp.numLayers === before + 1, "Failed Create added a guide.");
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
                "Direct replacement was not recognized by Update.");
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

        test("Update adds and removes only selected reactions", function () {
            var comp = makeFixture("Update_Reactions");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = api.createRig(comp, [driver], [target], ["scale"]);
            api.updateRig(comp, rig.id, [driver], ["position", "opacity"]);
            assertTrue(scale(target).expression === "", "Update left removed Scale live.");
            assertTrue(position(target).expression !== "" && opacity(target).expression !== "",
                "Update did not add enabled reactions.");
            assertTrue(effect(rig.controller, "Scale") === null && effect(rig.controller, "Move") !== null,
                "Update did not reconcile amount controls.");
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

        test("Duplicate Driver controls make Update atomic", function () {
            var comp = makeFixture("Duplicate_Driver");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = api.createRig(comp, [driver], [target], ["scale"]);
            var duplicate = rig.controller.property("ADBE Effect Parade").addProperty("ADBE Layer Control");
            duplicate.name = "Driver 1";
            duplicate.property(1).setValue(driver.index);
            var expression = scale(target).expression;
            assertThrows(function () { api.updateRig(comp, rig.id, [driver], ["rotation"]); },
                "Duplicate Driver control was accepted.");
            assertTrue(scale(target).expression === expression && rotation(target).expression === "",
                "Rejected Update changed target expressions.");
        });

        test("Changed target connections make Update atomic", function () {
            var comp = makeFixture("Changed_Link");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            var other = addLayer(comp, "Other", [500, 200], false);
            var rig = api.createRig(comp, [driver], [target], ["scale"]);
            var data = api.parseRigLine(target.comment);
            api.findEffect(target, data.link, "ADBE Layer Control").property(1).setValue(other.index);
            var expression = scale(target).expression;
            assertThrows(function () { api.updateRig(comp, rig.id, [driver], ["rotation"]); },
                "Changed target connection was overwritten.");
            assertTrue(scale(target).expression === expression && rotation(target).expression === "",
                "Rejected Update changed reactions.");
            var effects = rig.controller.property("ADBE Effect Parade");
            assertTrue(effects.numProperties === 3 && effects.property(1).name === "Range" &&
                effects.property(2).name === "Scale" && effects.property(3).name === "Driver 1",
                "Rejected Update did not restore guide controls exactly.");
            assertTrue(!api.rigStructureIsComplete(comp, rig.id), "Changed link was treated as complete.");
        });

        test("Remove deletes exact v9 resources only", function () {
            var comp = makeFixture("Remove");
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = api.createRig(comp, [addLayer(comp, "Driver", [300, 200], false)], [target], ["scale", "opacity"]);
            var result = api.removeRig(comp, rig.id);
            assertTrue(result.expressions === 2 && result.layers === 1, "Remove counts are wrong.");
            assertTrue(scale(target).expression === "" && opacity(target).expression === "", "Owned expressions remain.");
            assertTrue(api.parseRigLine(target.comment) === null, "Target metadata remains.");
            assertTrue(target.property("ADBE Effect Parade").numProperties === 0, "Owned target link remains.");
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

        test("Remove preserves user content added to the guide", function () {
            var comp = makeFixture("Remove_User_Guide");
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = api.createRig(comp, [addLayer(comp, "Driver", [300, 200], false)], [target], ["scale"]);
            var userEffect = rig.controller.property("ADBE Effect Parade").addProperty("ADBE Slider Control");
            userEffect.name = "User control";
            userEffect.property(1).setValue(31);
            api.removeRig(comp, rig.id);
            assertTrue(rig.controller.containingComp === comp, "Remove deleted the edited guide.");
            assertTrue(api.parseRigLine(rig.controller.comment) === null, "Detached guide still has ownership metadata.");
            assertNear(effect(rig.controller, "User control").property(1).value, 31, 0.001,
                "Remove changed guide user content.");
        });

        test("Remove preserves a redirected target connection", function () {
            var comp = makeFixture("Remove_Redirected_Link");
            var target = addLayer(comp, "Target", [100, 200], false);
            var other = addLayer(comp, "Other", [500, 200], false);
            var rig = api.createRig(comp, [addLayer(comp, "Driver", [300, 200], false)], [target], ["scale"]);
            var data = api.parseRigLine(target.comment);
            var link = api.findEffect(target, data.link, "ADBE Layer Control");
            link.property(1).setValue(other.index);
            var result = api.removeRig(comp, rig.id);
            assertTrue(result.linksKept === 1, "Redirected connection was not reported.");
            assertTrue(api.findEffect(target, data.link, "ADBE Layer Control") !== null,
                "Redirected connection was deleted.");
        });

        test("Old reactions are detected and refused", function () {
            var comp = makeFixture("Old_Refusal");
            var target = addLayer(comp, "Old Target", [100, 200], false);
            scale(target).expression = "// ProxRig:v8:old:scale\nvalue;";
            target.comment = "ProxRig:v8;id=old;role=target;";
            assertTrue(api.selectionContext(comp, [target]).mode === "old", "Old ProxRig was not detected.");
            assertTrue(!api.expressionIsOurs(scale(target)), "Old expression was claimed as v9.");
            assertThrows(function () {
                api.createRig(comp, [addLayer(comp, "Driver", [300, 200], false)], [target], ["scale"]);
            }, "Create overwrote an old reaction.");
            assertTrue(scale(target).expression.indexOf("// ProxRig:v8:") === 0, "Old expression changed.");
        });

        test("Mixed v9 reactions are rejected by selection context", function () {
            var comp = makeFixture("Mixed");
            var firstTarget = addLayer(comp, "First", [100, 200], false);
            var secondTarget = addLayer(comp, "Second", [500, 200], false);
            api.createRig(comp, [addLayer(comp, "Driver A", [200, 200], false)], [firstTarget], ["scale"]);
            api.createRig(comp, [addLayer(comp, "Driver B", [400, 200], false)], [secondTarget], ["scale"]);
            assertTrue(api.selectionContext(comp, [firstTarget, secondTarget]).mode === "mixed",
                "Mixed instances were treated as one reaction.");
        });

        test("Static Bake writes one value", function () {
            var comp = makeFixture("Bake_Static");
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = api.createRig(comp, [addLayer(comp, "Driver", [100, 200], false)], [target], ["scale"]);
            var bakedValue = evaluated(scale(target), 0);
            var result = bakeRig(comp, rig.id);
            assertTrue(result.keys === 0 && scale(target).numKeys === 0, "Static Bake wrote keyframes.");
            assertTrue(scale(target).expression === "", "Static Bake left a live expression.");
            assertNear(scale(target).value, bakedValue, 0.01, "Static Bake changed the result.");
        });

        test("Animated Bake reduces frame samples", function () {
            var comp = makeFixture("Bake_Animated");
            var driver = addLayer(comp, "Driver", [100, 200], false);
            position(driver).setValueAtTime(0, [100, 200]);
            position(driver).setValueAtTime(2, [700, 200]);
            var target = addLayer(comp, "Target", [300, 200], false);
            var rig = api.createRig(comp, [driver], [target], ["scale"]);
            var result = bakeRig(comp, rig.id);
            assertTrue(result.keys > 1, "Animated Bake wrote no animation.");
            assertTrue(result.keys < result.samples, "Animated Bake wrote every sampled frame.");
            assertTrue(scale(target).expression === "", "Animated Bake left an expression.");
        });

        test("Bake refuses user keys inside the work area", function () {
            var comp = makeFixture("Bake_Conflict");
            var target = addLayer(comp, "Target", [100, 200], false);
            scale(target).setValueAtTime(1, [110, 110]);
            var rig = api.createRig(comp, [addLayer(comp, "Driver", [100, 200], false)], [target], ["scale"]);
            assertThrows(function () { api.bakePlansForRig(comp, rig.id, api.workAreaTimes(comp)); },
                "Bake accepted a user key in the work area.");
            assertTrue(scale(target).expression !== "", "Rejected Bake removed the expression.");
        });

        test("Bake preserves keys outside both work-area boundaries", function () {
            var comp = makeFixture("Bake_Boundaries");
            comp.workAreaStart = 1;
            comp.workAreaDuration = 1;
            var target = addLayer(comp, "Target", [100, 200], false);
            scale(target).setValueAtTime(0, [90, 90]);
            scale(target).setValueAtTime(3, [120, 120]);
            var rig = api.createRig(comp, [addLayer(comp, "Driver", [100, 200], false)], [target], ["scale"]);
            bakeRig(comp, rig.id);
            assertTrue(keyTimeExists(scale(target), 0), "Earlier user key was removed.");
            assertTrue(keyTimeExists(scale(target), 3), "Later user key was removed.");
        });

        test("Damaged and duplicate guides are never treated as complete", function () {
            var comp = makeFixture("Damaged");
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = api.createRig(comp, [addLayer(comp, "Driver", [300, 200], false)], [target], ["scale"]);
            var duplicate = rig.controller.duplicate();
            assertTrue(!api.rigStructureIsComplete(comp, rig.id), "Duplicate guides were treated as complete.");
            var result = api.removeRig(comp, rig.id);
            assertTrue(result.controlsKept === 2, "Ambiguous guides were not detached safely.");
            assertTrue(duplicate.containingComp === comp, "Duplicate guide was deleted.");
        });

        test("Two rapid creates receive distinct ids", function () {
            var comp = makeFixture("Unique_Ids");
            var first = api.createRig(comp,
                [addLayer(comp, "Driver A", [200, 200], false)],
                [addLayer(comp, "Target A", [100, 200], false)], ["scale"]);
            var second = api.createRig(comp,
                [addLayer(comp, "Driver B", [400, 200], false)],
                [addLayer(comp, "Target B", [500, 200], false)], ["scale"]);
            assertTrue(first.id !== second.id, "Two instances received the same id.");
        });

        if (testsRun !== EXPECTED_TESTS) {
            failed++;
            results.push("FAIL META - Expected " + EXPECTED_TESTS + " tests but ran " + testsRun + ".");
        }
    } catch (fatalError) {
        failed++;
        results.push("FAIL FATAL - " + errorText(fatalError));
    } finally {
        try { delete $.global.__PROXRIG_TEST_MODE__; } catch (modeError) {}
        try { delete $.global.__PROXRIG_TEST_API__; } catch (apiError) {}
        try {
            if (testFolder && failedFixtures.length === 0 && testFolder.numItems === 0) testFolder.remove();
        } catch (folderError) {}
        try { if (originalActiveItem) originalActiveItem.openInViewer(); } catch (activeError) {}
        app.endUndoGroup();
    }

    var reportLines = [];
    reportLines.push(TEST_NAME);
    reportLines.push("Session: " + sessionId);
    reportLines.push("After Effects: " + app.version);
    reportLines.push("Passed: " + passed);
    reportLines.push("Failed: " + failed);
    reportLines.push("");
    if (failedFixtures.length > 0) {
        reportLines.push("Failed fixtures preserved in project folder:");
        for (var f = 0; f < failedFixtures.length; f++) reportLines.push("- " + failedFixtures[f]);
        reportLines.push("");
    }
    reportLines.push("Results:");
    for (var r = 0; r < results.length; r++) reportLines.push(results[r]);
    reportLines.push("");
    reportLines.push("Manual checks still required:");
    reportLines.push("- Docked and floating panel layout at narrow, short, and wide sizes");
    reportLines.push("- Mouse selection refresh and compact status wording");
    reportLines.push("- One-step Undo for Create, Update, Bake, and immediate Remove");
    reportLines.push("- Save/reopen and precomp retiming after Bake");

    var reportFile = new File(Folder.temp.fsName + "/ProxRig-SelfTest-" + sessionId + ".txt");
    try {
        reportFile.encoding = "UTF-8";
        reportFile.open("w");
        reportFile.write(reportLines.join("\n"));
        reportFile.close();
    } catch (reportError) {}

    alert(
        TEST_NAME + "\n\n" +
        passed + " passed\n" +
        failed + " failed\n\n" +
        (failedFixtures.length > 0 ? "Failed fixtures were preserved.\n\n" : "") +
        "Report: " + reportFile.fsName
    );

})(this);
