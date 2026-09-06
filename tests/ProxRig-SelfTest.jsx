//@target aftereffects

/*
 * Comprehensive ProxRig v8 in-app self-test.
 *
 * Run from File > Scripts > Run Script File. Passing fixtures are removed.
 * Failed fixtures remain inside one clearly named project folder.
 */

(function proxRigSelfTest() {
    var TEST_NAME = "ProxRig Self-Test v8";
    var FIXTURE_PREFIX = "__ProxRig_SelfTest_";
    var EXPECTED_TESTS = 79;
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

    function clearSelection(comp) {
        for (var i = 1; i <= comp.numLayers; i++) comp.layer(i).selected = false;
    }

    function selectLayers(comp, layers) {
        clearSelection(comp);
        for (var i = 0; i < layers.length; i++) layers[i].selected = true;
    }

    function create(comp, drivers, targets, ids) {
        return api.createRig(comp, drivers, targets, ids);
    }

    function effect(layer, name) {
        return api.findEffect(layer, name, null);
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
        return { keys: keys, samples: times.length, plans: plans.length };
    }

    function countProjectItems() {
        return app.project.numItems;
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

        test("Create makes one source-free Guide Shape layer", function () {
            var comp = makeFixture("Create_Guide");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            var before = countProjectItems();
            var rig = create(comp, [driver], [target], ["scale"]);
            assertTrue(rig.controller instanceof ShapeLayer, "Guide is not a Shape layer.");
            assertTrue(rig.controller.guideLayer, "Guide Layer is not enabled.");
            assertTrue(countProjectItems() === before, "Create added a Project panel item.");
        });

        test("Create writes immutable controller and target ownership", function () {
            var comp = makeFixture("Create_Ownership");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = create(comp, [driver], [target], ["scale"]);
            assertTrue(api.layerRigId(rig.controller) === rig.id, "Controller id is missing.");
            assertTrue(api.layerRigId(target) === rig.id, "Target id is missing.");
            assertTrue(api.parseRigLine(rig.controller.comment).role === "controller", "Controller role is wrong.");
            assertTrue(api.parseRigLine(target.comment).role === "target", "Target role is wrong.");
        });

        test("Create preserves user comments", function () {
            var comp = makeFixture("Create_Comment");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            target.comment = "Important user note";
            create(comp, [driver], [target], ["scale"]);
            assertTrue(target.comment.indexOf("Important user note") >= 0, "User comment was removed.");
        });

        test("Driver identity is owned and Remove restores its comment", function () {
            var comp = makeFixture("Driver_Identity");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            driver.comment = "Driver note";
            var rig = create(comp, [driver], [target], ["scale"]);
            var identity = api.parseDriverIdentity(driver.comment, rig.id);
            assertTrue(identity !== null, "Driver identity metadata is missing.");
            assertTrue(api.findEffect(driver, identity.effect, "ADBE Slider Control") !== null,
                "Driver identity control is missing.");
            api.removeRig(comp, rig.id);
            assertTrue(driver.comment === "Driver note", "Remove did not restore the driver comment.");
            assertTrue(api.findEffect(driver, identity.effect, "ADBE Slider Control") === null,
                "Remove left the driver identity control.");
        });

        test("Remove preserves a user-modified driver identity control", function () {
            var comp = makeFixture("Modified_Driver_Identity");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            driver.comment = "Driver note";
            var rig = create(comp, [driver], [target], ["scale"]);
            var identity = api.parseDriverIdentity(driver.comment, rig.id);
            var identityEffect = api.findEffect(
                driver,
                identity.effect,
                "ADBE Slider Control"
            );
            identityEffect.property(1).expression = "value + 1;";
            api.removeRig(comp, rig.id);
            assertTrue(api.parseDriverIdentity(driver.comment, rig.id) === null,
                "Remove left driver ownership metadata.");
            assertTrue(driver.comment === "Driver note",
                "Remove changed the user's driver comment.");
            assertTrue(api.findEffect(
                driver,
                identity.effect,
                "ADBE Slider Control"
            ) !== null, "Remove deleted a user-modified identity control.");
        });

        test("One driver can safely belong to two reactions", function () {
            var comp = makeFixture("Shared_Driver_Identity");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var first = create(comp, [driver], [addLayer(comp, "First", [100, 200], false)], ["scale"]);
            var second = create(comp, [driver], [addLayer(comp, "Second", [500, 200], false)], ["scale"]);
            var firstIdentity = api.parseDriverIdentity(driver.comment, first.id);
            var secondIdentity = api.parseDriverIdentity(driver.comment, second.id);
            assertTrue(firstIdentity && secondIdentity && firstIdentity.effect !== secondIdentity.effect,
                "Shared driver identities are not isolated.");
            api.removeRig(comp, first.id);
            assertTrue(api.parseDriverIdentity(driver.comment, first.id) === null,
                "Removed driver identity remains.");
            assertTrue(api.parseDriverIdentity(driver.comment, second.id) !== null,
                "Other driver identity was removed.");
        });

        test("Create adds only one owned target connection", function () {
            var comp = makeFixture("Create_Link");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = create(comp, [driver], [target], ["scale"]);
            var data = api.parseRigLine(target.comment);
            var link = api.findEffect(target, data.link, "ADBE Layer Control");
            assertTrue(link !== null, "Target connection is missing.");
            var linked = link.property(1).value;
            assertTrue((linked && linked.index === rig.controller.index) || linked === rig.controller.index,
                "Target connection points elsewhere.");
        });

        test("Guide receives readable default controls", function () {
            var comp = makeFixture("Create_Controls");
            var rig = create(comp,
                [addLayer(comp, "Driver", [300, 200], false)],
                [addLayer(comp, "Target", [100, 200], false)],
                ["position", "scale", "rotation", "opacity"]);
            assertNear(effect(rig.controller, "Range").property(1).value, 500, 0.001, "Range default is wrong.");
            assertNear(effect(rig.controller, "Pull distance").property(1).value, 50, 0.001, "Position amount is wrong.");
            assertNear(effect(rig.controller, "Scale amount").property(1).value, 30, 0.001, "Scale amount is wrong.");
            assertNear(effect(rig.controller, "Rotation amount").property(1).value, 15, 0.001, "Rotation amount is wrong.");
            assertNear(effect(rig.controller, "Opacity amount").property(1).value, -50, 0.001, "Opacity amount is wrong.");
        });

        test("Response receives two editable keys at the playhead", function () {
            var comp = makeFixture("Response_Keys");
            comp.time = 1.25;
            var expectedStart = comp.time;
            var rig = create(comp,
                [addLayer(comp, "Driver", [300, 200], false)],
                [addLayer(comp, "Target", [100, 200], false)],
                ["scale"]);
            var response = effect(rig.controller, "Response").property(1);
            assertTrue(response.numKeys === 2, "Response does not have two keys.");
            assertNear(response.keyTime(1), expectedStart, 0.0001, "First Response key is not at the playhead.");
            assertNear(response.keyTime(2), expectedStart + 1, 0.0001, "Response is not one second long.");
            assertNear(response.keyValue(1), 0, 0.001, "First Response value is wrong.");
            assertNear(response.keyValue(2), 100, 0.001, "Last Response value is wrong.");
        });

        test("Scale reacts when inside Range", function () {
            var comp = makeFixture("Scale_Near");
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = create(comp, [addLayer(comp, "Driver", [100, 200], false)], [target], ["scale"]);
            assertTrue(evaluated(scale(target), 0)[0] > 125, "Scale did not react nearby.");
            assertTrue(scale(target).expressionError === "", scale(target).expressionError);
            assertTrue(api.expressionOwnedBy(scale(target).expression, rig.id, "scale"), "Scale expression owner is wrong.");
        });

        test("Targets outside Range keep their base value", function () {
            var comp = makeFixture("Range_Outside");
            var target = addLayer(comp, "Target", [100, 200], false);
            create(comp, [addLayer(comp, "Driver", [900, 200], false)], [target], ["scale"]);
            assertNear(evaluated(scale(target), 0), [100, 100], 0.01, "Out-of-range Scale changed.");
        });

        test("Position pulls toward the nearest driver", function () {
            var comp = makeFixture("Position_Pull");
            var target = addLayer(comp, "Target", [100, 200], false);
            create(comp, [addLayer(comp, "Driver", [200, 200], false)], [target], ["position"]);
            assertTrue(evaluated(position(target), 0)[0] > 100, "Position did not move toward the driver.");
            assertTrue(position(target).expressionError === "", position(target).expressionError);
        });

        test("Negative Pull distance pushes away", function () {
            var comp = makeFixture("Position_Push");
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = create(comp, [addLayer(comp, "Driver", [200, 200], false)], [target], ["position"]);
            effect(rig.controller, "Pull distance").property(1).setValue(-50);
            assertTrue(evaluated(position(target), 0)[0] < 100, "Negative Pull distance did not push away.");
        });

        test("Rotation reacts without replacing its base value", function () {
            var comp = makeFixture("Rotation");
            var target = addLayer(comp, "Target", [100, 200], false);
            rotation(target).setValue(20);
            create(comp, [addLayer(comp, "Driver", [100, 200], false)], [target], ["rotation"]);
            assertTrue(evaluated(rotation(target), 0) > 34, "Rotation did not add to its base value.");
        });

        test("Opacity reacts and remains clamped", function () {
            var comp = makeFixture("Opacity");
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = create(comp, [addLayer(comp, "Driver", [100, 200], false)], [target], ["opacity"]);
            assertTrue(evaluated(opacity(target), 0) < 55, "Opacity did not react.");
            effect(rig.controller, "Opacity amount").property(1).setValue(1000000);
            assertNear(evaluated(opacity(target), 0), 100, 0.001, "Opacity exceeded 100.");
        });

        test("All four reactions can coexist", function () {
            var comp = makeFixture("All_Properties");
            var target = addLayer(comp, "Target", [100, 200], false);
            create(comp, [addLayer(comp, "Driver", [150, 200], false)], [target],
                ["position", "scale", "rotation", "opacity"]);
            assertTrue(position(target).expressionError === "", position(target).expressionError);
            assertTrue(scale(target).expressionError === "", scale(target).expressionError);
            assertTrue(rotation(target).expressionError === "", rotation(target).expressionError);
            assertTrue(opacity(target).expressionError === "", opacity(target).expressionError);
        });

        test("Multiple drivers use the nearest one only", function () {
            var comp = makeFixture("Nearest_Driver");
            var target = addLayer(comp, "Target", [400, 200], false);
            var far = addLayer(comp, "Far", [0, 200], false);
            var near = addLayer(comp, "Near", [500, 200], false);
            create(comp, [far, near], [target], ["position"]);
            assertTrue(evaluated(position(target), 0)[0] > 400, "The farther driver influenced direction.");
        });

        test("Driver visible bounds center is used", function () {
            var comp = makeFixture("Driver_Visual_Center");
            var target = addLayer(comp, "Target", [100, 200], false);
            var driver = addBox(comp, "Offset Driver", [200, 200], [100, 100], [0, 100]);
            create(comp, [driver], [target], ["position"]);
            assertTrue(evaluated(position(target), 0)[1] > 200, "Driver visible center did not affect direction.");
        });

        test("2D target visible center is stored without expression errors", function () {
            var comp = makeFixture("Target_Visual_Center");
            var target = addBox(comp, "Offset Target", [100, 200], [100, 100], [80, 0]);
            var rig = create(comp, [addLayer(comp, "Driver", [300, 200], false)], [target], ["position", "scale"]);
            var data = api.parseRigLine(target.comment);
            assertTrue(data.offset && data.offset.indexOf("80") >= 0, "Visible-center offset was not stored.");
            assertTrue(position(target).expressionError === "", position(target).expressionError);
            assertTrue(scale(target).expressionError === "", scale(target).expressionError);
            assertTrue(rig.controller !== null, "Guide is missing.");
        });

        test("3D targets deliberately use anchor-based distance", function () {
            var comp = makeFixture("Target_3D");
            var target = addLayer(comp, "3D Target", [100, 200, 50], true);
            var rig = create(comp, [addLayer(comp, "3D Driver", [200, 200, 50], true)], [target], ["position", "scale"]);
            var data = api.parseRigLine(target.comment);
            assertTrue(data.offset === "0,0,0", "3D target stored a visible-center offset.");
            assertTrue(position(target).expressionError === "", position(target).expressionError);
            assertTrue(evaluated(position(target), 0).length === 3, "3D Position lost its Z component.");
            assertTrue(rig.controller !== null, "3D rig was not created.");
        });

        test("2D parent rotation and non-uniform Scale stay finite", function () {
            var comp = makeFixture("Parented_2D");
            var parent = addLayer(comp, "Parent", [400, 250], false);
            rotation(parent).setValue(35);
            scale(parent).setValue([160, 65]);
            var target = addLayer(comp, "Target", [0, 0], false);
            target.parent = parent;
            position(target).setValue([0, 0]);
            create(comp, [addLayer(comp, "Driver", [600, 250], false)], [target], ["position", "scale"]);
            var value = evaluated(position(target), 0);
            assertTrue(isFinite(value[0]) && isFinite(value[1]), "Parented 2D Position is not finite.");
            assertTrue(position(target).expressionError === "", position(target).expressionError);
        });

        test("3D parent transforms stay finite", function () {
            var comp = makeFixture("Parented_3D");
            var parent = addLayer(comp, "3D Parent", [400, 250, 20], true);
            transform(parent, "ADBE Orientation").setValue([15, 25, 5]);
            scale(parent).setValue([140, 70, 120]);
            var target = addLayer(comp, "3D Target", [0, 0, 0], true);
            target.parent = parent;
            position(target).setValue([0, 0, 0]);
            create(comp, [addLayer(comp, "Driver", [600, 250, 100], true)], [target], ["position"]);
            var value = evaluated(position(target), 0);
            assertTrue(value.length === 3 && isFinite(value[0]) && isFinite(value[1]) && isFinite(value[2]),
                "Parented 3D Position is not finite.");
        });

        test("Duplicate layer names remain unambiguous", function () {
            var comp = makeFixture("Duplicate_Names");
            var firstDriver = addLayer(comp, "Same", [100, 100], false);
            var secondDriver = addLayer(comp, "Same", [300, 100], false);
            var target = addLayer(comp, "Same", [250, 100], false);
            var rig = create(comp, [firstDriver, secondDriver], [target], ["position"]);
            assertTrue(position(target).expression.indexOf('thisComp.layer("Same")') < 0,
                "Expression contains an ambiguous name lookup.");
            assertTrue(api.controllerDrivers(rig.controller, comp).length === 2, "Driver links were not preserved.");
        });

        test("A camera driver is rejected before mutation", function () {
            var comp = makeFixture("Camera_Driver");
            var camera = comp.layers.addCamera("Camera Driver", [480, 270]);
            var target = addLayer(comp, "Target", [400, 270], false);
            var before = comp.numLayers;
            assertThrows(function () { create(comp, [camera], [target], ["scale"]); },
                "Camera driver was accepted.");
            assertTrue(comp.numLayers === before && scale(target).expression === "",
                "Camera rejection mutated the composition.");
        });

        test("A light driver is rejected before mutation", function () {
            var comp = makeFixture("Light_Driver");
            var light = comp.layers.addLight("Light Driver", [480, 270]);
            var target = addLayer(comp, "Target", [400, 270], false);
            var before = comp.numLayers;
            assertThrows(function () { create(comp, [light], [target], ["scale"]); },
                "Light driver was accepted.");
            assertTrue(comp.numLayers === before && scale(target).expression === "",
                "Light rejection mutated the composition.");
        });

        test("A camera target is rejected atomically", function () {
            var comp = makeFixture("Camera_Target");
            var camera = comp.layers.addCamera("Camera Target", [480, 270]);
            var before = comp.numLayers;
            assertThrows(function () {
                create(comp, [addLayer(comp, "Driver", [100, 100], false)], [camera], ["position"]);
            }, "Camera target was accepted.");
            assertTrue(comp.numLayers === before + 1, "Camera rejection left a guide behind.");
        });

        test("A light target is rejected atomically", function () {
            var comp = makeFixture("Light_Target");
            var light = comp.layers.addLight("Light Target", [480, 270]);
            var driver = addLayer(comp, "Driver", [100, 100], false);
            var before = comp.numLayers;
            assertThrows(function () { create(comp, [driver], [light], ["position"]); }, "Light target was accepted.");
            assertTrue(comp.numLayers === before, "Light rejection left a guide behind.");
        });

        test("A foreign expression is rejected without mutation", function () {
            var comp = makeFixture("Foreign_Expression");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            scale(target).expression = "value * 2;";
            var before = comp.numLayers;
            assertThrows(function () { create(comp, [driver], [target], ["scale"]); }, "Foreign expression was overwritten.");
            assertTrue(scale(target).expression === "value * 2;", "Foreign expression changed.");
            assertTrue(comp.numLayers === before, "Foreign-expression rejection left a guide.");
        });

        test("A locked target is rejected without mutation", function () {
            var comp = makeFixture("Locked_Target");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            target.locked = true;
            var before = comp.numLayers;
            assertThrows(function () { create(comp, [driver], [target], ["scale"]); }, "Locked target was accepted.");
            assertTrue(comp.numLayers === before && target.locked, "Locked rejection mutated the comp.");
        });

        test("Create rejects empty drivers, targets, and reactions", function () {
            var comp = makeFixture("Empty_Inputs");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            var before = comp.numLayers;
            assertThrows(function () { create(comp, [], [target], ["scale"]); }, "Empty drivers were accepted.");
            assertThrows(function () { create(comp, [driver], [], ["scale"]); }, "Empty targets were accepted.");
            assertThrows(function () { create(comp, [driver], [target], []); }, "Empty reactions were accepted.");
            assertTrue(comp.numLayers === before, "Empty-input validation mutated the comp.");
        });

        test("A layer cannot be both driver and target", function () {
            var comp = makeFixture("Driver_Target");
            var layer = addLayer(comp, "Both", [100, 100], false);
            assertThrows(function () { create(comp, [layer], [layer], ["scale"]); }, "Driver-target overlap was accepted.");
            assertTrue(api.layerRigId(layer) === "", "Overlap rejection tagged the layer.");
        });

        test("A target cannot join a second ProxRig instance", function () {
            var comp = makeFixture("Second_Rig");
            var target = addLayer(comp, "Target", [100, 100], false);
            create(comp, [addLayer(comp, "Driver A", [200, 100], false)], [target], ["scale"]);
            var before = comp.numLayers;
            assertThrows(function () {
                create(comp, [addLayer(comp, "Driver B", [300, 100], false)], [target], ["rotation"]);
            }, "Managed target joined another instance.");
            assertTrue(comp.numLayers === before + 1, "Second-rig rejection left a guide.");
        });

        test("Separated Position dimensions are rejected", function () {
            var comp = makeFixture("Separated_Position");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            position(target).dimensionsSeparated = true;
            assertThrows(function () { create(comp, [driver], [target], ["position"]); }, "Separated Position was accepted.");
        });

        test("A zero-scale parent is rejected for Position", function () {
            var comp = makeFixture("Zero_Parent_Scale");
            var parent = addLayer(comp, "Parent", [300, 200], false);
            scale(parent).setValue([0, 100]);
            var target = addLayer(comp, "Target", [100, 200], false);
            target.parent = parent;
            assertThrows(function () {
                create(comp, [addLayer(comp, "Driver", [500, 200], false)], [target], ["position"]);
            }, "Zero-scale parent was accepted.");
        });

        test("A user effect named ProxRig Link is preserved", function () {
            var comp = makeFixture("Link_Collision");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            var userEffect = target.property("ADBE Effect Parade").addProperty("ADBE Slider Control");
            userEffect.name = "ProxRig Link";
            userEffect.property(1).setValue(42);
            create(comp, [driver], [target], ["scale"]);
            var data = api.parseRigLine(target.comment);
            assertTrue(data.link !== "ProxRig Link", "Owned connection reused the user effect name.");
            assertNear(api.findEffect(target, "ProxRig Link", "ADBE Slider Control").property(1).value,
                42, 0.001, "User effect changed.");
        });

        test("Update can add and remove reactions", function () {
            var comp = makeFixture("Update_Properties");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = create(comp, [driver], [target], ["scale"]);
            api.updateRig(comp, rig.id, [driver], ["position", "rotation"]);
            assertTrue(scale(target).expression === "", "Unchecked Scale was not removed.");
            assertTrue(api.expressionOwnedBy(position(target).expression, rig.id, "position"), "Position was not added.");
            assertTrue(api.expressionOwnedBy(rotation(target).expression, rig.id, "rotation"), "Rotation was not added.");
        });

        test("Update preserves Response keys exactly", function () {
            var comp = makeFixture("Update_Response");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = create(comp, [driver], [target], ["scale"]);
            var response = effect(rig.controller, "Response").property(1);
            response.setValueAtTime(0.5, 80);
            var times = [];
            var values = [];
            for (var i = 1; i <= response.numKeys; i++) {
                times.push(response.keyTime(i));
                values.push(response.keyValue(i));
            }
            api.updateRig(comp, rig.id, [driver], ["scale", "rotation"]);
            response = effect(rig.controller, "Response").property(1);
            assertTrue(response.numKeys === times.length, "Response key count changed.");
            for (i = 1; i <= response.numKeys; i++) {
                assertNear(response.keyTime(i), times[i - 1], 0.0001, "Response key time changed.");
                assertNear(response.keyValue(i), values[i - 1], 0.0001, "Response key value changed.");
            }
        });

        test("Update preserves Range and amount keyframes", function () {
            var comp = makeFixture("Update_Control_Keys");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = create(comp, [driver], [target], ["scale"]);
            var range = effect(rig.controller, "Range").property(1);
            var amount = effect(rig.controller, "Scale amount").property(1);
            range.setValueAtTime(0, 250);
            range.setValueAtTime(1, 800);
            amount.setValueAtTime(0, 10);
            amount.setValueAtTime(1, 60);
            api.updateRig(comp, rig.id, [driver], ["scale"]);
            assertTrue(range.numKeys === 2 && amount.numKeys === 2, "Control keyframes were removed.");
            assertNear(range.keyValue(2), 800, 0.001, "Range key value changed.");
            assertNear(amount.keyValue(2), 60, 0.001, "Amount key value changed.");
        });

        test("Update refuses duplicate Driver connections atomically", function () {
            var comp = makeFixture("Duplicate_Driver_Control");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = create(comp, [driver], [target], ["scale"]);
            var effects = rig.controller.property("ADBE Effect Parade");
            var duplicate = effects.addProperty("ADBE Layer Control");
            duplicate.name = "Driver 1";
            duplicate.property(1).setValue(driver.index);
            var originalExpression = scale(target).expression;
            assertThrows(function () {
                api.updateRig(comp, rig.id, [driver], ["scale", "rotation"]);
            }, "Duplicate Driver connections were accepted.");
            var matches = 0;
            for (var effectIndex = 1;
                    effectIndex <= effects.numProperties;
                    effectIndex++) {
                var candidate = effects.property(effectIndex);
                if (candidate.name === "Driver 1" &&
                        candidate.matchName === "ADBE Layer Control") {
                    matches++;
                }
            }
            assertTrue(matches === 2 &&
                scale(target).expression === originalExpression &&
                rotation(target).expression === "",
                "Rejected Update changed the duplicate-driver rig.");
        });

        test("Update refuses a changed target connection atomically", function () {
            var comp = makeFixture("Changed_Target_Connection");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = create(comp, [driver], [target], ["scale"]);
            var data = api.parseRigLine(target.comment);
            var targetLink = effect(target, data.link).property(1);
            var originalExpression = scale(target).expression;
            var originalComment = target.comment;
            targetLink.setValue(driver.index);
            assertThrows(function () {
                api.updateRig(comp, rig.id, [driver], ["scale", "rotation"]);
            }, "A changed target connection was overwritten.");
            assertTrue(targetLink.value === driver.index,
                "Rejected Update changed the target connection.");
            assertTrue(scale(target).expression === originalExpression &&
                rotation(target).expression === "" &&
                target.comment === originalComment,
                "Rejected Update changed the target rig.");
        });

        test("Update refuses duplicate target connections atomically", function () {
            var comp = makeFixture("Duplicate_Target_Connection");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = create(comp, [driver], [target], ["scale"]);
            var data = api.parseRigLine(target.comment);
            var effects = target.property("ADBE Effect Parade");
            var duplicate = effects.addProperty("ADBE Layer Control");
            duplicate.name = data.link;
            duplicate.property(1).setValue(rig.controller.index);
            var originalExpression = scale(target).expression;
            var originalComment = target.comment;
            assertThrows(function () {
                api.updateRig(comp, rig.id, [driver], ["scale"]);
            }, "Duplicate target connections were accepted.");
            var matches = 0;
            for (var effectIndex = 1;
                    effectIndex <= effects.numProperties;
                    effectIndex++) {
                var candidate = effects.property(effectIndex);
                if (candidate.name === data.link &&
                        candidate.matchName === "ADBE Layer Control") {
                    matches++;
                }
            }
            assertTrue(matches === 2 &&
                scale(target).expression === originalExpression &&
                target.comment === originalComment,
                "Rejected Update changed the duplicate target connection.");
        });

        test("Update refuses an incompatible guide control", function () {
            var comp = makeFixture("Guide_Control_Collision");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = create(comp, [driver], [target], ["scale"]);
            effect(rig.controller, "Range").remove();
            var userControl = rig.controller.property("ADBE Effect Parade")
                .addProperty("ADBE Checkbox Control");
            userControl.name = "Range";
            var originalExpression = scale(target).expression;
            assertThrows(function () {
                api.updateRig(comp, rig.id, [driver], ["scale"]);
            }, "An incompatible Range control was accepted.");
            userControl = effect(rig.controller, "Range");
            assertTrue(userControl &&
                userControl.matchName === "ADBE Checkbox Control",
                "The user's conflicting control changed.");
            assertTrue(scale(target).expression === originalExpression,
                "Rejected collision Update changed the target.");
        });

        test("Update can replace the complete driver set", function () {
            var comp = makeFixture("Update_Drivers");
            var first = addLayer(comp, "First", [0, 200], false);
            var second = addLayer(comp, "Second", [500, 200], false);
            var target = addLayer(comp, "Target", [400, 200], false);
            var rig = create(comp, [first], [target], ["position"]);
            assertTrue(evaluated(position(target), 0)[0] < 400, "First driver did not pull left.");
            api.updateRig(comp, rig.id, [second], ["position"]);
            assertTrue(evaluated(position(target), 0)[0] > 400, "Replacement driver did not pull right.");
            assertTrue(api.controllerDrivers(rig.controller, comp).length === 1, "Driver controls were not replaced.");
        });

        test("Renaming the guide does not orphan the rig", function () {
            var comp = makeFixture("Rename_Guide");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = create(comp, [driver], [target], ["scale"]);
            rig.controller.name = "My Guide";
            api.updateRig(comp, rig.id, [driver], ["scale", "rotation"]);
            assertTrue(api.findController(comp, rig.id).name === "My Guide", "Renamed guide was not found.");
            assertTrue(scale(target).expressionError === "", scale(target).expressionError);
        });

        test("A deleted guide leaves safe base values", function () {
            var comp = makeFixture("Deleted_Guide");
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = create(comp, [addLayer(comp, "Driver", [100, 200], false)], [target], ["scale"]);
            rig.controller.remove();
            assertNear(evaluated(scale(target), 0), [100, 100], 0.01, "Deleted guide did not use the base Scale.");
            assertTrue(scale(target).expressionError === "", scale(target).expressionError);
        });

        test("A deleted driver leaves safe base values", function () {
            var comp = makeFixture("Deleted_Driver");
            var driver = addLayer(comp, "Driver", [100, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            create(comp, [driver], [target], ["scale"]);
            driver.remove();
            assertNear(evaluated(scale(target), 0), [100, 100], 0.01, "Deleted driver did not use the base Scale.");
            assertTrue(scale(target).expressionError === "", scale(target).expressionError);
        });

        test("A failed Update leaves drivers and expressions unchanged", function () {
            var comp = makeFixture("Update_Atomic");
            var first = addLayer(comp, "First", [100, 200], false);
            var second = addLayer(comp, "Second", [500, 200], false);
            var target = addLayer(comp, "Target", [300, 200], false);
            var rig = create(comp, [first], [target], ["scale"]);
            var oldExpression = scale(target).expression;
            target.locked = true;
            assertThrows(function () { api.updateRig(comp, rig.id, [second], ["scale"]); }, "Locked Update succeeded.");
            target.locked = false;
            assertTrue(scale(target).expression === oldExpression, "Failed Update changed the expression.");
            assertTrue(api.controllerDrivers(rig.controller, comp)[0].index === first.index, "Failed Update changed the driver.");
        });

        test("Remove deletes only one complete instance", function () {
            var comp = makeFixture("Remove_Instance");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = create(comp, [driver], [target], ["scale", "rotation"]);
            var result = api.removeRig(comp, rig.id);
            assertTrue(result.layers === 1 && result.expressions === 2, "Remove count is wrong.");
            assertTrue(scale(target).expression === "" && rotation(target).expression === "", "Owned expressions remain.");
            assertTrue(api.findController(comp, rig.id) === null, "Guide remains.");
            assertTrue(api.layerRigId(target) === "", "Target metadata remains.");
        });

        test("Remove preserves unrelated expressions, effects, and comments", function () {
            var comp = makeFixture("Remove_User_State");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            target.comment = "User note";
            opacity(target).expression = "value;";
            var userEffect = target.property("ADBE Effect Parade").addProperty("ADBE Slider Control");
            userEffect.name = "User control";
            userEffect.property(1).setValue(17);
            var rig = create(comp, [driver], [target], ["scale"]);
            api.removeRig(comp, rig.id);
            assertTrue(opacity(target).expression === "value;", "User expression was removed.");
            assertNear(api.findEffect(target, "User control", "ADBE Slider Control").property(1).value,
                17, 0.001, "User effect changed.");
            assertTrue(target.comment === "User note", "User comment was not restored.");
        });

        test("Remove preserves user content added to the guide", function () {
            var comp = makeFixture("Remove_Guide_User_Content");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = create(comp, [driver], [target], ["scale"]);
            var userEffect = rig.controller.property("ADBE Effect Parade")
                .addProperty("ADBE Slider Control");
            userEffect.name = "User control";
            userEffect.property(1).setValue(23);
            var result = api.removeRig(comp, rig.id);
            assertTrue(result.controlsKept === 1,
                "Remove did not report the retained guide.");
            assertTrue(!api.parseRigLine(rig.controller.comment),
                "Retained guide still has ProxRig ownership metadata.");
            assertNear(api.findEffect(
                rig.controller,
                "User control",
                "ADBE Slider Control"
            ).property(1).value, 23, 0.001,
                "User content on the retained guide changed.");
            assertTrue(scale(target).expression === "",
                "Owned expressions remain after preserving the guide.");
        });

        test("Remove preserves animation added to a live control", function () {
            var comp = makeFixture("Remove_Animated_Control");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = create(comp, [driver], [target], ["scale"]);
            var range = api.findEffect(
                rig.controller,
                "Range",
                "ADBE Slider Control"
            ).property(1);
            range.setValueAtTime(0, 300);
            range.setValueAtTime(1, 700);
            var result = api.removeRig(comp, rig.id);
            assertTrue(result.controlsKept === 1,
                "Remove did not retain the guide with user animation.");
            assertTrue(range.numKeys === 2,
                "Remove deleted animation from a live control.");
            assertTrue(!api.parseRigLine(rig.controller.comment),
                "Retained guide still has ProxRig ownership metadata.");
        });

        test("Remove preserves a redirected target connection", function () {
            var comp = makeFixture("Remove_Redirected_Connection");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = create(comp, [driver], [target], ["scale"]);
            var data = api.parseRigLine(target.comment);
            var connection = api.findEffect(
                target,
                data.link,
                "ADBE Layer Control"
            ).property(1);
            connection.setValue(driver.index);
            var result = api.removeRig(comp, rig.id);
            assertTrue(result.linksKept === 1,
                "Remove did not report the redirected connection.");
            var keptConnection = api.findEffect(
                target,
                data.link,
                "ADBE Layer Control"
            ).property(1).value;
            var keptIndex = keptConnection && keptConnection.index ?
                keptConnection.index : Number(keptConnection);
            assertTrue(keptIndex === driver.index,
                "Remove deleted or changed the redirected connection.");
            assertTrue(scale(target).expression === "" &&
                !api.parseRigLine(target.comment),
                "Remove did not detach the target from ProxRig.");
        });

        test("Remove is isolated across simultaneous instances", function () {
            var comp = makeFixture("Remove_Isolation");
            var firstTarget = addLayer(comp, "First Target", [100, 200], false);
            var secondTarget = addLayer(comp, "Second Target", [500, 200], false);
            var first = create(comp, [addLayer(comp, "First Driver", [200, 200], false)], [firstTarget], ["scale"]);
            var second = create(comp, [addLayer(comp, "Second Driver", [400, 200], false)], [secondTarget], ["scale"]);
            api.removeRig(comp, first.id);
            assertTrue(scale(firstTarget).expression === "", "Removed instance remains.");
            assertTrue(api.expressionOwnedBy(scale(secondTarget).expression, second.id, "scale"), "Other instance was changed.");
            assertTrue(api.findController(comp, second.id) !== null, "Other guide was removed.");
        });

        test("Remove survives a manually deleted guide", function () {
            var comp = makeFixture("Remove_Damaged");
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = create(comp, [addLayer(comp, "Driver", [200, 200], false)], [target], ["scale"]);
            var linkName = api.parseRigLine(target.comment).link;
            rig.controller.remove();
            var result = api.removeRig(comp, rig.id);
            assertTrue(result.layers === 1 && scale(target).expression === "", "Damaged rig was not cleaned.");
            assertTrue(result.linksKept === 1 && api.findEffect(
                target,
                linkName,
                "ADBE Layer Control"
            ) !== null, "Remove deleted an unverified connection.");
        });

        test("Remove preserves a high-numbered user Driver control", function () {
            var comp = makeFixture("Remove_User_Driver_Control");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = create(comp, [driver], [target], ["scale"]);
            var userDriver = rig.controller.property("ADBE Effect Parade")
                .addProperty("ADBE Layer Control");
            userDriver.name = "Driver 99";
            userDriver.property(1).setValue(driver.index);
            var result = api.removeRig(comp, rig.id);
            assertTrue(result.controlsKept === 1,
                "Remove did not preserve the guide with a user Driver control.");
            assertTrue(api.findEffect(
                rig.controller,
                "Driver 99",
                "ADBE Layer Control"
            ) !== null, "Remove deleted the high-numbered user Driver control.");
            assertTrue(!api.parseRigLine(rig.controller.comment),
                "Retained guide still has ProxRig ownership metadata.");
        });

        test("Update rejects a gapped Driver sequence atomically", function () {
            var comp = makeFixture("Update_Gapped_Drivers");
            var first = addLayer(comp, "First Driver", [200, 200], false);
            var second = addLayer(comp, "Second Driver", [400, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = create(comp, [first, second], [target], ["scale"]);
            var expressionBefore = scale(target).expression;
            api.findEffect(
                rig.controller,
                "Driver 1",
                "ADBE Layer Control"
            ).remove();
            assertThrows(function () {
                api.updateRig(comp, rig.id, [first, second], ["rotation"]);
            }, "Update accepted a gapped Driver sequence.");
            assertTrue(scale(target).expression === expressionBefore &&
                rotation(target).expression === "",
                "Rejected damaged Update changed the reaction.");
            assertTrue(api.findEffect(
                rig.controller,
                "Driver 2",
                "ADBE Layer Control"
            ) !== null, "Rejected Update changed the remaining Driver control.");
        });

        test("Remove never guesses between duplicate connections", function () {
            var comp = makeFixture("Remove_Duplicate_Connection");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = create(comp, [driver], [target], ["scale"]);
            var linkName = api.parseRigLine(target.comment).link;
            var effects = target.property("ADBE Effect Parade");
            var duplicate = effects.addProperty("ADBE Layer Control");
            duplicate.name = linkName;
            duplicate.property(1).setValue(rig.controller.index);
            var result = api.removeRig(comp, rig.id);
            var matches = 0;
            for (var i = 1; i <= effects.numProperties; i++) {
                if (effects.property(i).name === linkName &&
                        effects.property(i).matchName ===
                            "ADBE Layer Control") {
                    matches++;
                }
            }
            assertTrue(result.linksKept === 1 && matches === 2,
                "Remove guessed between duplicate ProxRig connections.");
            assertTrue(scale(target).expression === "" &&
                !api.parseRigLine(target.comment),
                "Remove did not detach the ambiguous target safely.");
        });

        test("Remove detaches duplicate guide layers safely", function () {
            var comp = makeFixture("Remove_Duplicate_Guides");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = create(comp, [driver], [target], ["scale"]);
            var duplicate = rig.controller.duplicate();
            var result = api.removeRig(comp, rig.id);
            assertTrue(result.controlsKept === 2 &&
                result.linksKept === 1,
                "Remove guessed between duplicate guide layers.");
            assertTrue(!api.parseRigLine(rig.controller.comment) &&
                !api.parseRigLine(duplicate.comment),
                "A duplicate guide kept ProxRig ownership.");
            assertTrue(scale(target).expression === "",
                "Owned reaction remained after duplicate-guide cleanup.");
        });

        test("Update repairs missing target metadata without duplicating its link", function () {
            var comp = makeFixture("Update_Missing_Metadata");
            var driver = addLayer(comp, "Driver", [200, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = create(comp, [driver], [target], ["scale"]);
            var oldLink = api.parseRigLine(target.comment).link;
            target.comment = "User note";
            assertTrue(api.layerRigId(target) === rig.id, "Expression fallback did not recover the id.");
            api.updateRig(comp, rig.id, [driver], ["scale", "rotation"]);
            var data = api.parseRigLine(target.comment);
            assertTrue(data && data.link === oldLink, "Update did not recover the original link.");
            assertTrue(target.comment.indexOf("User note") >= 0, "Metadata repair removed the user comment.");
        });

        test("Remove cleans a target whose metadata was deleted", function () {
            var comp = makeFixture("Remove_Missing_Metadata");
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = create(comp, [addLayer(comp, "Driver", [200, 200], false)], [target], ["scale"]);
            var linkName = api.parseRigLine(target.comment).link;
            target.comment = "User note";
            api.removeRig(comp, rig.id);
            assertTrue(scale(target).expression === "", "Damaged target expression remains.");
            assertTrue(api.findEffect(target, linkName, "ADBE Layer Control") === null, "Recovered owned link remains.");
            assertTrue(target.comment === "User note", "Remove changed the user comment.");
        });

        test("Remove restores a target's locked state", function () {
            var comp = makeFixture("Remove_Locked");
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = create(comp, [addLayer(comp, "Driver", [200, 200], false)], [target], ["scale"]);
            target.locked = true;
            api.removeRig(comp, rig.id);
            assertTrue(target.locked, "Remove changed the target lock state.");
        });

        test("Legacy v7 and ProximityField expressions remain detectable", function () {
            var comp = makeFixture("Legacy_Detect");
            var first = addLayer(comp, "v7", [100, 100], false);
            var second = addLayer(comp, "v6", [200, 100], false);
            scale(first).expression = "// ProxRig:v7\nvalue;";
            opacity(second).expression = "// ProximityField:v6\nvalue;";
            assertTrue(api.expressionIsOurs(scale(first)), "v7 expression was not detected.");
            assertTrue(api.expressionIsOurs(opacity(second)), "ProximityField expression was not detected.");
            assertTrue(api.selectionContext(comp, [first]).mode === "legacy", "v7 selection mode is wrong.");
        });

        test("Legacy Remove touches only selected legacy targets", function () {
            var comp = makeFixture("Legacy_Remove");
            var first = addLayer(comp, "First", [100, 100], false);
            var second = addLayer(comp, "Second", [200, 100], false);
            scale(first).expression = "// ProxRig:v7\nvalue;";
            scale(second).expression = "// ProxRig:v7\nvalue;";
            api.removeLegacy([first]);
            assertTrue(scale(first).expression === "", "Selected legacy expression remains.");
            assertTrue(scale(second).expression !== "", "Unselected legacy expression was removed.");
        });

        test("Legacy controls remain until the final expression is gone", function () {
            var comp = makeFixture("Legacy_Control_Cleanup");
            var controls = addLayer(comp, "Old Controls", [0, 0], false);
            controls.comment = "ProxRig Controls:v7";
            var target = addLayer(comp, "Target", [100, 100], false);
            scale(target).expression = "// ProxRig:v7\nvalue;";
            api.cleanupLegacyControls(comp);
            assertTrue(controls.containingComp === comp, "Legacy controls were removed too early.");
            api.removeLegacy([target]);
            api.cleanupLegacyControls(comp);
            var found = false;
            for (var i = 1; i <= comp.numLayers; i++) if (comp.layer(i).name === "Old Controls") found = true;
            assertTrue(!found, "Unused legacy controls remain.");
        });

        test("Legacy cleanup preserves controls with user content", function () {
            var comp = makeFixture("Legacy_Control_User_Content");
            var controls = addLayer(comp, "Old User Controls", [0, 0], false);
            controls.comment = "ProxRig Controls:v7";
            var userEffect = controls.property("ADBE Effect Parade")
                .addProperty("ADBE Slider Control");
            userEffect.name = "User control";
            userEffect.property(1).setValue(31);
            api.cleanupLegacyControls(comp);
            assertTrue(controls.containingComp === comp,
                "Legacy cleanup deleted a layer with user content.");
            assertTrue(controls.comment.indexOf("ProxRig Controls:") === -1,
                "Retained legacy controls still has ownership metadata.");
            assertNear(api.findEffect(
                controls,
                "User control",
                "ADBE Slider Control"
            ).property(1).value, 31, 0.001,
                "Legacy cleanup changed user content.");
        });

        test("Static Keep writes one value and no keyframes", function () {
            var comp = makeFixture("Keep_Static");
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = create(comp, [addLayer(comp, "Driver", [100, 200], false)], [target], ["scale"]);
            var keptValue = evaluated(scale(target), 0);
            var result = bakeRig(comp, rig.id);
            assertTrue(result.keys === 0, "Static Keep wrote keyframes.");
            assertTrue(scale(target).numKeys === 0 && scale(target).expression === "", "Static result is not independent.");
            assertNear(scale(target).value, keptValue, 0.01, "Static value changed during Keep.");
        });

        test("Animated Keep reduces redundant frame samples", function () {
            var comp = makeFixture("Keep_Animated");
            var driver = addLayer(comp, "Driver", [100, 200], false);
            position(driver).setValueAtTime(0, [100, 200]);
            position(driver).setValueAtTime(2, [700, 200]);
            var target = addLayer(comp, "Target", [300, 200], false);
            var rig = create(comp, [driver], [target], ["scale"]);
            var result = bakeRig(comp, rig.id);
            assertTrue(result.keys > 1, "Animated Keep wrote no animation.");
            assertTrue(result.keys < result.samples, "Animated Keep wrote every sampled frame.");
            assertTrue(scale(target).expression === "", "Animated Keep left an expression.");
        });

        test("Keep rejects user keys inside the work area", function () {
            var comp = makeFixture("Keep_Key_Conflict");
            var target = addLayer(comp, "Target", [100, 200], false);
            scale(target).setValueAtTime(1, [110, 110]);
            var rig = create(comp, [addLayer(comp, "Driver", [100, 200], false)], [target], ["scale"]);
            assertThrows(function () { api.bakePlansForRig(comp, rig.id, api.workAreaTimes(comp)); },
                "Keep accepted a user key inside the work area.");
            assertTrue(scale(target).expression !== "", "Rejected Keep removed the live expression.");
        });

        test("Keep preserves user keys outside the work area", function () {
            var comp = makeFixture("Keep_Outside_Keys");
            comp.workAreaStart = 1;
            comp.workAreaDuration = 1;
            var target = addLayer(comp, "Target", [100, 200], false);
            scale(target).setValueAtTime(0, [90, 90]);
            scale(target).setValueAtTime(3, [120, 120]);
            var rig = create(comp, [addLayer(comp, "Driver", [100, 200], false)], [target], ["scale"]);
            bakeRig(comp, rig.id);
            assertTrue(keyTimeExists(scale(target), 0), "Earlier user key was removed.");
            assertTrue(keyTimeExists(scale(target), 3), "Later user key was removed.");
        });

        test("Legacy Keep can bake an older expression", function () {
            var comp = makeFixture("Keep_Legacy");
            var target = addLayer(comp, "Target", [100, 200], false);
            scale(target).expression = "// ProxRig:v7\nvalue+[10,10];";
            var plans = api.legacyBakePlans([target], api.workAreaTimes(comp));
            var keys = api.bakePlans(plans);
            assertTrue(keys === 0, "Static legacy Keep wrote keys.");
            assertNear(scale(target).value, [110, 110], 0.01, "Legacy Keep value is wrong.");
        });

        test("Extreme Range and amounts stay finite", function () {
            var comp = makeFixture("Extreme_Controls");
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = create(comp, [addLayer(comp, "Driver", [100, 200], false)], [target],
                ["position", "scale", "rotation", "opacity"]);
            effect(rig.controller, "Range").property(1).setValue(0);
            effect(rig.controller, "Pull distance").property(1).setValue(1000000);
            effect(rig.controller, "Scale amount").property(1).setValue(-1000000);
            effect(rig.controller, "Rotation amount").property(1).setValue(1000000);
            effect(rig.controller, "Opacity amount").property(1).setValue(-1000000);
            var p = evaluated(position(target), 0);
            var s = evaluated(scale(target), 0);
            assertTrue(isFinite(p[0]) && isFinite(p[1]), "Extreme Position is not finite.");
            assertTrue(isFinite(s[0]) && isFinite(s[1]), "Extreme Scale is not finite.");
            assertTrue(isFinite(evaluated(rotation(target), 0)), "Extreme Rotation is not finite.");
            assertTrue(isFinite(evaluated(opacity(target), 0)), "Extreme Opacity is not finite.");
        });

        test("Update recalculates a changed 2D visible center", function () {
            var comp = makeFixture("Update_Visible_Center");
            var driver = addLayer(comp, "Driver", [400, 200], false);
            var target = addBox(comp, "Target", [100, 200], [100, 100], [0, 0]);
            var rig = create(comp, [driver], [target], ["scale"]);
            var before = api.parseRigLine(target.comment).offset;
            var group = target.property("ADBE Root Vectors Group").property(1).property("ADBE Vectors Group");
            group.property(1).property("ADBE Vector Rect Position").setValue([120, 0]);
            api.updateRig(comp, rig.id, [driver], ["scale"]);
            var after = api.parseRigLine(target.comment).offset;
            assertTrue(before !== after && after.indexOf("120") >= 0, "Update did not recalculate visible center.");
        });

        test("Current Response key editing changes the reaction", function () {
            var comp = makeFixture("Response_Edit");
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = create(comp, [addLayer(comp, "Driver", [350, 200], false)], [target], ["scale"]);
            var response = effect(rig.controller, "Response").property(1);
            var before = evaluated(scale(target), 0)[0];
            response.setValueAtTime(0.5, 100);
            var after = evaluated(scale(target), 0)[0];
            assertTrue(Math.abs(before - after) > 1, "Editing Response keys did not change the reaction.");
        });

        test("Selection context rejects mixed instances", function () {
            var comp = makeFixture("Mixed_Selection");
            var firstTarget = addLayer(comp, "First", [100, 200], false);
            var secondTarget = addLayer(comp, "Second", [500, 200], false);
            create(comp, [addLayer(comp, "Driver A", [200, 200], false)], [firstTarget], ["scale"]);
            create(comp, [addLayer(comp, "Driver B", [400, 200], false)], [secondTarget], ["scale"]);
            assertTrue(api.selectionContext(comp, [firstTarget, secondTarget]).mode === "mixed",
                "Mixed instances were treated as one rig.");
        });

        test("Missing guide blocks Update without changing targets", function () {
            var comp = makeFixture("Update_Missing_Guide");
            var driver = addLayer(comp, "Driver", [300, 200], false);
            var target = addLayer(comp, "Target", [100, 200], false);
            var rig = create(comp, [driver], [target], ["scale"]);
            rig.controller.remove();
            var expression = scale(target).expression;
            assertThrows(function () { api.updateRig(comp, rig.id, [driver], ["rotation"]); },
                "Update succeeded without its guide.");
            assertTrue(scale(target).expression === expression, "Failed damaged Update changed Scale.");
            assertTrue(rotation(target).expression === "", "Failed damaged Update added Rotation.");
        });

        test("Work-area sampling includes both boundaries", function () {
            var comp = makeFixture("Work_Area_Times");
            comp.workAreaStart = 0.5;
            comp.workAreaDuration = 1;
            var expectedStart = comp.workAreaStart;
            var expectedEnd = expectedStart + comp.workAreaDuration;
            var times = api.workAreaTimes(comp);
            assertNear(times[0], expectedStart, 0.0001, "Work area start is missing.");
            assertNear(times[times.length - 1], expectedEnd, 0.0001, "Work area end is missing.");
        });

        test("Key reduction keeps curves but removes straight samples", function () {
            var straight = api.reducedSampleIndexes([0, 1, 2], [0, 5, 10], 0.01);
            var curved = api.reducedSampleIndexes([0, 1, 2], [0, 9, 10], 0.01);
            assertTrue(straight.length === 2, "Straight samples were not reduced.");
            assertTrue(curved.length === 3, "A curved sample was removed.");
        });

        test("Two rapid creates still receive distinct ids", function () {
            var comp = makeFixture("Unique_Ids");
            var first = create(comp,
                [addLayer(comp, "Driver A", [200, 200], false)],
                [addLayer(comp, "Target A", [100, 200], false)],
                ["scale"]);
            var second = create(comp,
                [addLayer(comp, "Driver B", [400, 200], false)],
                [addLayer(comp, "Target B", [500, 200], false)],
                ["scale"]);
            assertTrue(first.id !== second.id, "Two instances received the same id.");
        });

        test("A user expression on an unchecked property survives Create", function () {
            var comp = makeFixture("Unchecked_User_Expression");
            var target = addLayer(comp, "Target", [100, 200], false);
            opacity(target).expression = "value/2;";
            create(comp, [addLayer(comp, "Driver", [200, 200], false)], [target], ["scale"]);
            assertTrue(opacity(target).expression === "value/2;", "Unchecked user expression changed.");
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
    reportLines.push("- Mouse selection refresh and first-use wording");
    reportLines.push("- Visual feel of 2D bounds-center and 3D anchor reactions");
    reportLines.push("- Undo, save/reopen, and precomp retiming after Keep result");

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
