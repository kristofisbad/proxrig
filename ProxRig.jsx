// ProxRig: make layers react to the nearest driver.
// Run via File > Scripts > Run Script File, or place in
// Support Files/Scripts/ScriptUI Panels and restart After Effects.

(function ProxRig(thisObj) {

    // ========== CONSTANTS ==========

    var PANEL_NAME = "ProxRig";
    var EXPRESSION_PREFIX = "// ProxRig:";
    var EXPRESSION_TAG = "// ProxRig:v9";
    var OLD_EXPRESSION_PREFIX = "// ProximityField:";
    var OLD_CONTROL_PREFIX = "ProxRig Controls:";
    var OLD_FIELD_CONTROL_PREFIX = "ProximityField Controls:";
    var RIG_LINE_PREFIX = "ProxRig:v9;";
    var CONTROL_NAME = "ProxRig";
    var LINK_NAME = "ProxRig";
    var RANGE_NAME = "Range";
    var DEFAULT_RANGE = 500;
    var DRIVER_PREFIX = "Driver ";
    var SLIDER = "ADBE Slider Control";
    var LAYER_CONTROL = "ADBE Layer Control";
    var MAX_BAKE_SAMPLES = 20000;

    // Optional guide controls. Their defaults leave the reaction unchanged,
    // and a missing one reads as its default, so rigs made before they
    // existed stay complete until Update adds them.
    var OPTION_DEFS = [
        { name: "Inner Range", matchName: SLIDER, defaultValue: 0 },
        { name: "Delay", matchName: SLIDER, defaultValue: 0 },
        { name: "Variation", matchName: SLIDER, defaultValue: 0 },
        { name: "Combine", matchName: "ADBE Checkbox Control", defaultValue: 0 }
    ];
    var instanceCounter = 0;
    var testFault = "";

    var PROPERTY_DEFS = [
        {
            id: "position",
            label: "Move",
            effectName: "Move",
            effectMatchName: SLIDER,
            propertyMatchName: "ADBE Position",
            defaultAmount: 50,
            tolerance: 0.1,
            helpTip: "Moves targets toward the nearest driver. Negative values push away."
        },
        {
            id: "scale",
            label: "Scale",
            effectName: "Scale",
            effectMatchName: SLIDER,
            propertyMatchName: "ADBE Scale",
            defaultAmount: 30,
            tolerance: 0.05,
            helpTip: "Adds a percentage of each target's Scale near a driver."
        },
        {
            id: "rotation",
            label: "Rotate",
            effectName: "Rotate",
            effectMatchName: "ADBE Angle Control",
            propertyMatchName: "ADBE Rotate Z",
            defaultAmount: 15,
            tolerance: 0.1,
            helpTip: "Adds degrees of rotation near a driver."
        },
        {
            id: "opacity",
            label: "Opacity",
            effectName: "Opacity",
            effectMatchName: SLIDER,
            propertyMatchName: "ADBE Opacity",
            defaultAmount: -50,
            tolerance: 0.05,
            helpTip: "Adds to each target's Opacity near a driver. Negative values fade out."
        }
    ];

    // ========== GENERAL HELPERS ==========

    // An expected refusal: the panel shows its message in the status line
    // without a dialog. Any other error is unexpected and gets an alert.
    function refuse(message) {
        var error = new Error(message);
        error.proxRigRefusal = true;
        return error;
    }

    // Test-only seam for forcing a mid-operation failure.
    function faultPoint(name) {
        if (testFault === name) throw new Error("Forced test failure at " + name + ".");
    }

    function errorText(error) {
        if (!error) return "Unknown error.";
        try {
            if (error.description) return String(error.description);
        } catch (descriptionError) {}
        return String(error);
    }

    function withUndoGroup(name, callback) {
        app.beginUndoGroup(name);
        try {
            return callback();
        } finally {
            app.endUndoGroup();
        }
    }

    function arrayIndexOf(array, value) {
        for (var i = 0; i < array.length; i++) {
            if (array[i] === value) return i;
        }
        return -1;
    }

    function copyValue(value) {
        if (!(value instanceof Array)) return value;
        var result = [];
        for (var i = 0; i < value.length; i++) result.push(value[i]);
        return result;
    }

    function countText(count, word) {
        return count + " " + word + (count === 1 ? "" : "s");
    }

    function numberLiteral(value) {
        if (Math.abs(value) < 0.0000001) value = 0;
        return String(Math.round(value * 1000000) / 1000000);
    }

    function escapeExpressionString(value) {
        return String(value)
            .replace(/\\/g, "\\\\")
            .replace(/\"/g, "\\\"")
            .replace(/\r/g, "\\r")
            .replace(/\n/g, "\\n");
    }

    function activeComp() {
        var item = app.project.activeItem;
        return item && item instanceof CompItem ? item : null;
    }

    function sameLayer(first, second) {
        if (!first || !second) return false;
        try {
            return first.containingComp.id === second.containingComp.id && first.index === second.index;
        } catch (error) {
            return false;
        }
    }

    function layerInArray(layers, layer) {
        for (var i = 0; i < layers.length; i++) {
            if (sameLayer(layers[i], layer)) return true;
        }
        return false;
    }

    function propertyDef(id) {
        for (var i = 0; i < PROPERTY_DEFS.length; i++) {
            if (PROPERTY_DEFS[i].id === id) return PROPERTY_DEFS[i];
        }
        return null;
    }

    function transformProperty(layer, matchName) {
        try {
            var transform = layer.property("ADBE Transform Group");
            return transform ? transform.property(matchName) : null;
        } catch (error) {
            return null;
        }
    }

    function targetProperty(layer, id) {
        var definition = propertyDef(id);
        if (!definition) return null;
        return transformProperty(layer, definition.propertyMatchName);
    }

    function isCameraOrLight(layer) {
        try {
            return layer instanceof CameraLayer || layer instanceof LightLayer;
        } catch (error) {
            return false;
        }
    }

    function is3DLayer(layer) {
        try {
            return !!layer.threeDLayer;
        } catch (error) {
            return false;
        }
    }

    function forEachProperty(group, callback) {
        var count = 0;
        try { count = group.numProperties; } catch (error) { return; }
        for (var i = 1; i <= count; i++) {
            var property = null;
            try { property = group.property(i); } catch (propertyError) {}
            if (!property) continue;
            if (property.propertyType === PropertyType.PROPERTY) callback(property);
            else forEachProperty(property, callback);
        }
    }

    // ========== OWNERSHIP METADATA ==========

    function splitCommentLines(comment) {
        return String(comment || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
    }

    function stripRigLine(comment) {
        var lines = splitCommentLines(comment);
        var kept = [];
        for (var i = 0; i < lines.length; i++) {
            if (lines[i].indexOf(RIG_LINE_PREFIX) !== 0) kept.push(lines[i]);
        }
        return kept.join("\n");
    }

    function parseRigLine(comment) {
        var lines = splitCommentLines(comment);
        var line = "";
        for (var i = 0; i < lines.length; i++) {
            if (lines[i].indexOf(RIG_LINE_PREFIX) === 0) {
                line = lines[i];
                break;
            }
        }
        if (line === "") return null;
        var data = {};
        var parts = line.substring(RIG_LINE_PREFIX.length).split(";");
        for (i = 0; i < parts.length; i++) {
            var equal = parts[i].indexOf("=");
            if (equal > 0) data[parts[i].substring(0, equal)] = parts[i].substring(equal + 1);
        }
        if (!data.id || !data.role) return null;
        return data;
    }

    function buildRigLine(data) {
        var line = RIG_LINE_PREFIX + "id=" + data.id + ";role=" + data.role + ";";
        if (data.linkName) line += "link=" + data.linkName + ";";
        if (data.props) line += "props=" + data.props.join(",") + ";";
        if (data.offset) line += "offset=" + data.offset.join(",") + ";";
        if (data.lag !== undefined) line += "lag=" + data.lag + ";";
        if (data.seed !== undefined) line += "seed=" + data.seed + ";";
        return line;
    }

    function writeRigData(layer, data) {
        var userComment = stripRigLine(layer.comment);
        var line = buildRigLine(data);
        layer.comment = userComment === "" ? line : userComment + "\n" + line;
    }

    function clearRigData(layer) {
        layer.comment = stripRigLine(layer.comment);
    }

    function propertyIdsFromData(data) {
        if (!data || !data.props) return [];
        var raw = data.props.split(",");
        var result = [];
        for (var i = 0; i < raw.length; i++) {
            if (propertyDef(raw[i])) result.push(raw[i]);
        }
        return result;
    }

    // Splits "// ProxRig:v9:<id>:<kind>" into [id, kind], or null.
    function expressionOwner(expression) {
        var text = String(expression || "");
        var newline = text.indexOf("\n");
        var first = newline === -1 ? text : text.substring(0, newline);
        var prefix = EXPRESSION_TAG + ":";
        if (first.indexOf(prefix) !== 0) return null;
        var rest = first.substring(prefix.length);
        var colon = rest.indexOf(":");
        return colon === -1 ? null : [rest.substring(0, colon), rest.substring(colon + 1)];
    }

    function expressionIsOurs(property) {
        try {
            return String(property.expression || "").indexOf(EXPRESSION_TAG + ":") === 0;
        } catch (error) {
            return false;
        }
    }

    function expressionOwnedBy(expression, instanceId, kind) {
        var owner = expressionOwner(expression);
        return !!owner && owner[0] === instanceId && owner[1] === kind;
    }

    function layerRigId(layer) {
        var data = parseRigLine(layer.comment);
        if (data) return data.id;
        // Metadata was removed by hand: fall back to the owned expressions.
        var found = "";
        for (var i = 0; i < PROPERTY_DEFS.length; i++) {
            var property = targetProperty(layer, PROPERTY_DEFS[i].id);
            var owner = property ? expressionOwner(property.expression) : null;
            if (!owner) continue;
            if (found && found !== owner[0]) return "";
            found = owner[0];
        }
        return found;
    }

    function findControllers(comp, instanceId) {
        var controllers = [];
        for (var i = 1; i <= comp.numLayers; i++) {
            var data = parseRigLine(comp.layer(i).comment);
            if (data && data.id === instanceId && data.role === "controller") controllers.push(comp.layer(i));
        }
        return controllers;
    }

    function findController(comp, instanceId) {
        var controllers = findControllers(comp, instanceId);
        return controllers.length === 1 ? controllers[0] : null;
    }

    function findRigMembers(comp, instanceId) {
        var members = [];
        for (var i = 1; i <= comp.numLayers; i++) {
            var layer = comp.layer(i);
            var data = parseRigLine(layer.comment);
            if (data && data.id === instanceId && data.role === "target") members.push(layer);
            else if (!data && layerRigId(layer) === instanceId) members.push(layer);
        }
        return members;
    }

    function instanceExists(comp, instanceId) {
        return findControllers(comp, instanceId).length > 0 || findRigMembers(comp, instanceId).length > 0;
    }

    function newInstanceId(comp) {
        var base = "pr_" + new Date().getTime();
        var candidate;
        do {
            instanceCounter++;
            candidate = base + "_" + instanceCounter;
        } while (instanceExists(comp, candidate));
        return candidate;
    }

    function selectionRigIds(layers) {
        var ids = [];
        for (var i = 0; i < layers.length; i++) {
            var id = layerRigId(layers[i]);
            if (id && arrayIndexOf(ids, id) === -1) ids.push(id);
        }
        return ids;
    }

    function layerHasOldReaction(layer) {
        var found = false;
        forEachProperty(layer, function (property) {
            var expression = String(property.expression || "");
            if ((expression.indexOf(EXPRESSION_PREFIX) === 0 &&
                    expression.indexOf(EXPRESSION_TAG + ":") !== 0) ||
                    expression.indexOf(OLD_EXPRESSION_PREFIX) === 0) {
                found = true;
            }
        });
        var lines = splitCommentLines(layer.comment);
        for (var i = 0; i < lines.length; i++) {
            if ((lines[i].indexOf("ProxRig:v") === 0 && lines[i].indexOf(RIG_LINE_PREFIX) !== 0) ||
                    lines[i].indexOf(OLD_CONTROL_PREFIX) === 0 ||
                    lines[i].indexOf(OLD_FIELD_CONTROL_PREFIX) === 0) {
                found = true;
            }
        }
        return found;
    }

    function layerHasConflictingOwnedExpression(layer, instanceId) {
        for (var i = 0; i < PROPERTY_DEFS.length; i++) {
            var property = targetProperty(layer, PROPERTY_DEFS[i].id);
            if (property && expressionIsOurs(property) &&
                    !expressionOwnedBy(property.expression, instanceId, PROPERTY_DEFS[i].id)) {
                return true;
            }
        }
        return false;
    }

    // mode: "rig" (one v9 reaction), "old", "mixed", or "new".
    function selectionContext(comp, layers) {
        var ids = selectionRigIds(layers);
        var old = false;
        for (var i = 0; i < layers.length; i++) {
            if (layerHasOldReaction(layers[i])) old = true;
        }
        if (ids.length === 1 && !old) return { mode: "rig", id: ids[0] };
        if (ids.length === 0 && old) return { mode: "old", id: "" };
        if (ids.length > 1 || (ids.length > 0 && old)) return { mode: "mixed", id: "" };
        return { mode: "new", id: "" };
    }

    // ========== EFFECT HELPERS ==========

    function effectParade(layer) {
        try { return layer.property("ADBE Effect Parade"); } catch (error) { return null; }
    }

    function findEffect(layer, name, matchName) {
        var parade = effectParade(layer);
        if (!parade) return null;
        for (var i = 1; i <= parade.numProperties; i++) {
            var effect = parade.property(i);
            if (effect.name === name && (!matchName || effect.matchName === matchName)) return effect;
        }
        return null;
    }

    function effectMatchCount(layer, name, matchName) {
        var parade = effectParade(layer);
        if (!parade || !name) return 0;
        var count = 0;
        for (var i = 1; i <= parade.numProperties; i++) {
            var effect = parade.property(i);
            if (effect.name === name && (!matchName || effect.matchName === matchName)) count++;
        }
        return count;
    }

    function findUniqueEffect(layer, name, matchName) {
        if (effectMatchCount(layer, name, matchName) !== 1) return null;
        return findEffect(layer, name, matchName);
    }

    function removeEffect(effect) {
        if (!effect) return;
        try { effect.remove(); } catch (error) {}
    }

    function propertyIsAnimated(property) {
        try {
            if (property.canSetExpression && String(property.expression || "") !== "") return true;
        } catch (expressionError) {}
        try { if (property.numKeys > 0) return true; } catch (keyError) {}
        return false;
    }

    function effectIsAnimated(effect) {
        var property = null;
        try { property = effect.property(1); } catch (error) {}
        return !!property && propertyIsAnimated(property);
    }

    function propertyTreeHasUserAnimation(group) {
        if (!group) return false;
        var count = 0;
        try { count = group.numProperties; } catch (countError) { return false; }
        for (var i = 1; i <= count; i++) {
            var property = null;
            try { property = group.property(i); } catch (propertyError) {}
            if (!property) continue;
            if (propertyIsAnimated(property) || propertyTreeHasUserAnimation(property)) return true;
        }
        return false;
    }

    // Returns N for a "Driver N" Layer Control, otherwise 0.
    function driverNumber(effect) {
        if (!effect || effect.matchName !== LAYER_CONTROL || effect.name.indexOf(DRIVER_PREFIX) !== 0) return 0;
        var suffix = effect.name.substring(DRIVER_PREFIX.length);
        var number = parseInt(suffix, 10);
        return number > 0 && String(number) === suffix ? number : 0;
    }

    // Driver 1, Driver 2, ... up to the first gap.
    function driverEffects(controller) {
        var effects = [];
        for (var i = 1; ; i++) {
            var effect = findEffect(controller, DRIVER_PREFIX + i, LAYER_CONTROL);
            if (!effect) break;
            effects.push(effect);
        }
        return effects;
    }

    function generatedControllerEffectKind(effect) {
        if (!effect) return "";
        if (effect.name === RANGE_NAME && effect.matchName === SLIDER) return RANGE_NAME;
        for (var o = 0; o < OPTION_DEFS.length; o++) {
            if (effect.name === OPTION_DEFS[o].name && effect.matchName === OPTION_DEFS[o].matchName) return effect.name;
        }
        for (var i = 0; i < PROPERTY_DEFS.length; i++) {
            if (effect.name === PROPERTY_DEFS[i].effectName &&
                    effect.matchName === PROPERTY_DEFS[i].effectMatchName) {
                return effect.name;
            }
        }
        return driverNumber(effect) > 0 ? effect.name : "";
    }

    // True when Driver controls run 1..N with no gaps or duplicates.
    function driverControlSequenceIsSafe(controller) {
        var effects = effectParade(controller);
        if (!effects) return true;
        var counts = [];
        var maximum = 0;
        for (var i = 1; i <= effects.numProperties; i++) {
            var number = driverNumber(effects.property(i));
            if (number > 0) {
                counts[number] = (counts[number] || 0) + 1;
                maximum = Math.max(maximum, number);
            }
        }
        for (var slot = 1; slot <= maximum; slot++) {
            if (counts[slot] !== 1) return false;
        }
        return true;
    }

    function controllerHasUserContent(controller) {
        if (!controller) return false;
        if (stripRigLine(controller.comment).replace(/^\s+|\s+$/g, "") !== "") return true;
        try {
            var markers = controller.property("ADBE Marker");
            if (markers && markers.numKeys > 0) return true;
        } catch (markerError) {}
        try {
            var vectors = controller.property("ADBE Root Vectors Group");
            if (vectors && vectors.numProperties > 0) return true;
        } catch (vectorError) {}
        try {
            var masks = controller.property("ADBE Mask Parade");
            if (masks && masks.numProperties > 0) return true;
        } catch (maskError) {}
        var effects = effectParade(controller);
        if (effects) {
            if (!driverControlSequenceIsSafe(controller)) return true;
            var seenKinds = {};
            for (var i = 1; i <= effects.numProperties; i++) {
                var effect = effects.property(i);
                var kind = generatedControllerEffectKind(effect);
                if (!kind || seenKinds[kind] || effectIsAnimated(effect)) return true;
                seenKinds[kind] = true;
            }
        }
        return propertyTreeHasUserAnimation(controller.property("ADBE Transform Group"));
    }

    function uniqueLayerName(comp, base) {
        var candidate = base;
        var suffix = 2;
        var collision = true;
        while (collision) {
            collision = false;
            for (var i = 1; i <= comp.numLayers; i++) {
                if (comp.layer(i).name === candidate) {
                    collision = true;
                    break;
                }
            }
            if (collision) {
                candidate = base + " " + suffix;
                suffix++;
            }
        }
        return candidate;
    }

    function uniqueEffectName(layer, base) {
        var candidate = base;
        var suffix = 2;
        while (findEffect(layer, candidate, null)) {
            candidate = base + " " + suffix;
            suffix++;
        }
        return candidate;
    }

    function addNamedEffect(layer, matchName, name) {
        var parade = effectParade(layer);
        if (!parade) throw refuse(layer.name + " can't hold ProxRig controls.");
        var effect = parade.addProperty(matchName);
        effect.name = name;
        return effect;
    }

    function ensureEffect(layer, name, matchName, defaultValue, addedNames) {
        var effect = findEffect(layer, name, matchName);
        if (!effect && findEffect(layer, name, null)) {
            throw refuse("The guide has an incompatible \"" + name + "\" control.");
        }
        if (!effect) {
            effect = addNamedEffect(layer, matchName, name);
            if (addedNames) addedNames.push(name);
            if (defaultValue !== undefined) effect.property(1).setValue(defaultValue);
        }
        return effect;
    }

    function validateDriverControls(controller) {
        if (!driverControlSequenceIsSafe(controller)) {
            throw refuse("The guide has duplicate or missing Driver controls.");
        }
        var effects = driverEffects(controller);
        for (var i = 0; i < effects.length; i++) {
            if (effectIsAnimated(effects[i])) throw refuse("The guide's Driver controls are animated.");
        }
    }

    function validateUpdateControlIdentity(controller, members, instanceId) {
        var names = [RANGE_NAME];
        for (var o = 0; o < OPTION_DEFS.length; o++) names.push(OPTION_DEFS[o].name);
        for (var p = 0; p < PROPERTY_DEFS.length; p++) names.push(PROPERTY_DEFS[p].effectName);
        for (var n = 0; n < names.length; n++) {
            if (effectMatchCount(controller, names[n], null) > 1) {
                throw refuse("The guide has duplicate \"" + names[n] + "\" controls.");
            }
        }
        for (var i = 0; i < members.length; i++) {
            if (effectMatchCount(members[i], targetLinkName(members[i], instanceId), LAYER_CONTROL) > 1) {
                throw refuse(members[i].name + " has duplicate ProxRig links.");
            }
        }
    }

    function setLayerControl(effect, layer) {
        effect.property(1).setValue(layer.index);
    }

    function layerFromControl(effect, comp) {
        if (!effect) return null;
        try {
            var value = effect.property(1).value;
            if (value && value.index) return value;
            if (typeof value === "number" && value >= 1 && value <= comp.numLayers) return comp.layer(value);
        } catch (error) {}
        return null;
    }

    // AE 26.5 re-points a Layer Control to its own layer when the linked
    // layer is deleted, so a self-reference means "deleted".
    function controllerDrivers(controller, comp) {
        var effects = driverEffects(controller);
        var drivers = [];
        for (var i = 0; i < effects.length; i++) {
            var layer = layerFromControl(effects[i], comp);
            if (layer && !isCameraOrLight(layer) && !sameLayer(layer, controller)) drivers.push(layer);
        }
        return drivers;
    }

    function driverControlSnapshot(controller) {
        var effects = driverEffects(controller);
        var snapshot = [];
        for (var i = 0; i < effects.length; i++) {
            snapshot.push({ name: effects[i].name, value: effects[i].property(1).value });
        }
        return snapshot;
    }

    // Removes Driver controls numbered from `first` upward. References are
    // reacquired by name because removal invalidates held effect objects.
    function removeDriverControlsFrom(controller, first) {
        for (var i = first; ; i++) {
            var effect = findEffect(controller, DRIVER_PREFIX + i, LAYER_CONTROL);
            if (!effect) break;
            effect.remove();
        }
    }

    function restoreDriverControls(controller, snapshot) {
        removeDriverControlsFrom(controller, 1);
        for (var i = 0; i < snapshot.length; i++) {
            var restored = addNamedEffect(controller, LAYER_CONTROL, snapshot[i].name);
            restored.property(1).setValue(snapshot[i].value);
        }
    }

    function effectOrderSnapshot(controller) {
        var effects = effectParade(controller);
        var snapshot = [];
        if (!effects) return snapshot;
        for (var i = 1; i <= effects.numProperties; i++) {
            var effect = effects.property(i);
            var occurrence = 1;
            for (var previous = 1; previous < i; previous++) {
                var earlier = effects.property(previous);
                if (earlier.name === effect.name && earlier.matchName === effect.matchName) occurrence++;
            }
            snapshot.push({ name: effect.name, matchName: effect.matchName, occurrence: occurrence });
        }
        return snapshot;
    }

    function findEffectOccurrence(layer, name, matchName, occurrence) {
        var effects = effectParade(layer);
        if (!effects) return null;
        var seen = 0;
        for (var i = 1; i <= effects.numProperties; i++) {
            var effect = effects.property(i);
            if (effect.name === name && effect.matchName === matchName) {
                seen++;
                if (seen === occurrence) return effect;
            }
        }
        return null;
    }

    function restoreEffectOrder(controller, snapshot) {
        for (var i = snapshot.length - 1; i >= 0; i--) {
            var effect = findEffectOccurrence(controller, snapshot[i].name,
                snapshot[i].matchName, snapshot[i].occurrence);
            if (effect) effect.moveTo(1);
        }
    }

    function orderControllerEffects(controller, propertyIds, driverCount) {
        var ordered = [{ name: RANGE_NAME, matchName: SLIDER }];
        var i;
        for (i = 0; i < OPTION_DEFS.length; i++) {
            ordered.push({ name: OPTION_DEFS[i].name, matchName: OPTION_DEFS[i].matchName });
        }
        for (i = 0; i < propertyIds.length; i++) {
            var definition = propertyDef(propertyIds[i]);
            ordered.push({ name: definition.effectName, matchName: definition.effectMatchName });
        }
        for (i = 1; i <= driverCount; i++) ordered.push({ name: DRIVER_PREFIX + i, matchName: LAYER_CONTROL });
        // Move each control to the top in reverse order, reacquiring every
        // reference because moveTo invalidates the others.
        for (i = ordered.length - 1; i >= 0; i--) {
            try {
                findEffect(controller, ordered[i].name, ordered[i].matchName).moveTo(1);
            } catch (error) {
                throw new Error("After Effects could not order the guide controls.");
            }
        }
    }

    function ensureControllerEffects(controller, drivers, propertyIds, addedNames) {
        ensureEffect(controller, RANGE_NAME, SLIDER, DEFAULT_RANGE, addedNames);
        var i;
        for (i = 0; i < OPTION_DEFS.length; i++) {
            ensureEffect(controller, OPTION_DEFS[i].name, OPTION_DEFS[i].matchName, OPTION_DEFS[i].defaultValue, addedNames);
        }
        for (i = 0; i < propertyIds.length; i++) {
            var definition = propertyDef(propertyIds[i]);
            ensureEffect(controller, definition.effectName, definition.effectMatchName,
                definition.defaultAmount, addedNames);
        }
        for (i = 0; i < drivers.length; i++) {
            setLayerControl(ensureEffect(controller, DRIVER_PREFIX + (i + 1), LAYER_CONTROL, undefined, addedNames),
                drivers[i]);
        }
        removeDriverControlsFrom(controller, drivers.length + 1);
        orderControllerEffects(controller, propertyIds, drivers.length);
    }

    // The target's link name from metadata, or from its owned expression when
    // the metadata was removed by hand.
    function targetLinkName(layer, instanceId) {
        var data = parseRigLine(layer.comment);
        if (data && data.link) return data.link;
        for (var i = 0; i < PROPERTY_DEFS.length; i++) {
            var property = targetProperty(layer, PROPERTY_DEFS[i].id);
            if (!property || !expressionOwnedBy(property.expression, instanceId, PROPERTY_DEFS[i].id)) continue;
            var expression = String(property.expression || "");
            var token = 'effect("';
            var start = expression.indexOf(token);
            if (start === -1) continue;
            start += token.length;
            var end = expression.indexOf('")(1)', start);
            if (end > start) return expression.substring(start, end);
        }
        return "";
    }

    function ensureTargetLink(layer, controller, name, addedLinks) {
        var effect = name ? findEffect(layer, name, LAYER_CONTROL) : null;
        if (!effect) {
            name = uniqueEffectName(layer, LINK_NAME);
            effect = addNamedEffect(layer, LAYER_CONTROL, name);
            addedLinks.push({ layer: layer, name: name });
        } else {
            if (effectIsAnimated(effect)) throw refuse(layer.name + " has an animated ProxRig link.");
            if (!sameLayer(layerFromControl(effect, layer.containingComp), controller)) {
                throw refuse(layer.name + " has a changed ProxRig link.");
            }
        }
        setLayerControl(effect, controller);
        return name;
    }

    // ========== VISIBLE CENTER ==========

    // Capture a stable 2D source-bounds center at Create/Update time. Keeping
    // this offset fixed avoids Scale/Rotation expression cycles. Raster-effect
    // halos are intentionally outside sourceRectAtTime and are not included.
    function twoDVisibleCenterOffset(layer, time) {
        if (is3DLayer(layer)) return [0, 0, 0];
        var rect;
        try { rect = layer.sourceRectAtTime(time, false); } catch (error) { return [0, 0, 0]; }
        if (!rect) return [0, 0, 0];
        var anchor = transformProperty(layer, "ADBE Anchor Point").valueAtTime(time, true);
        var scale = transformProperty(layer, "ADBE Scale").valueAtTime(time, true);
        var rotation = transformProperty(layer, "ADBE Rotate Z").valueAtTime(time, true);
        var dx = rect.left + rect.width / 2 - anchor[0];
        var dy = rect.top + rect.height / 2 - anchor[1];
        var sx = scale[0] / 100;
        var sy = scale[1] / 100;
        var radians = rotation * Math.PI / 180;
        var cosine = Math.cos(radians);
        var sine = Math.sin(radians);
        return [
            dx * sx * cosine - dy * sy * sine,
            dx * sx * sine + dy * sy * cosine,
            0
        ];
    }

    function parentScaleIsInvertible(layer, time) {
        var parent = null;
        try { parent = layer.parent; } catch (error) {}
        while (parent) {
            var scale = transformProperty(parent, "ADBE Scale");
            if (!scale) return false;
            var value = scale.valueAtTime(time, false);
            if (Math.abs(value[0]) < 0.0001 || Math.abs(value[1]) < 0.0001 ||
                    (is3DLayer(layer) && value.length > 2 && Math.abs(value[2]) < 0.0001)) return false;
            try { parent = parent.parent; } catch (parentError) { parent = null; }
        }
        return true;
    }

    // ========== EXPRESSION BUILDER ==========

    // Shared expression helpers. center(L,t) is a driver's world center at
    // time t: the visible-bounds center for 2D layers, the anchor for 3D.
    var EXPRESSION_HELPERS = [
        "function cl(v,a,b){return Math.max(a,Math.min(b,v));}",
        "function xyz(v){return [v[0],v[1],v.length>2?v[2]:0];}",
        "function ds(a,b){var x=a[0]-b[0],y=a[1]-b[1],z=a[2]-b[2];return Math.sqrt(x*x+y*y+z*z);}",
        "function center(L,t){try{if(!L.hasVideo)return null;var a=L.anchorPoint.valueAtTime(t);if(a.length>2)return xyz(L.toWorld(a,t));var r=L.sourceRectAtTime(t,false);return xyz(L.toWorld([r.left+r.width/2,r.top+r.height/2,0],t));}catch(e){return null;}}"
    ];

    // Distance is true XYZ distance. A 2D point is deliberately padded with
    // Z=0, while 3D targets use their anchor point rather than source bounds.
    // Any missing guide, Range, amount, or driver returns the underlying
    // value; a missing option control reads as its neutral default.
    //
    // Per target, `lag` (px, measured at Create/Update) and `seed` (-1..1)
    // are fixed literals: Delay reads the drivers `Delay * lag / Range`
    // seconds earlier, and Variation scales the amount by 1 + Variation% * seed.
    function buildExpression(config) {
        var unmove = config.kind !== "position" && config.hasMove;
        var lines = [EXPRESSION_TAG + ":" + config.instanceId + ":" + config.kind];
        lines = lines.concat(EXPRESSION_HELPERS);
        lines.push("function react(base){");
        lines.push('var C=null;try{C=effect("' + escapeExpressionString(config.linkName) + '")(1);if(C&&!C.effect)C=thisComp.layer(C);}catch(e){C=null;}');
        // A deleted guide or driver reads as the control's own layer.
        lines.push("if(!C||C.index===thisLayer.index)return base;");
        lines.push('var R,amt;try{R=Math.max(0.001,C.effect("' + RANGE_NAME + '")(1));amt=C.effect("' +
            escapeExpressionString(config.amountName) + '")(1);}catch(e){return base;}');
        // Read .value explicitly: a Property object is always truthy.
        lines.push("function opt(n){try{var p=C.effect(n)(1),v=p&&p.value!==undefined?p.value:p;return isFinite(v)?+v:0;}catch(e){return 0;}}");
        lines.push('var I=cl(opt("Inner Range"),0,R),K=opt("Combine")?1:0,vf=1+opt("Variation")/100*' +
            numberLiteral(config.seed || 0) + ";");
        lines.push('var td=time-Math.max(0,opt("Delay"))*cl(' + numberLiteral(config.lag || 0) + "/R,0,1);");
        // Strength: 1 inside Inner Range, easing out (1-u^2) to 0 at Range.
        lines.push("function fall(d){if(d<=I)return 1;var w=R-I;if(w<0.001)return 0;var u=cl((d-I)/w,0,1);return 1-u*u;}");
        // [strength, pull vector]. Nearest: the nearest driver only. Combine:
        // strengths add up to 1 and pulls add up to length 1.
        lines.push("function field(q,pts){var s=0,v=[0,0,0],bd=1e100;for(var n=0;n<pts.length;n++){var x=pts[n][0]-q[0],y=pts[n][1]-q[1],z=pts[n][2]-q[2],d=Math.sqrt(x*x+y*y+z*z),w=fall(d),u=d>0.000001?[x/d*w,y/d*w,z/d*w]:[0,0,0];if(K){s+=w;v=[v[0]+u[0],v[1]+u[1],v[2]+u[2]];}else if(d<bd){bd=d;s=w;v=u;}}if(K){s=Math.min(1,s);var m=Math.sqrt(v[0]*v[0]+v[1]*v[1]+v[2]*v[2]);if(m>1)v=[v[0]/m,v[1]/m,v[2]/m];}return [s,v[0],v[1],v[2]];}");
        if (unmove) {
            // Other reactions see the evaluated Position. Invert the owned Move
            // so every reaction measures the same pre-Move center. Move shifts
            // a layer by at most |a|, so with every driver beyond Range + |a|
            // nothing moved. Nearest mode solves per driver (the field jumps
            // between drivers), nearest to the moved point first, and keeps
            // the first solution whose nearest driver matches. AE's expression
            // engine is slow at math, so this stays lean.
            lines.push("function unmove(q,pts,a){if(!q||!pts.length||Math.abs(a)<0.000001)return q;" +
                "var dq=[],reach=R+Math.abs(a),inReach=false;for(var n=0;n<pts.length;n++){dq.push(ds(pts[n],q));if(dq[n]<reach)inReach=true;}if(!inReach)return q;" +
                "function fwd(g){var f=field(g,pts);return [g[0]+f[1]*a,g[1]+f[2]*a,g[2]+f[3]*a];}" +
                "function solve(pp){var g=[q[0],q[1],q[2]];for(var k=0;k<20;k++){var f=field(g,pp),ng=[q[0]-f[1]*a,q[1]-f[2]*a,q[2]-f[3]*a],ch=ds(ng,g);g=ng;if(ch<0.01)break;}return g;}" +
                "if(K){var g=solve(pts);return ds(fwd(g),q)<0.05?g:q;}" +
                "var tried=[];for(var t=0;t<pts.length;t++){var j=-1;for(n=0;n<pts.length;n++)if(!tried[n]&&dq[n]<reach&&(j<0||dq[n]<dq[j]))j=n;if(j<0)break;tried[j]=true;" +
                "var c=solve([pts[j]]),bi=0;for(n=1;n<pts.length;n++)if(ds(pts[n],c)<ds(pts[bi],c))bi=n;if(bi===j&&ds(fwd(c),q)<0.05)return c;}return q;}");
        }
        if (config.kind === "position") {
            lines.push("var anchor=thisLayer.hasParent?xyz(thisLayer.parent.toWorld(base)):xyz(base);");
        } else {
            // The anchor sits at Position in parent space. Reading Position
            // directly avoids thisLayer.toWorld, which would also evaluate this
            // layer's other reaction expressions every frame.
            lines.push("var anchor=null;try{var P=thisLayer.transform.position.value;anchor=thisLayer.hasParent?xyz(thisLayer.parent.toWorld(P)):xyz(P);}catch(e){}");
        }
        lines.push("var off=[" + numberLiteral(config.offset[0]) + "," + numberLiteral(config.offset[1]) + "," + numberLiteral(config.offset[2]) + "];");
        lines.push("var ov=off;try{if(thisLayer.hasParent)ov=xyz(thisLayer.parent.toWorldVec(off));}catch(e){}");
        lines.push("var me=anchor?[anchor[0]+ov[0],anchor[1]+ov[1],anchor[2]+ov[2]]:null;");
        lines.push("var pts=[];for(var i=1;i<=" + config.driverCount + ";i++){try{var L=C.effect(\"" + DRIVER_PREFIX + "\"+i)(1);if(L&&!L.toWorld)L=thisComp.layer(L);if(L.index===C.index)continue;var p=center(L,td);if(p)pts.push(p);}catch(e){}}");
        if (unmove) lines.push('try{me=unmove(me,pts,opt("Move")*vf);}catch(e){}');
        lines.push("if(!me||!pts.length)return base;");
        lines.push("var f=field(me,pts),strength=f[0];amt*=vf;");
        if (config.kind === "position") {
            lines.push("var world=[anchor[0]+f[1]*amt,anchor[1]+f[2]*amt,anchor[2]+f[3]*amt];");
            lines.push("var local=thisLayer.hasParent?thisLayer.parent.fromWorld(world):world;");
            lines.push(config.dimensions === 3 ? "return local;" : "return [local[0],local[1]];");
        } else if (config.kind === "scale") {
            lines.push("var factor=1+strength*amt/100,out=[];for(var s=0;s<base.length;s++)out.push(base[s]*factor);return out;");
        } else if (config.kind === "opacity") {
            lines.push("return cl(base+strength*amt,0,100);");
        } else {
            lines.push("return base+strength*amt;");
        }
        lines.push("}");
        lines.push("react(value);");
        return lines.join("\n");
    }

    function setAndValidateExpression(property, expression) {
        property.expression = expression;
        property.expressionEnabled = true;
        var error = "";
        try { error = property.expressionError; } catch (readError) {}
        if (error) throw new Error(error);
    }

    // `target` carries the per-target literals: offset, lag, seed.
    function applyReaction(property, id, instanceId, linkName, propertyIds, driverCount, target) {
        var definition = propertyDef(id);
        setAndValidateExpression(property, buildExpression({
            instanceId: instanceId,
            kind: id,
            linkName: linkName,
            amountName: definition.effectName,
            hasMove: arrayIndexOf(propertyIds, "position") !== -1,
            driverCount: driverCount,
            dimensions: property.value.length === 3 ? 3 : 2,
            offset: target.offset,
            lag: target.lag,
            seed: target.seed
        }));
    }

    function newSeed() {
        return Math.round((Math.random() * 2 - 1) * 1000) / 1000;
    }

    // Measures each target's distance (px) from its pre-Move center to the
    // nearest driver at `time`. Scripts have no toWorld, so a temporary
    // expression on a slider on the guide does the math and is then removed.
    // Owned Position expressions are switched off while measuring; callers
    // re-apply them. Returns 0 for a target it cannot measure.
    function measureLags(controller, targets, offsets, drivers, time) {
        var lags = [];
        var probeName = uniqueEffectName(controller, "ProxRig measure");
        addNamedEffect(controller, SLIDER, probeName);
        try {
            var driverIndexes = [];
            for (var d = 0; d < drivers.length; d++) driverIndexes.push(drivers[d].index);
            for (var i = 0; i < targets.length; i++) {
                var position = targetProperty(targets[i], "position");
                if (position && expressionIsOurs(position)) position.expressionEnabled = false;
                var slider = findEffect(controller, probeName, SLIDER).property(1);
                slider.expression = EXPRESSION_HELPERS.join("\n") + "\n" +
                    "var T=thisComp.layer(" + targets[i].index + "),P=T.transform.position.value;" +
                    "var a=T.hasParent?xyz(T.parent.toWorld(P)):xyz(P),off=[" + offsets[i].join(",") + "],ov=off;" +
                    "try{if(T.hasParent)ov=xyz(T.parent.toWorldVec(off));}catch(e){}" +
                    "var me=[a[0]+ov[0],a[1]+ov[1],a[2]+ov[2]],best=1e100,ix=[" + driverIndexes.join(",") + "];" +
                    "for(var n=0;n<ix.length;n++){var p=center(thisComp.layer(ix[n]),time);if(p)best=Math.min(best,ds(p,me));}" +
                    "best<1e99?best:0;";
                var lag = 0;
                try {
                    if (!slider.expressionError) lag = slider.valueAtTime(time, false);
                } catch (readError) {}
                lags.push(isFinite(lag) && lag > 0 ? Math.round(lag * 1000) / 1000 : 0);
            }
        } finally {
            removeEffect(findEffect(controller, probeName, SLIDER));
        }
        return lags;
    }

    // ========== VALIDATION ==========

    function validateDrivers(comp, drivers) {
        if (!drivers || drivers.length === 0) throw refuse("Set drivers first.");
        for (var i = 0; i < drivers.length; i++) {
            var inComp = false;
            try { inComp = drivers[i].containingComp.id === comp.id; } catch (compError) {}
            if (!inComp) throw refuse("A driver was deleted. Set drivers again.");
            if (isCameraOrLight(drivers[i])) throw refuse(drivers[i].name + " can't be a driver.");
            var data = parseRigLine(drivers[i].comment);
            if (data && data.role === "controller") throw refuse("A ProxRig guide can't be a driver.");
        }
    }

    function validateTarget(layer, drivers, propertyIds, instanceId, time) {
        if (layer.locked) throw refuse(layer.name + " is locked.");
        if (isCameraOrLight(layer)) throw refuse(layer.name + " can't be a target.");
        if (layerInArray(drivers, layer)) throw refuse(layer.name + " is a driver and a target.");
        var existingId = layerRigId(layer);
        if (existingId && existingId !== instanceId) throw refuse(layer.name + " belongs to another reaction.");
        if (layerHasConflictingOwnedExpression(layer, instanceId)) throw refuse(layer.name + " has a damaged reaction.");
        var parade = effectParade(layer);
        var canAdd = false;
        try { canAdd = parade && parade.canAddProperty(LAYER_CONTROL); } catch (error) {}
        var data = parseRigLine(layer.comment);
        var link = data && data.link ? findEffect(layer, data.link, LAYER_CONTROL) : null;
        if (!link && !canAdd) throw refuse(layer.name + " can't hold the ProxRig link.");
        for (var i = 0; i < propertyIds.length; i++) {
            var label = propertyDef(propertyIds[i]).label;
            var property = targetProperty(layer, propertyIds[i]);
            if (!property || !property.canSetExpression) throw refuse(layer.name + " can't react with " + label + ".");
            if (propertyIds[i] === "position" && property.dimensionsSeparated) {
                throw refuse(layer.name + " has separated Position.");
            }
            var expression = String(property.expression || "");
            if (expression && !expressionOwnedBy(expression, instanceId, propertyIds[i])) {
                throw refuse(layer.name + " has a " + label + " expression.");
            }
        }
        if (arrayIndexOf(propertyIds, "position") !== -1 && !parentScaleIsInvertible(layer, time)) {
            throw refuse(layer.name + " has a parent at 0% Scale.");
        }
    }

    function propertySnapshot(layer, id) {
        var property = targetProperty(layer, id);
        if (!property) return null;
        return {
            property: property,
            expression: String(property.expression || ""),
            enabled: property.expressionEnabled
        };
    }

    function restorePropertySnapshot(snapshot) {
        if (!snapshot) return;
        try {
            snapshot.property.expression = snapshot.expression;
            snapshot.property.expressionEnabled = snapshot.enabled;
        } catch (error) {}
    }

    function selectLayers(comp, layers) {
        for (var i = 1; i <= comp.numLayers; i++) {
            try { comp.layer(i).selected = false; } catch (deselectError) {}
        }
        for (i = 0; i < layers.length; i++) {
            try { layers[i].selected = true; } catch (error) {}
        }
    }

    // ========== CREATE / UPDATE ==========

    function createRig(comp, drivers, targets, propertyIds) {
        validateDrivers(comp, drivers);
        if (!targets || targets.length === 0) throw refuse("Select targets.");
        if (!propertyIds || propertyIds.length === 0) throw refuse("Choose at least one reaction.");
        var instanceId = newInstanceId(comp);
        var i;
        var p;
        for (i = 0; i < targets.length; i++) validateTarget(targets[i], drivers, propertyIds, instanceId, comp.time);
        var snapshots = [];
        var originalComments = [];
        for (i = 0; i < targets.length; i++) {
            originalComments.push({ layer: targets[i], comment: String(targets[i].comment || "") });
            for (p = 0; p < propertyIds.length; p++) snapshots.push(propertySnapshot(targets[i], propertyIds[p]));
        }
        var controller = null;
        var addedLinks = [];
        withUndoGroup("Create ProxRig reaction", function () {
            try {
                controller = comp.layers.addShape();
                controller.name = uniqueLayerName(comp, CONTROL_NAME);
                controller.guideLayer = true;
                controller.comment = buildRigLine({ id: instanceId, role: "controller", props: propertyIds });
                ensureControllerEffects(controller, drivers, propertyIds, null);
                var offsets = [];
                var links = [];
                for (i = 0; i < targets.length; i++) {
                    offsets.push(twoDVisibleCenterOffset(targets[i], comp.time));
                    links.push(ensureTargetLink(targets[i], controller, "", addedLinks));
                }
                var lags = measureLags(controller, targets, offsets, drivers, comp.time);
                for (i = 0; i < targets.length; i++) {
                    var target = { offset: offsets[i], lag: lags[i], seed: newSeed() };
                    for (p = 0; p < propertyIds.length; p++) {
                        applyReaction(targetProperty(targets[i], propertyIds[p]), propertyIds[p],
                            instanceId, links[i], propertyIds, drivers.length, target);
                    }
                    writeTargetData(targets[i], instanceId, links[i], propertyIds, target);
                    faultPoint("create");
                }
                selectLayers(comp, [controller]);
            } catch (error) {
                for (var s = snapshots.length - 1; s >= 0; s--) restorePropertySnapshot(snapshots[s]);
                for (var c = 0; c < originalComments.length; c++) {
                    try { originalComments[c].layer.comment = originalComments[c].comment; } catch (commentError) {}
                }
                for (var a = 0; a < addedLinks.length; a++) {
                    removeEffect(findEffect(addedLinks[a].layer, addedLinks[a].name, LAYER_CONTROL));
                }
                try { if (controller) controller.remove(); } catch (controllerError) {}
                throw error;
            }
        });
        return { id: instanceId, controller: controller, count: targets.length };
    }

    function writeTargetData(layer, instanceId, linkName, propertyIds, target) {
        writeRigData(layer, {
            id: instanceId,
            role: "target",
            linkName: linkName,
            props: propertyIds,
            offset: target.offset,
            lag: target.lag,
            seed: target.seed
        });
    }

    // Rebuilds one rig with `drivers` and `propertyIds`. `additions` are new
    // target layers joining the rig; existing targets keep their seed.
    function updateRig(comp, instanceId, drivers, propertyIds, additions) {
        var controllers = findControllers(comp, instanceId);
        if (controllers.length > 1) throw refuse("This reaction has duplicate guides. Use Remove.");
        if (controllers.length === 0) throw refuse("The guide is missing. Use Remove.");
        var controller = controllers[0];
        var members = findRigMembers(comp, instanceId);
        if (members.length === 0) throw refuse("No targets remain. Use Remove.");
        var existingCount = members.length;
        for (var n = 0; additions && n < additions.length; n++) {
            if (!layerInArray(members, additions[n])) members.push(additions[n]);
        }
        validateDrivers(comp, drivers);
        validateDriverControls(controller);
        validateUpdateControlIdentity(controller, members, instanceId);
        if (!propertyIds || propertyIds.length === 0) throw refuse("Choose at least one reaction.");
        var i;
        var p;
        for (i = 0; i < members.length; i++) validateTarget(members[i], drivers, propertyIds, instanceId, comp.time);
        var snapshots = [];
        var originalComments = [];
        var addedLinks = [];
        var addedControls = [];
        var controllerComment = String(controller.comment || "");
        var oldDriverControls = driverControlSnapshot(controller);
        var oldEffectOrder = effectOrderSnapshot(controller);
        for (i = 0; i < members.length; i++) {
            originalComments.push({ layer: members[i], comment: String(members[i].comment || "") });
            for (p = 0; p < PROPERTY_DEFS.length; p++) snapshots.push(propertySnapshot(members[i], PROPERTY_DEFS[p].id));
        }
        withUndoGroup("Update ProxRig reaction", function () {
            var wasLocked = controller.locked;
            try {
                if (wasLocked) controller.locked = false;
                ensureControllerEffects(controller, drivers, propertyIds, addedControls);
                var offsets = [];
                var links = [];
                var seeds = [];
                for (i = 0; i < members.length; i++) {
                    var data = parseRigLine(members[i].comment);
                    var seed = data && data.seed !== undefined ? parseFloat(data.seed) : NaN;
                    seeds.push(isFinite(seed) ? seed : newSeed());
                    offsets.push(twoDVisibleCenterOffset(members[i], comp.time));
                    links.push(ensureTargetLink(members[i], controller, targetLinkName(members[i], instanceId), addedLinks));
                }
                var lags = measureLags(controller, members, offsets, drivers, comp.time);
                for (i = 0; i < members.length; i++) {
                    var target = { offset: offsets[i], lag: lags[i], seed: seeds[i] };
                    for (p = 0; p < PROPERTY_DEFS.length; p++) {
                        var id = PROPERTY_DEFS[p].id;
                        var property = targetProperty(members[i], id);
                        if (!property) continue;
                        if (arrayIndexOf(propertyIds, id) !== -1) {
                            applyReaction(property, id, instanceId, links[i], propertyIds, drivers.length, target);
                        } else if (expressionOwnedBy(property.expression, instanceId, id)) {
                            property.expression = "";
                        }
                    }
                    writeTargetData(members[i], instanceId, links[i], propertyIds, target);
                    faultPoint("update");
                }
                writeRigData(controller, { id: instanceId, role: "controller", props: propertyIds });
                for (p = 0; p < PROPERTY_DEFS.length; p++) {
                    if (arrayIndexOf(propertyIds, PROPERTY_DEFS[p].id) === -1) {
                        removeEffect(findEffect(controller, PROPERTY_DEFS[p].effectName, PROPERTY_DEFS[p].effectMatchName));
                    }
                }
                selectLayers(comp, [controller]);
            } catch (error) {
                for (var s = snapshots.length - 1; s >= 0; s--) restorePropertySnapshot(snapshots[s]);
                for (var c = 0; c < originalComments.length; c++) {
                    try { originalComments[c].layer.comment = originalComments[c].comment; } catch (commentError) {}
                }
                try { controller.comment = controllerComment; } catch (controllerCommentError) {}
                for (var a = 0; a < addedLinks.length; a++) {
                    removeEffect(findEffect(addedLinks[a].layer, addedLinks[a].name, LAYER_CONTROL));
                }
                for (a = 0; a < addedControls.length; a++) removeEffect(findEffect(controller, addedControls[a], null));
                try { restoreDriverControls(controller, oldDriverControls); } catch (driverRestoreError) {}
                try { restoreEffectOrder(controller, oldEffectOrder); } catch (orderRestoreError) {}
                throw error;
            } finally {
                try { controller.locked = wasLocked; } catch (lockError) {}
            }
        });
        return { controller: controller, count: members.length, added: members.length - existingCount };
    }

    // ========== REMOVE ==========

    function clearOwnedExpressions(layer, instanceId) {
        var removed = 0;
        for (var i = 0; i < PROPERTY_DEFS.length; i++) {
            var property = targetProperty(layer, PROPERTY_DEFS[i].id);
            if (property && expressionOwnedBy(property.expression, instanceId, PROPERTY_DEFS[i].id)) {
                property.expression = "";
                removed++;
            }
        }
        return removed;
    }

    // Deletes the target's link when it is unambiguous, unanimated, and points
    // to the guide, to no layer, or to the target itself (AE's reading of a
    // deleted guide). Returns 1 when it is kept.
    function removeOwnedLink(layer, name, controller) {
        if (!name) return 0;
        var count = effectMatchCount(layer, name, LAYER_CONTROL);
        if (count === 0) return 0;
        var effect = count === 1 ? findEffect(layer, name, LAYER_CONTROL) : null;
        if (!effect || effectIsAnimated(effect)) return 1;
        var linked = layerFromControl(effect, layer.containingComp);
        if (linked && !sameLayer(linked, controller) && !sameLayer(linked, layer)) return 1;
        try {
            effect.remove();
            return 0;
        } catch (removeError) {}
        return 1;
    }

    // Works on complete and damaged rigs. With `onlyTargets`, removes just
    // those targets and keeps the guide, unless they are all of its targets.
    // Duplicate guides and guides with user content are detached, not deleted.
    function removeRig(comp, instanceId, onlyTargets) {
        var controllers = findControllers(comp, instanceId);
        var controller = controllers.length === 1 ? controllers[0] : null;
        var members = findRigMembers(comp, instanceId);
        var partial = false;
        if (onlyTargets) {
            var chosen = [];
            for (var m = 0; m < members.length; m++) {
                if (layerInArray(onlyTargets, members[m])) chosen.push(members[m]);
            }
            partial = chosen.length < members.length;
            members = chosen;
        }
        if (partial) controllers = [];
        var removed = 0;
        var linksKept = 0;
        for (var i = 0; i < members.length; i++) {
            var wasLocked = members[i].locked;
            try {
                if (wasLocked) members[i].locked = false;
                var linkName = targetLinkName(members[i], instanceId);
                removed += clearOwnedExpressions(members[i], instanceId);
                linksKept += removeOwnedLink(members[i], linkName, controller);
                clearRigData(members[i]);
            } finally {
                try { members[i].locked = wasLocked; } catch (lockError) {}
            }
        }
        var controlsKept = 0;
        for (var c = 0; c < controllers.length; c++) {
            var guide = controllers[c];
            var guideLocked = guide.locked;
            var kept = false;
            try {
                if (guideLocked) guide.locked = false;
                if (controllers.length > 1 || controllerHasUserContent(guide)) {
                    clearRigData(guide);
                    kept = true;
                } else {
                    guide.remove();
                }
            } catch (guideError) {
                try { clearRigData(guide); } catch (detachError) {}
                kept = true;
            } finally {
                if (kept) {
                    controlsKept++;
                    try { guide.locked = guideLocked; } catch (lockError) {}
                }
            }
        }
        if (members.length > 0) selectLayers(comp, members);
        return {
            layers: members.length,
            partial: partial,
            expressions: removed,
            controlsKept: controlsKept,
            linksKept: linksKept
        };
    }

    // ========== BAKE ==========

    function valueDistance(first, second) {
        if (first instanceof Array) {
            if (!(second instanceof Array) || first.length !== second.length) return 1000000000;
            var sum = 0;
            for (var i = 0; i < first.length; i++) {
                var difference = first[i] - second[i];
                sum += difference * difference;
            }
            return Math.sqrt(sum);
        }
        return Math.abs(first - second);
    }

    function interpolateValue(first, second, amount) {
        if (!(first instanceof Array)) return first + (second - first) * amount;
        var value = [];
        for (var i = 0; i < first.length; i++) value.push(first[i] + (second[i] - first[i]) * amount);
        return value;
    }

    // Ramer-Douglas-Peucker over time: keeps the samples needed to reproduce
    // the curve within tolerance with linear keys. Static curves keep one.
    function reducedSampleIndexes(times, values, tolerance) {
        if (values.length <= 1) return [0];
        var isStatic = true;
        var i;
        for (i = 1; i < values.length; i++) {
            if (valueDistance(values[0], values[i]) > tolerance) {
                isStatic = false;
                break;
            }
        }
        if (isStatic) return [0];
        var keep = [];
        for (i = 0; i < values.length; i++) keep.push(false);
        keep[0] = true;
        keep[values.length - 1] = true;
        var stack = [[0, values.length - 1]];
        while (stack.length > 0) {
            var range = stack.pop();
            var start = range[0];
            var end = range[1];
            var duration = times[end] - times[start];
            var largestError = -1;
            var largestIndex = -1;
            for (var sample = start + 1; sample < end; sample++) {
                var fraction = duration <= 0 ? 0 : (times[sample] - times[start]) / duration;
                var error = valueDistance(values[sample], interpolateValue(values[start], values[end], fraction));
                if (error > largestError) {
                    largestError = error;
                    largestIndex = sample;
                }
            }
            if (largestIndex >= 0 && largestError > tolerance) {
                keep[largestIndex] = true;
                stack.push([start, largestIndex]);
                stack.push([largestIndex, end]);
            }
        }
        var indexes = [];
        for (i = 0; i < keep.length; i++) if (keep[i]) indexes.push(i);
        return indexes;
    }

    function propertyHasKeyInRange(property, start, end) {
        for (var i = 1; i <= property.numKeys; i++) {
            var time = property.keyTime(i);
            if (time >= start - 0.0001 && time <= end + 0.0001) return true;
        }
        return false;
    }

    function workAreaTimes(comp) {
        var start = comp.workAreaStart;
        var end = start + comp.workAreaDuration;
        var times = [];
        var frame = comp.frameDuration;
        if (!(frame > 0)) frame = 1 / 30;
        var count = Math.max(1, Math.floor((end - start) / frame + 0.0001));
        if (count + 1 > MAX_BAKE_SAMPLES) throw refuse("The work area is too long to bake.");
        for (var i = 0; i <= count; i++) times.push(start + i * frame);
        if (times[times.length - 1] < end - 0.0001) times.push(end);
        return times;
    }

    function bakeCandidate(property, id, times) {
        if (propertyHasKeyInRange(property, times[0], times[times.length - 1])) {
            throw refuse(propertyDef(id).label + " has keys in the work area.");
        }
        var values = [];
        for (var i = 0; i < times.length; i++) values.push(copyValue(property.valueAtTime(times[i], false)));
        return {
            property: property,
            times: times,
            values: values,
            tolerance: propertyDef(id).tolerance,
            expression: String(property.expression || ""),
            expressionEnabled: property.expressionEnabled,
            originalValue: copyValue(property.valueAtTime(times[0], true)),
            originalKeyCount: property.numKeys
        };
    }

    function removeKeysInRange(property, start, end) {
        for (var i = property.numKeys; i >= 1; i--) {
            var time = property.keyTime(i);
            if (time >= start - 0.0001 && time <= end + 0.0001) property.removeKey(i);
        }
    }

    function keyIndexAtTime(property, time) {
        if (property.numKeys < 1) return 0;
        var index = property.nearestKeyIndex(time);
        return Math.abs(property.keyTime(index) - time) <= 0.0001 ? index : 0;
    }

    function configureLinearKeys(property, times, values) {
        for (var i = 0; i < times.length; i++) {
            var index = keyIndexAtTime(property, times[i]);
            if (!index) continue;
            property.setInterpolationTypeAtKey(index, KeyframeInterpolationType.LINEAR, KeyframeInterpolationType.LINEAR);
            if (property.isSpatial && values[i] instanceof Array) {
                var incoming = [];
                var outgoing = [];
                for (var d = 0; d < values[i].length; d++) {
                    incoming.push(i > 0 ? (values[i - 1][d] - values[i][d]) / 3 : 0);
                    outgoing.push(i < values.length - 1 ? (values[i + 1][d] - values[i][d]) / 3 : 0);
                }
                try {
                    property.setSpatialContinuousAtKey(index, false);
                    property.setSpatialAutoBezierAtKey(index, false);
                    property.setSpatialTangentsAtKey(index, incoming, outgoing);
                } catch (spatialError) {}
            }
        }
    }

    function writeBakeCandidate(plan, indexes) {
        var property = plan.property;
        property.expression = "";
        if (indexes.length === 1 && plan.originalKeyCount === 0) {
            property.setValue(plan.values[indexes[0]]);
            return 0;
        }
        if (indexes.length === 1) indexes = [0, plan.times.length - 1];
        var times = [];
        var values = [];
        for (var i = 0; i < indexes.length; i++) {
            times.push(plan.times[indexes[i]]);
            values.push(plan.values[indexes[i]]);
        }
        property.setValuesAtTimes(times, values);
        configureLinearKeys(property, times, values);
        return times.length;
    }

    function bakedValuesMatch(plan) {
        for (var i = 0; i < plan.times.length; i++) {
            if (valueDistance(plan.property.valueAtTime(plan.times[i], false), plan.values[i]) > plan.tolerance + 0.05) return false;
        }
        return true;
    }

    function restoreBakeCandidate(plan) {
        removeKeysInRange(plan.property, plan.times[0], plan.times[plan.times.length - 1]);
        if (plan.originalKeyCount === 0) {
            try { plan.property.setValue(plan.originalValue); } catch (valueError) {}
        }
        plan.property.expression = plan.expression;
        plan.property.expressionEnabled = plan.expressionEnabled;
    }

    function bakePlansForRig(comp, instanceId, times) {
        var members = findRigMembers(comp, instanceId);
        var plans = [];
        for (var i = 0; i < members.length; i++) {
            for (var p = 0; p < PROPERTY_DEFS.length; p++) {
                var property = targetProperty(members[i], PROPERTY_DEFS[p].id);
                if (property && expressionOwnedBy(property.expression, instanceId, PROPERTY_DEFS[p].id)) {
                    plans.push(bakeCandidate(property, PROPERTY_DEFS[p].id, times));
                }
            }
        }
        if (plans.length === 0) throw refuse("No live reactions found.");
        return plans;
    }

    function bakePlans(plans) {
        var applied = [];
        var keys = 0;
        try {
            for (var i = 0; i < plans.length; i++) {
                var plan = plans[i];
                applied.push(plan);
                var written = writeBakeCandidate(plan, reducedSampleIndexes(plan.times, plan.values, plan.tolerance));
                keys += written;
                if (!bakedValuesMatch(plan)) {
                    // The reduced keys drifted: fall back to one key per frame.
                    removeKeysInRange(plan.property, plan.times[0], plan.times[plan.times.length - 1]);
                    if (plan.originalKeyCount === 0) plan.property.setValue(plan.originalValue);
                    var dense = [];
                    for (var d = 0; d < plan.times.length; d++) dense.push(d);
                    keys += writeBakeCandidate(plan, dense) - written;
                    if (!bakedValuesMatch(plan)) throw new Error("After Effects could not reproduce the reaction.");
                }
                faultPoint("bake");
            }
        } catch (error) {
            for (var r = applied.length - 1; r >= 0; r--) restoreBakeCandidate(applied[r]);
            throw error;
        }
        return keys;
    }

    function withLayersUnlocked(layers, callback) {
        var states = [];
        for (var i = 0; i < layers.length; i++) {
            states.push({ layer: layers[i], locked: layers[i].locked });
            if (layers[i].locked) layers[i].locked = false;
        }
        try {
            return callback();
        } finally {
            for (i = 0; i < states.length; i++) {
                try { states[i].layer.locked = states[i].locked; } catch (lockError) {}
            }
        }
    }

    // Bakes one complete rig over the work area and detaches it. Validation
    // and sampling happen before the undo group; the caller confirms first.
    function bakeRig(comp, instanceId, plans) {
        var result = { keys: 0, properties: plans.length, cleanup: null };
        withUndoGroup("Bake ProxRig reaction", function () {
            withLayersUnlocked(findRigMembers(comp, instanceId), function () {
                result.keys = bakePlans(plans);
                result.cleanup = removeRig(comp, instanceId);
            });
        });
        return result;
    }

    function samePropertyIds(first, second) {
        if (first.length !== second.length) return false;
        for (var i = 0; i < first.length; i++) {
            if (first[i] !== second[i]) return false;
        }
        return true;
    }

    function rigStructureIsComplete(comp, instanceId) {
        var controllers = findControllers(comp, instanceId);
        var members = findRigMembers(comp, instanceId);
        if (controllers.length !== 1 || members.length === 0) return false;
        var controller = controllers[0];
        var propertyIds = propertyIdsFromData(parseRigLine(controller.comment));
        if (propertyIds.length === 0 || !driverControlSequenceIsSafe(controller) ||
                driverEffects(controller).length === 0) return false;
        if (effectMatchCount(controller, RANGE_NAME, SLIDER) !== 1) return false;
        var i;
        var p;
        for (i = 0; i < OPTION_DEFS.length; i++) {
            if (effectMatchCount(controller, OPTION_DEFS[i].name, null) > 1) return false;
        }
        for (p = 0; p < propertyIds.length; p++) {
            var definition = propertyDef(propertyIds[p]);
            if (effectMatchCount(controller, definition.effectName, definition.effectMatchName) !== 1) return false;
        }
        for (i = 0; i < members.length; i++) {
            var data = parseRigLine(members[i].comment);
            if (!data || data.id !== instanceId || data.role !== "target" ||
                    !samePropertyIds(propertyIdsFromData(data), propertyIds)) return false;
            var link = data.link ? findUniqueEffect(members[i], data.link, LAYER_CONTROL) : null;
            if (!link || effectIsAnimated(link) || !sameLayer(layerFromControl(link, comp), controller)) return false;
            for (p = 0; p < PROPERTY_DEFS.length; p++) {
                var property = targetProperty(members[i], PROPERTY_DEFS[p].id);
                var expected = arrayIndexOf(propertyIds, PROPERTY_DEFS[p].id) !== -1;
                var owned = property && expressionOwnedBy(property.expression, instanceId, PROPERTY_DEFS[p].id);
                if (expected !== !!owned) return false;
            }
        }
        return true;
    }

    // ========== PANEL ==========

    // Builds the panel into `win` (a docked Panel or a Window). `host` supplies
    // alert and confirm so the self-test can drive the real UI unattended.
    function buildPanel(win, host) {
        win.orientation = "column";
        win.alignChildren = ["fill", "top"];
        win.margins = 8;
        win.spacing = 6;

        var setDriversButton = win.add("button", undefined, "Set drivers");
        setDriversButton.helpTip = "Stores the selected layers as drivers.";

        // Two columns (Move/Rotate, Scale/Opacity) so the checkboxes align.
        var reactionGroup = win.add("group");
        reactionGroup.orientation = "row";
        reactionGroup.alignChildren = ["left", "top"];
        reactionGroup.spacing = 10;
        var reactionColumns = [reactionGroup.add("group"), reactionGroup.add("group")];
        for (var columnIndex = 0; columnIndex < reactionColumns.length; columnIndex++) {
            reactionColumns[columnIndex].orientation = "column";
            reactionColumns[columnIndex].alignChildren = ["left", "center"];
            reactionColumns[columnIndex].spacing = 3;
        }
        var propertyChecks = [];
        for (var p = 0; p < PROPERTY_DEFS.length; p++) {
            var check = reactionColumns[p % 2].add("checkbox", undefined, PROPERTY_DEFS[p].label);
            check.value = PROPERTY_DEFS[p].id === "scale";
            check.helpTip = PROPERTY_DEFS[p].helpTip;
            propertyChecks.push(check);
        }

        var applyButton = win.add("button", undefined, "Create");
        var secondaryRow = win.add("group");
        secondaryRow.orientation = "row";
        secondaryRow.alignChildren = ["fill", "center"];
        secondaryRow.alignment = ["fill", "top"];
        secondaryRow.spacing = 6;
        var bakeButton = secondaryRow.add("button", undefined, "Bake");
        var removeButton = secondaryRow.add("button", undefined, "Remove");
        bakeButton.alignment = ["fill", "center"];
        removeButton.alignment = ["fill", "center"];
        bakeButton.helpTip = "Replaces the reaction with keyframes over the work area.";
        removeButton.helpTip = "Removes the selected targets, or the whole reaction when its guide is selected, " +
            "and restores the original values.";

        var status = win.add("statictext", undefined, "");
        status.alignment = ["fill", "top"];

        // Drivers change only through Set drivers. `driversPending` marks
        // drivers set since the last Create or Update.
        var storedDrivers = [];
        var driversPending = false;
        var storedCompId = "";
        var contextSignature = "";

        var labelAtMousedown = null;

        function setStatus(message, details) {
            status.text = message;
            status.helpTip = details || message;
        }

        function showError(error) {
            if (error && error.proxRigRefusal) {
                setStatus(errorText(error));
            } else {
                setStatus("After Effects error.", errorText(error));
                host.alert(PANEL_NAME + ": " + errorText(error));
            }
        }

        function layerNames(layers) {
            var names = [];
            for (var i = 0; i < layers.length; i++) names.push(layers[i].name);
            return names.join(", ");
        }

        // Buttons are never disabled: a click on a disabled ScriptUI button
        // fires no mousedown, so a stale refresh would swallow the user's
        // first click. Every handler revalidates and reports refusals.
        function setSecondaryState(visible) {
            var changed = secondaryRow.visible !== visible;
            secondaryRow.visible = visible;
            if (changed) {
                win.layout.layout(true);
                win.layout.resize();
            }
        }

        function selectedLayersCopy(comp) {
            var result = [];
            var selected = comp.selectedLayers;
            for (var i = 0; i < selected.length; i++) result.push(selected[i]);
            return result;
        }

        function selectedPropertyIds() {
            var ids = [];
            for (var i = 0; i < propertyChecks.length; i++) {
                if (propertyChecks[i].value) ids.push(PROPERTY_DEFS[i].id);
            }
            return ids;
        }

        function validStoredDrivers(comp) {
            var result = [];
            for (var i = 0; i < storedDrivers.length; i++) {
                try {
                    if (storedDrivers[i].containingComp.id === comp.id) result.push(storedDrivers[i]);
                } catch (error) {}
            }
            return result;
        }

        function requiredStoredDrivers(comp) {
            var valid = validStoredDrivers(comp);
            if (valid.length !== storedDrivers.length) throw refuse("A driver was deleted. Set drivers again.");
            return valid;
        }

        function selectedTargets(comp, drivers) {
            var selected = selectedLayersCopy(comp);
            var result = [];
            for (var i = 0; i < selected.length; i++) {
                if (!layerInArray(drivers, selected[i])) result.push(selected[i]);
            }
            return result;
        }

        // Cheap signature of what the panel shows, so a refresh that changes
        // nothing does not re-sync the checkboxes over the user's click.
        function contextKey(comp, layers) {
            var key = String(comp.id) + ":";
            for (var i = 0; i < layers.length; i++) key += layers[i].index + "," + layerRigId(layers[i]) + ";";
            var ids = selectionRigIds(layers);
            if (ids.length === 1) {
                var controller = findController(comp, ids[0]);
                key += controller ? "guide:" + controller.index + ":" + effectParade(controller).numProperties : "guide:none";
                if (controller) {
                    var effects = driverEffects(controller);
                    for (i = 0; i < effects.length; i++) {
                        var driver = layerFromControl(effects[i], comp);
                        key += ":d" + (i + 1) + "=" + (driver ? driver.index : 0);
                    }
                }
            }
            return key;
        }

        function syncChecksFromRig(controller) {
            var ids = propertyIdsFromData(parseRigLine(controller.comment));
            for (var i = 0; i < PROPERTY_DEFS.length; i++) {
                propertyChecks[i].value = arrayIndexOf(ids, PROPERTY_DEFS[i].id) !== -1;
            }
        }

        // Selected layers outside any reaction join the selected rig on Update.
        function rigAdditions(layers, drivers) {
            var result = [];
            for (var i = 0; i < layers.length; i++) {
                if (!layerRigId(layers[i]) && !layerInArray(drivers, layers[i])) result.push(layers[i]);
            }
            return result;
        }

        function selectionHasGuide(layers, instanceId) {
            for (var i = 0; i < layers.length; i++) {
                var data = parseRigLine(layers[i].comment);
                if (data && data.role === "controller" && data.id === instanceId) return true;
            }
            return false;
        }

        function showRig(comp, instanceId, layers) {
            applyButton.text = "Update";
            if (!rigStructureIsComplete(comp, instanceId)) {
                setSecondaryState(true);
                setStatus("Damaged reaction selected.",
                    "This reaction is incomplete or ambiguous. Remove detaches it safely; Update and Bake are off.");
                return;
            }
            setSecondaryState(true);
            var controller = findController(comp, instanceId);
            syncChecksFromRig(controller);
            var rigDrivers = controllerDrivers(controller, comp);
            var driverCount = driverEffects(controller).length;
            var members = findRigMembers(comp, instanceId);
            var details = "Targets: " + layerNames(members) + ". Drivers: " +
                (rigDrivers.length > 0 ? layerNames(rigDrivers) : "none linked") + ".";
            if (!driversPending && rigDrivers.length !== driverCount) {
                setStatus("A driver is missing.", details + " Re-point the Driver control, or set drivers and Update.");
                return;
            }
            var drivers = driversPending ? validStoredDrivers(comp) : rigDrivers;
            var additions = rigAdditions(layers, drivers);
            var changes = [];
            if (driversPending) {
                changes.push("to " + countText(drivers.length, "driver"));
                details += " Update replaces the drivers with " + layerNames(drivers) + ".";
            }
            if (additions.length > 0) {
                changes.push("adds " + countText(additions.length, "target"));
                details += " Update adds " + layerNames(additions) + ".";
            }
            setStatus(changes.length > 0 ? "Update " + changes.join(", ") + "." :
                countText(driverCount, "driver") + " \u00b7 " + countText(members.length, "target") + ".", details);
        }

        function showNew(comp) {
            applyButton.text = "Create";
            setSecondaryState(false);
            var drivers = validStoredDrivers(comp);
            var targets = selectedTargets(comp, drivers);
            if (drivers.length === 0) {
                setStatus("Select drivers.", "Select one or more layers, then click Set drivers.");
            } else if (targets.length === 0) {
                setStatus(countText(drivers.length, "driver") + " set.",
                    "Drivers: " + layerNames(drivers) + ". Select the target layers next.");
            } else {
                setStatus(countText(drivers.length, "driver") + " \u00b7 " + countText(targets.length, "target") + " ready.",
                    "Drivers: " + layerNames(drivers) + ". Targets: " + layerNames(targets) + ".");
            }
        }

        function refreshContext(force) {
            var comp = activeComp();
            if (!comp) {
                contextSignature = "none";
                applyButton.text = "Create";
                setSecondaryState(false);
                setStatus("Open a comp.", "Open a composition, then select one or more drivers.");
                return;
            }
            var compId = String(comp.id);
            if (storedCompId !== compId) {
                storedDrivers = [];
                driversPending = false;
                storedCompId = compId;
            }
            var layers = selectedLayersCopy(comp);
            var signature = contextKey(comp, layers);
            if (!force && signature === contextSignature) return;
            contextSignature = signature;
            var context = selectionContext(comp, layers);
            if (context.mode === "rig") {
                showRig(comp, context.id, layers);
            } else if (context.mode === "old") {
                applyButton.text = "Create";
                setSecondaryState(false);
                setStatus("Old reaction found.", "Reactions made by older ProxRig versions are left untouched.");
            } else if (context.mode === "mixed") {
                applyButton.text = "Update";
                setSecondaryState(false);
                setStatus("Mixed reactions selected.", "Select layers from one reaction only.");
            } else {
                showNew(comp);
            }
        }

        // Runs a button action: refresh first, report the result, and never
        // let an error escape into ScriptUI.
        function runAction(action) {
            try {
                var comp = activeComp();
                if (!comp) throw refuse("Open a comp.");
                var outcome = action(comp, selectionContext(comp, selectedLayersCopy(comp)));
                refreshContext(true);
                if (outcome) setStatus(outcome[0], outcome[1]);
            } catch (error) {
                try { refreshContext(true); } catch (refreshError) {}
                showError(error);
            }
        }

        function cleanupDetails(cleanup) {
            var details = "";
            if (cleanup.controlsKept > 0) {
                details += " " + countText(cleanup.controlsKept, "edited guide") +
                    (cleanup.controlsKept === 1 ? " was" : " were") + " detached.";
            }
            if (cleanup.linksKept > 0) {
                details += " " + countText(cleanup.linksKept, "edited link") +
                    (cleanup.linksKept === 1 ? " remains." : " remain.");
            }
            return details;
        }

        setDriversButton.onClick = function () {
            runAction(function (comp) {
                var selected = selectedLayersCopy(comp);
                if (selected.length === 0) throw refuse("Select one or more drivers.");
                validateDrivers(comp, selected);
                storedDrivers = selected;
                driversPending = true;
                return null;
            });
        };

        applyButton.onClick = function () {
            var clickedLabel = labelAtMousedown;
            labelAtMousedown = null;
            runAction(function (comp, context) {
                // The mousedown refresh can relabel Create/Update under the
                // cursor; never run the other action for that click.
                var expected = context.mode === "rig" || context.mode === "mixed" ?
                    "Update" : "Create";
                if (clickedLabel && clickedLabel !== expected) {
                    throw refuse("Selection changed. Click " + expected + " to continue.");
                }
                var ids = selectedPropertyIds();
                var result;
                if (context.mode === "rig") {
                    if (!rigStructureIsComplete(comp, context.id)) throw refuse("Damaged reaction selected.");
                    var controller = findController(comp, context.id);
                    var drivers;
                    if (driversPending) {
                        drivers = requiredStoredDrivers(comp);
                    } else {
                        drivers = controllerDrivers(controller, comp);
                        if (drivers.length !== driverEffects(controller).length) throw refuse("A driver is missing.");
                    }
                    result = updateRig(comp, context.id, drivers, ids, rigAdditions(selectedLayersCopy(comp), drivers));
                    driversPending = false;
                    return ["Reaction updated.", countText(result.count, "target") + " updated with " +
                        countText(drivers.length, "driver") + "." +
                        (result.added > 0 ? " " + countText(result.added, "target") + " added." : "")];
                }
                if (context.mode === "old") throw refuse("Old reaction found.");
                if (context.mode === "mixed") throw refuse("Mixed reactions selected.");
                var createDrivers = requiredStoredDrivers(comp);
                result = createRig(comp, createDrivers, selectedTargets(comp, createDrivers), ids);
                driversPending = false;
                return ["Reaction created.", countText(result.count, "target") + " connected to " +
                    countText(createDrivers.length, "driver") + "."];
            });
        };

        bakeButton.onClick = function () {
            runAction(function (comp, context) {
                if (context.mode !== "rig" || !rigStructureIsComplete(comp, context.id)) {
                    throw refuse("Select one complete reaction.");
                }
                var plans = bakePlansForRig(comp, context.id, workAreaTimes(comp));
                if (!host.confirm("Bake this reaction over the work area?")) return ["Bake cancelled."];
                var result = bakeRig(comp, context.id, plans);
                return ["Reaction baked.", result.properties + (result.properties === 1 ? " property" : " properties") +
                    " with " + countText(result.keys, "keyframe") + "." + cleanupDetails(result.cleanup)];
            });
        };

        removeButton.onClick = function () {
            runAction(function (comp, context) {
                if (context.mode !== "rig") throw refuse("Select a reaction.");
                // Selected targets only, or the whole reaction when its guide
                // is selected.
                var selected = selectedLayersCopy(comp);
                var whole = selectionHasGuide(selected, context.id);
                var result = null;
                withUndoGroup("Remove ProxRig reaction", function () {
                    result = removeRig(comp, context.id, whole ? null : selected);
                });
                var details = countText(result.expressions, "expression") + " removed from " +
                    countText(result.layers, "target") + "." + cleanupDetails(result);
                if (result.partial) {
                    return [countText(result.layers, "target") + " removed.", details + " The rest of the reaction stays."];
                }
                return ["Reaction removed.", details];
            });
        };

        // A capture-phase mousedown refresh runs before the clicked control
        // updates. Never poll or listen to mouseover/mousemove.
        try {
            win.addEventListener("mousedown", function () {
                labelAtMousedown = applyButton.text;
                try { refreshContext(false); } catch (error) {}
            }, true);
        } catch (listenerError) {}

        win.onResizing = win.onResize = function () {
            try { this.layout.resize(); } catch (error) {}
        };

        win.minimumSize = [190, 180];
        refreshContext(true);
        win.layout.layout(true);
        win.layout.resize();

        return {
            win: win,
            setDriversButton: setDriversButton,
            propertyChecks: propertyChecks,
            applyButton: applyButton,
            secondaryRow: secondaryRow,
            bakeButton: bakeButton,
            removeButton: removeButton,
            status: status,
            refresh: refreshContext
        };
    }

    // ========== ENTRY POINT ==========

    if (typeof $ !== "undefined" && $.global && $.global.__PROXRIG_TEST_MODE__) {
        $.global.__PROXRIG_TEST_API__ = {
            createRig: createRig,
            updateRig: updateRig,
            removeRig: removeRig,
            bakeRig: bakeRig,
            buildPanel: buildPanel,
            findController: findController,
            findRigMembers: findRigMembers,
            layerRigId: layerRigId,
            parseRigLine: parseRigLine,
            buildRigLine: buildRigLine,
            writeRigData: writeRigData,
            clearRigData: clearRigData,
            selectionContext: selectionContext,
            rigStructureIsComplete: rigStructureIsComplete,
            controllerDrivers: controllerDrivers,
            targetProperty: targetProperty,
            findEffect: findEffect,
            workAreaTimes: workAreaTimes,
            bakePlansForRig: bakePlansForRig,
            reducedSampleIndexes: reducedSampleIndexes,
            buildExpression: buildExpression,
            expressionOwnedBy: expressionOwnedBy,
            expressionIsOurs: expressionIsOurs,
            withUndoGroup: withUndoGroup,
            setFault: function (name) { testFault = name || ""; }
        };
        return;
    }

    try {
        var panelWindow = thisObj instanceof Panel ? thisObj :
            new Window("palette", PANEL_NAME, undefined, { resizeable: true });
        buildPanel(panelWindow, {
            alert: function (message) { alert(message); },
            confirm: function (message) { return confirm(message); }
        });
        if (!(panelWindow instanceof Panel)) {
            panelWindow.center();
            panelWindow.show();
        }
    } catch (uiError) {
        alert(PANEL_NAME + ": " + errorText(uiError));
    }

})(this);
