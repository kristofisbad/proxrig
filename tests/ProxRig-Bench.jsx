//@target aftereffects

/*
 * ProxRig expression benchmark.
 *
 * Unattended: node <skill>/scripts/run-ae-selftest.mjs tests/ProxRig-Bench.jsx
 * Manual: File > Scripts > Run Script File, then read the summary alert.
 *
 * Builds one rig with 100 targets x 3 drivers (and a second one reacting
 * with Pose on Scale and Rotation) and times script-side
 * evaluation of every reacting property over fresh frames (AE caches results
 * per frame), minus the cost of the same number of calls on properties
 * without expressions. Use it to compare expression versions: in AE 26.5 the
 * render queue and saveFrameToPng could not be timed from a script. The
 * fixture comp is removed afterwards.
 */

(function proxRigBench() {
    var TARGETS = 100;
    var DRIVERS = 3;
    var FRAMES = 10;
    var PROPS = ["position", "scale", "rotation", "opacity"];
    var selftest = $.global.AE_SELFTEST;
    var unattended = !!(selftest && selftest.unattended);
    var api = null;
    var folder = null;
    var targets = [];
    var pass = 0;
    var ok = true;
    var summary = "";

    function transform(layer, matchName) {
        return layer.property("ADBE Transform Group").property(matchName);
    }

    function addBox(comp, name, point) {
        var layer = comp.layers.addShape();
        layer.name = name;
        var contents = layer.property("ADBE Root Vectors Group").addProperty("ADBE Vector Group").property("ADBE Vectors Group");
        contents.addProperty("ADBE Vector Shape - Rect").property("ADBE Vector Rect Size").setValue([20, 20]);
        contents.addProperty("ADBE Vector Graphic - Fill");
        transform(layer, "ADBE Position").setValue(point);
        return layer;
    }

    function setControl(layer, name, value) {
        var control = api.findEffect(layer, name, null);
        if (control) control.property(1).setValue(value);
    }

    function reacting(ids) {
        var properties = [];
        for (var t = 0; t < targets.length; t++) {
            for (var p = 0; p < ids.length; p++) properties.push(api.targetProperty(targets[t], ids[p]));
        }
        return properties;
    }

    // Milliseconds per frame to evaluate `properties` on FRAMES new frames.
    function msPerFrame(comp, properties) {
        var first = pass * FRAMES;
        pass++;
        var start = new Date().getTime();
        for (var f = 0; f < FRAMES; f++) {
            for (var i = 0; i < properties.length; i++) properties[i].valueAtTime((first + f) * comp.frameDuration, false);
        }
        return (new Date().getTime() - start) / FRAMES;
    }

    app.beginUndoGroup("ProxRig Bench");
    try {
        var scriptFile = new File(new File($.fileName).parent.parent.fullName + "/ProxRig.jsx");
        $.global.__PROXRIG_TEST_MODE__ = true;
        $.evalFile(scriptFile);
        api = $.global.__PROXRIG_TEST_API__;
        delete $.global.__PROXRIG_TEST_MODE__;

        folder = app.project.items.addFolder("__ProxRig_Bench_" + new Date().getTime());
        var comp = folder.items.addComp("__ProxRig_Bench", 1280, 720, 1, 20, 25);
        var drivers = [];
        for (var d = 0; d < DRIVERS; d++) {
            var driver = addBox(comp, "Driver " + d, [200 + d * 400, 200]);
            transform(driver, "ADBE Position").setValueAtTime(0, [200 + d * 400, 200]);
            transform(driver, "ADBE Position").setValueAtTime(10, [300 + d * 300, 600]);
            drivers.push(driver);
        }
        for (var t = 0; t < TARGETS; t++) {
            targets.push(addBox(comp, "Target " + t, [100 + (t % 10) * 120, 60 + Math.floor(t / 10) * 64]));
        }
        var rig = api.createRig(comp, drivers, targets, PROPS);
        setControl(rig.controller, "Range", 300);

        var plain = [];
        for (var n = 0; n < TARGETS * PROPS.length; n++) plain.push(transform(drivers[n % DRIVERS], "ADBE Anchor Point"));
        var overhead = msPerFrame(comp, plain);
        var all = Math.round(msPerFrame(comp, reacting(PROPS)) - overhead);
        var moveOnly = Math.round(msPerFrame(comp, reacting(["position"])) - overhead / 4);
        var others = Math.round(msPerFrame(comp, reacting(["scale", "rotation", "opacity"])) - overhead * 3 / 4);
        setControl(rig.controller, "Inner Range", 50);
        setControl(rig.controller, "Delay", 0.5);
        setControl(rig.controller, "Variation", 50);
        setControl(rig.controller, "Combine", 1);
        var options = Math.round(msPerFrame(comp, reacting(PROPS)) - overhead);
        // Pose on two properties (Scale and Rotation), in its own comp with
        // the same drivers and target grid, default controls.
        var poseComp = folder.items.addComp("__ProxRig_Bench_Pose", 1280, 720, 1, 20, 25);
        var poseDrivers = [];
        for (var pd = 0; pd < DRIVERS; pd++) {
            var poseDriver = addBox(poseComp, "Driver " + pd, [200 + pd * 400, 200]);
            transform(poseDriver, "ADBE Position").setValueAtTime(0, [200 + pd * 400, 200]);
            transform(poseDriver, "ADBE Position").setValueAtTime(10, [300 + pd * 300, 600]);
            poseDrivers.push(poseDriver);
        }
        var poseLayer = addBox(poseComp, "Pose", [640, 680]);
        transform(poseLayer, "ADBE Scale").setValuesAtTimes([0, 1], [[100, 100], [160, 160]]);
        transform(poseLayer, "ADBE Rotate Z").setValuesAtTimes([0, 1], [0, 90]);
        var poseTargets = [];
        for (var pt = 0; pt < TARGETS; pt++) {
            poseTargets.push(addBox(poseComp, "Target " + pt, [100 + (pt % 10) * 120, 60 + Math.floor(pt / 10) * 64]));
        }
        var poseRig = api.createRig(poseComp, poseDrivers, poseTargets, ["pose"], poseLayer);
        setControl(poseRig.controller, "Range", 300);
        var poseProps = [];
        for (var pp = 0; pp < poseTargets.length; pp++) {
            poseProps.push(transform(poseTargets[pp], "ADBE Scale"));
            poseProps.push(transform(poseTargets[pp], "ADBE Rotate Z"));
        }
        var poseMs = Math.round(msPerFrame(poseComp, poseProps) - overhead / 2);
        summary = TARGETS + " targets x " + DRIVERS + " drivers, " + app.project.expressionEngine + ": all reactions " +
            all + " ms/frame (Move alone " + moveOnly + ", the other three " + others + "; all options on " + options +
            "); Pose on Scale + Rotation " + poseMs + " ms/frame";
    } catch (error) {
        ok = false;
        summary = "Bench threw: " + (error.description || String(error)) + " (line " + error.line + ")";
    } finally {
        try { delete $.global.__PROXRIG_TEST_MODE__; } catch (modeError) {}
        try { delete $.global.__PROXRIG_TEST_API__; } catch (apiError) {}
        try { if (folder) folder.remove(); } catch (cleanupError) {}
        app.endUndoGroup();
    }

    if (unattended) {
        selftest.report(ok, summary, []);
    } else {
        alert("ProxRig Bench\n\n" + summary);
    }
})(this);
