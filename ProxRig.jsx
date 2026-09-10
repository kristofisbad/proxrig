// Run via File > Scripts > Run Script File...
// Or place in Support Files/Scripts/ScriptUI Panels and restart After Effects.
// ProxRig v9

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
    var DRIVER_PREFIX = "Driver ";
    var MAX_BAKE_SAMPLES = 20000;
    var instanceCounter = 0;

    var PROPERTY_DEFS = [
        {
            id: "position",
            label: "Move",
            effectName: "Move",
            effectMatchName: "ADBE Slider Control",
            propertyMatchName: "ADBE Position",
            defaultAmount: 50,
            tolerance: 0.1
        },
        {
            id: "scale",
            label: "Scale",
            effectName: "Scale",
            effectMatchName: "ADBE Slider Control",
            propertyMatchName: "ADBE Scale",
            defaultAmount: 30,
            tolerance: 0.05
        },
        {
            id: "rotation",
            label: "Rotate",
            effectName: "Rotate",
            effectMatchName: "ADBE Angle Control",
            propertyMatchName: "ADBE Rotate Z",
            defaultAmount: 15,
            tolerance: 0.1
        },
        {
            id: "opacity",
            label: "Opacity",
            effectName: "Opacity",
            effectMatchName: "ADBE Slider Control",
            propertyMatchName: "ADBE Opacity",
            defaultAmount: -50,
            tolerance: 0.05
        }
    ];

    // ========== GENERAL HELPERS ==========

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

    function copyArray(array) {
        var result = [];
        for (var i = 0; i < array.length; i++) result.push(array[i]);
        return result;
    }

    function copyValue(value) {
        if (!(value instanceof Array)) return value;
        return copyArray(value);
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

    function selectedPropertyIds(checkboxes) {
        var ids = [];
        for (var i = 0; i < checkboxes.length; i++) {
            if (checkboxes[i].value) ids.push(PROPERTY_DEFS[i].id);
        }
        return ids;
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
            return isCameraOrLight(layer) || layer.threeDLayer;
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

    function expressionFirstLine(expression) {
        var text = String(expression || "");
        var newline = text.indexOf("\n");
        return newline === -1 ? text : text.substring(0, newline);
    }

    function expressionIsOurs(property) {
        try {
            var expression = String(property.expression || "");
            return expression.indexOf(EXPRESSION_TAG + ":") === 0;
        } catch (error) {
            return false;
        }
    }

    function expressionInstanceId(expression) {
        var first = expressionFirstLine(expression);
        var prefix = EXPRESSION_TAG + ":";
        if (first.indexOf(prefix) !== 0) return "";
        var rest = first.substring(prefix.length);
        var colon = rest.indexOf(":");
        return colon === -1 ? "" : rest.substring(0, colon);
    }

    function expressionKind(expression) {
        var first = expressionFirstLine(expression);
        var prefix = EXPRESSION_TAG + ":";
        if (first.indexOf(prefix) !== 0) return "";
        var rest = first.substring(prefix.length);
        var colon = rest.indexOf(":");
        return colon === -1 ? "" : rest.substring(colon + 1);
    }

    function expressionOwnedBy(expression, instanceId, kind) {
        return expressionInstanceId(expression) === instanceId && expressionKind(expression) === kind;
    }

    function layerRigId(layer) {
        var data = parseRigLine(layer.comment);
        if (data) return data.id;
        var found = "";
        for (var i = 0; i < PROPERTY_DEFS.length; i++) {
            var property = targetProperty(layer, PROPERTY_DEFS[i].id);
            if (!property) continue;
            var id = expressionInstanceId(property.expression);
            if (!id) continue;
            if (found && found !== id) return "";
            found = id;
        }
        return found;
    }

    function findControllers(comp, instanceId) {
        var controllers = [];
        for (var i = 1; i <= comp.numLayers; i++) {
            var data = parseRigLine(comp.layer(i).comment);
            if (data && data.id === instanceId &&
                    data.role === "controller") {
                controllers.push(comp.layer(i));
            }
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
        return findController(comp, instanceId) !== null || findRigMembers(comp, instanceId).length > 0;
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
            if ((lines[i].indexOf("ProxRig:v") === 0 &&
                    lines[i].indexOf(RIG_LINE_PREFIX) !== 0) ||
                    lines[i].indexOf(OLD_CONTROL_PREFIX) === 0 ||
                    lines[i].indexOf(OLD_FIELD_CONTROL_PREFIX) === 0) {
                found = true;
            }
        }
        return found;
    }

    function layerHasConflictingOwnedExpression(layer, instanceId) {
        var found = false;
        for (var i = 0; i < PROPERTY_DEFS.length; i++) {
            var property = targetProperty(layer, PROPERTY_DEFS[i].id);
            if (!property || !expressionIsOurs(property)) continue;
            if (!expressionOwnedBy(property.expression, instanceId, PROPERTY_DEFS[i].id)) found = true;
        }
        return found;
    }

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
            if (effect.name === name &&
                    (!matchName || effect.matchName === matchName)) {
                count++;
            }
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

    function propertyTreeHasUserAnimation(group) {
        if (!group) return false;
        var count = 0;
        try { count = group.numProperties; } catch (countError) { return false; }
        for (var i = 1; i <= count; i++) {
            var property = null;
            try { property = group.property(i); } catch (propertyError) {}
            if (!property) continue;
            try {
                if (property.canSetExpression && property.expression) return true;
            } catch (expressionError) {}
            try { if (property.numKeys > 0) return true; } catch (keyError) {}
            if (propertyTreeHasUserAnimation(property)) return true;
        }
        return false;
    }

    function generatedControllerEffectKind(effect) {
        if (!effect) return "";
        if (effect.name === RANGE_NAME &&
                effect.matchName === "ADBE Slider Control") return RANGE_NAME;
        for (var i = 0; i < PROPERTY_DEFS.length; i++) {
            if (effect.name === PROPERTY_DEFS[i].effectName &&
                    effect.matchName === PROPERTY_DEFS[i].effectMatchName) {
                return effect.name;
            }
        }
        if (effect.name.indexOf(DRIVER_PREFIX) === 0 &&
                effect.matchName === "ADBE Layer Control") {
            var suffix = effect.name.substring(DRIVER_PREFIX.length);
            var number = parseInt(suffix, 10);
            if (number > 0 && String(number) === suffix) return effect.name;
        }
        return "";
    }

    function driverControlNumber(effect, prefix) {
        if (!effect || effect.matchName !== "ADBE Layer Control" ||
                effect.name.indexOf(prefix) !== 0) {
            return 0;
        }
        var suffix = effect.name.substring(prefix.length);
        var number = parseInt(suffix, 10);
        return number > 0 && String(number) === suffix ? number : 0;
    }

    function driverControlSequenceIsSafe(controller) {
        var effects = effectParade(controller);
        if (!effects) return true;
        var counts = [];
        var maximum = 0;
        for (var i = 1; i <= effects.numProperties; i++) {
            var number = driverControlNumber(
                effects.property(i),
                DRIVER_PREFIX
            );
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

    function generatedEffectHasUserAnimation(effect) {
        var kind = generatedControllerEffectKind(effect);
        if (!kind) return false;
        var property = null;
        try { property = effect.property(1); } catch (propertyError) {}
        if (!property) return false;
        try {
            if (property.canSetExpression && property.expression) return true;
        } catch (expressionError) {}
        try { if (property.numKeys > 0) return true; } catch (keyError) {}
        return false;
    }

    function controllerHasUserContent(controller) {
        if (!controller) return false;
        if (stripRigLine(controller.comment).replace(/^\s+|\s+$/g, "") !== "") {
            return true;
        }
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
        var seenKinds = {};
        if (effects) {
            if (!driverControlSequenceIsSafe(controller)) return true;
            for (var effectIndex = 1;
                    effectIndex <= effects.numProperties;
                    effectIndex++) {
                var kind = generatedControllerEffectKind(
                    effects.property(effectIndex)
                );
                if (!kind || seenKinds[kind]) return true;
                if (generatedEffectHasUserAnimation(
                        effects.property(effectIndex)
                    )) {
                    return true;
                }
                seenKinds[kind] = true;
            }
        }
        return propertyTreeHasUserAnimation(
            controller.property("ADBE Transform Group")
        );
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
        if (!parade) throw new Error(layer.name + " cannot hold the controls needed by ProxRig.");
        var effect = parade.addProperty(matchName);
        effect.name = name;
        return effect;
    }

    function ensureEffect(layer, name, matchName, defaultValue, addedNames) {
        var effect = findEffect(layer, name, matchName);
        var sameName = findEffect(layer, name, null);
        if (!effect && sameName) {
            throw new Error(
                "The ProxRig guide contains an incompatible \"" + name +
                "\" control. Rename or remove that user control first."
            );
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
            throw new Error(
                "The ProxRig guide has duplicate or missing Driver controls. " +
                "Remove the extra control or rebuild this damaged reaction."
            );
        }
        var effects = effectParade(controller);
        if (!effects) return;
        for (var i = 1; i <= effects.numProperties; i++) {
            var effect = effects.property(i);
            if (driverControlNumber(effect, DRIVER_PREFIX) === 0) continue;
            var property = effect.property(1);
            if (property.numKeys > 0 ||
                    String(property.expression || "") !== "") {
                throw new Error(
                    "Driver connections are animated. Remove those keys or " +
                    "expressions before changing this reaction."
                );
            }
        }
    }

    function validateUpdateControlIdentity(
        controller,
        members,
        instanceId
    ) {
        var names = [RANGE_NAME];
        for (var p = 0; p < PROPERTY_DEFS.length; p++) {
            names.push(PROPERTY_DEFS[p].effectName);
        }
        for (var n = 0; n < names.length; n++) {
            if (effectMatchCount(controller, names[n], null) > 1) {
                throw new Error(
                    "The ProxRig guide contains duplicate \"" + names[n] +
                    "\" controls. Rename the extra control before updating."
                );
            }
        }
        for (var i = 0; i < members.length; i++) {
            var data = parseRigLine(members[i].comment);
            var linkName = data && data.link ? data.link :
                linkNameFromOwnedExpression(members[i], instanceId);
            if (linkName && effectMatchCount(
                    members[i],
                    linkName,
                    "ADBE Layer Control"
                ) > 1) {
                throw new Error(
                    members[i].name + " contains duplicate ProxRig " +
                    "connections. Rename the extra control before updating."
                );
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

    function controllerDrivers(controller, comp) {
        var drivers = [];
        for (var i = 1; ; i++) {
            var effect = findEffect(controller, DRIVER_PREFIX + i, "ADBE Layer Control");
            if (!effect) break;
            var layer = layerFromControl(effect, comp);
            if (layer && !isCameraOrLight(layer)) drivers.push(layer);
        }
        return drivers;
    }

    function driverControlSnapshot(controller) {
        var snapshot = [];
        for (var i = 1; ; i++) {
            var effect = findEffect(controller, DRIVER_PREFIX + i, "ADBE Layer Control");
            if (!effect) break;
            snapshot.push({ name: effect.name, value: effect.property(1).value });
        }
        return snapshot;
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
            snapshot.push({name: effect.name, matchName: effect.matchName, occurrence: occurrence});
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
            var effect = findEffectOccurrence(
                controller,
                snapshot[i].name,
                snapshot[i].matchName,
                snapshot[i].occurrence
            );
            if (effect) effect.moveTo(1);
        }
    }

    function restoreDriverControls(controller, snapshot) {
        var i;
        for (i = 1; ; i++) {
            var current = findEffect(controller, DRIVER_PREFIX + i, "ADBE Layer Control");
            if (!current) break;
            current.remove();
        }
        for (i = 0; i < snapshot.length; i++) {
            var restored = addNamedEffect(controller, "ADBE Layer Control", snapshot[i].name);
            restored.property(1).setValue(snapshot[i].value);
        }
    }

    function moveEffectTo(effect, index) {
        try { effect.moveTo(index); } catch (error) {
            throw new Error("After Effects could not order the ProxRig guide controls safely.");
        }
    }

    function orderControllerEffects(controller, propertyIds, driverCount) {
        var ordered = [{name: RANGE_NAME, matchName: "ADBE Slider Control"}];
        var i;
        for (i = 0; i < propertyIds.length; i++) {
            var definition = propertyDef(propertyIds[i]);
            ordered.push({name: definition.effectName, matchName: definition.effectMatchName});
        }
        for (i = 1; i <= driverCount; i++) {
            ordered.push({name: DRIVER_PREFIX + i, matchName: "ADBE Layer Control"});
        }
        for (i = ordered.length - 1; i >= 0; i--) {
            moveEffectTo(
                findEffect(controller, ordered[i].name, ordered[i].matchName),
                1
            );
        }
    }

    function ensureControllerEffects(controller, drivers, propertyIds, addedNames) {
        ensureEffect(controller, RANGE_NAME, "ADBE Slider Control", 500, addedNames);
        var i;
        for (i = 0; i < propertyIds.length; i++) {
            var definition = propertyDef(propertyIds[i]);
            ensureEffect(
                controller,
                definition.effectName,
                definition.effectMatchName,
                definition.defaultAmount,
                addedNames
            );
        }
        for (i = 0; i < drivers.length; i++) {
            var driverEffect = ensureEffect(
                controller,
                DRIVER_PREFIX + (i + 1),
                "ADBE Layer Control",
                undefined,
                addedNames
            );
            setLayerControl(driverEffect, drivers[i]);
        }
        for (i = drivers.length + 1; ; i++) {
            var obsoleteDriver = findEffect(controller, DRIVER_PREFIX + i, "ADBE Layer Control");
            if (!obsoleteDriver) break;
            obsoleteDriver.remove();
        }
        orderControllerEffects(controller, propertyIds, drivers.length);
    }

    function ensureTargetLink(layer, controller, data, addedNames) {
        var name = data && data.link ? data.link : "";
        var effect = name ? findEffect(layer, name, "ADBE Layer Control") : null;
        if (!effect) {
            name = uniqueEffectName(layer, LINK_NAME);
            effect = addNamedEffect(layer, "ADBE Layer Control", name);
            if (addedNames) addedNames.push({ layer: layer, name: name });
        } else {
            var linkProperty = effect.property(1);
            if (linkProperty.numKeys > 0 ||
                    String(linkProperty.expression || "") !== "") {
                throw new Error(layer.name +
                    " has an animated or expression-controlled ProxRig connection. Update did not overwrite it.");
            }
            var linkedLayer = layerFromControl(effect, layer.containingComp);
            if (!sameLayer(linkedLayer, controller)) {
                throw new Error(layer.name +
                    " has a changed ProxRig connection. Restore it or Remove the reaction before updating.");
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
        var anchor = copyValue(transformProperty(layer, "ADBE Anchor Point").valueAtTime(time, true));
        var scale = copyValue(transformProperty(layer, "ADBE Scale").valueAtTime(time, true));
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

    // Distance is true XYZ distance. A 2D point is deliberately padded with
    // Z=0, while 3D targets use their anchor point rather than source bounds.
    function buildExpression(config) {
        var lines = [];
        lines.push(EXPRESSION_TAG + ":" + config.instanceId + ":" + config.kind);
        lines.push("var base=value,C=null;");
        lines.push('try{C=effect("' + escapeExpressionString(config.linkName) + '")(1);if(C&&!C.effect)C=thisComp.layer(C);}catch(e){C=null;}');
        lines.push("function cl(v,a,b){return Math.max(a,Math.min(b,v));}");
        lines.push("function xyz(v){return [v[0],v[1],v.length>2?v[2]:0];}");
        lines.push("function center(L){try{if(!L.hasVideo)return null;var a=L.anchorPoint;if(a.length>2)return xyz(L.toWorld(a));var r=L.sourceRectAtTime(time,false),c=[r.left+r.width/2,r.top+r.height/2,0];return xyz(L.toWorld(c));}catch(e){return null;}}");
        lines.push("function fall(d,r){var u=cl(d/r,0,1);return 1-u*u;}");
        lines.push("function near(q,pts){var bi=-1,bd=1e100;for(var n=0;n<pts.length;n++){var x=pts[n][0]-q[0],y=pts[n][1]-q[1],z=pts[n][2]-q[2],d=Math.sqrt(x*x+y*y+z*z);if(d<bd){bd=d;bi=n;}}return [bi,bd];}");
        if (config.kind !== "position") {
            // Other properties see the evaluated Position. Reverse a valid
            // owned Move result so every reaction measures the same base center.
            lines.push("function unmove(q,pts,r,a){if(!q||!pts.length||Math.abs(a)<0.000001)return q;var out=null,oe=1e100;for(var j=0;j<pts.length;j++){var g=[q[0],q[1],q[2]];for(var k=0;k<20;k++){var x=pts[j][0]-g[0],y=pts[j][1]-g[1],z=pts[j][2]-g[2],d=Math.sqrt(x*x+y*y+z*z),f=fall(d,r),ng=d>0.000001?[q[0]-x/d*f*a,q[1]-y/d*f*a,q[2]-z/d*f*a]:[q[0],q[1],q[2]],ch=Math.sqrt((ng[0]-g[0])*(ng[0]-g[0])+(ng[1]-g[1])*(ng[1]-g[1])+(ng[2]-g[2])*(ng[2]-g[2]));g=ng;if(ch<0.0001)break;}var h=near(g,pts);if(h[0]===j){x=pts[j][0]-g[0];y=pts[j][1]-g[1];z=pts[j][2]-g[2];d=Math.sqrt(x*x+y*y+z*z);f=fall(d,r);var px=g[0],py=g[1],pz=g[2];if(d>0.000001){px+=x/d*f*a;py+=y/d*f*a;pz+=z/d*f*a;}var e=Math.sqrt((px-q[0])*(px-q[0])+(py-q[1])*(py-q[1])+(pz-q[2])*(pz-q[2]));if(e<oe&&e<0.01){oe=e;out=g;}}}return out||q;}");
        }
        lines.push("if(!C){base;}else{");
        lines.push("var R=500,amt=" + numberLiteral(config.defaultAmount) + ";");
        lines.push("try{R=Math.max(0.001,C.effect(\"" + RANGE_NAME + "\")(1));}catch(e){}");
        lines.push("try{amt=C.effect(\"" + escapeExpressionString(config.amountName) + "\")(1);}catch(e){}");
        if (config.kind === "position") {
            lines.push("var anchor=thisLayer.hasParent?xyz(thisLayer.parent.toWorld(base)):xyz(base);");
        } else {
            lines.push("var anchor=null;try{anchor=xyz(thisLayer.toWorld(thisLayer.anchorPoint));}catch(e){}");
        }
        lines.push("var off=[" + numberLiteral(config.offset[0]) + "," + numberLiteral(config.offset[1]) + "," + numberLiteral(config.offset[2]) + "];");
        lines.push("var ov=off;try{if(thisLayer.hasParent)ov=xyz(thisLayer.parent.toWorldVec(off));}catch(e){}");
        lines.push("var me=anchor?[anchor[0]+ov[0],anchor[1]+ov[1],anchor[2]+ov[2]]:null;");
        lines.push("var pts=[];for(var i=1;i<=" + config.driverCount + ";i++){try{var L=C.effect(\"" + DRIVER_PREFIX + "\"+i)(1);if(L&&!L.toWorld)L=thisComp.layer(L);var p=center(L);if(p)pts.push(p);}catch(e){}}");
        if (config.kind !== "position") {
            lines.push("try{me=unmove(me,pts,R,C.effect(\"Move\")(1));}catch(e){}");
        }
        lines.push("var hit=me?near(me,pts):[-1,1e100],nearest=hit[0]>=0?pts[hit[0]]:null,best=hit[1];");
        lines.push("if(!nearest){base;}else{");
        lines.push("var strength=fall(best,R);");
        if (config.kind === "position") {
            lines.push("var dx=0,dy=0,dz=0;if(best>0.000001){dx=(nearest[0]-me[0])/best;dy=(nearest[1]-me[1])/best;dz=(nearest[2]-me[2])/best;}");
            lines.push("var world=[anchor[0]+dx*strength*amt,anchor[1]+dy*strength*amt,anchor[2]+dz*strength*amt];");
            if (config.dimensions === 3) {
                lines.push("thisLayer.hasParent?thisLayer.parent.fromWorld(world):world;");
            } else {
                lines.push("if(thisLayer.hasParent){var local=thisLayer.parent.fromWorld(world);[local[0],local[1]];}else{[world[0],world[1]];}");
            }
        } else if (config.kind === "scale") {
            lines.push("var factor=1+strength*amt/100,out=[];for(var s=0;s<base.length;s++)out.push(base[s]*factor);out;");
        } else if (config.kind === "opacity") {
            lines.push("cl(base+strength*amt,0,100);");
        } else {
            lines.push("base+strength*amt;");
        }
        lines.push("}");
        lines.push("}");
        return lines.join("\n");
    }

    function setAndValidateExpression(property, expression) {
        property.expression = expression;
        property.expressionEnabled = true;
        var error = "";
        try { error = property.expressionError; } catch (readError) {}
        if (error) throw new Error(error);
    }

    // ========== VALIDATION ==========

    function validateDrivers(comp, drivers) {
        if (!drivers || drivers.length === 0) throw new Error("Set at least one driver first.");
        for (var i = 0; i < drivers.length; i++) {
            try {
                if (drivers[i].containingComp.id !== comp.id) throw new Error();
            } catch (compError) {
                throw new Error("A saved driver is no longer in this composition.");
            }
            if (isCameraOrLight(drivers[i])) {
                throw new Error(drivers[i].name + " cannot be a driver because After Effects Layer Controls cannot link cameras or lights.");
            }
            var data = parseRigLine(drivers[i].comment);
            if (data && data.role === "controller") throw new Error("A ProxRig guide cannot be used as a driver.");
        }
    }

    function validateTarget(layer, drivers, propertyIds, instanceId, time) {
        if (layer.locked) throw new Error(layer.name + " is locked.");
        if (isCameraOrLight(layer)) throw new Error(layer.name + " cannot be a target. ProxRig supports visual AV layers only.");
        if (layerInArray(drivers, layer)) throw new Error(layer.name + " is both a driver and a target.");
        var existingId = layerRigId(layer);
        if (existingId && existingId !== instanceId) throw new Error(layer.name + " already belongs to another ProxRig reaction.");
        if (layerHasConflictingOwnedExpression(layer, instanceId)) {
            throw new Error(layer.name + " has an older or damaged ProxRig reaction. Keep or remove it before recreating.");
        }
        var parade = effectParade(layer);
        var canAdd = false;
        try { canAdd = parade && parade.canAddProperty("ADBE Layer Control"); } catch (error) {}
        var data = parseRigLine(layer.comment);
        var link = data && data.link ? findEffect(layer, data.link, "ADBE Layer Control") : null;
        if (!link && !canAdd) throw new Error(layer.name + " cannot hold the connection needed by ProxRig.");
        for (var i = 0; i < propertyIds.length; i++) {
            var property = targetProperty(layer, propertyIds[i]);
            if (!property || !property.canSetExpression) throw new Error(layer.name + " cannot react with " + propertyDef(propertyIds[i]).label + ".");
            if (propertyIds[i] === "position" && property.dimensionsSeparated) {
                throw new Error(layer.name + " uses separated Position dimensions. Join them before creating a Position reaction.");
            }
            var expression = String(property.expression || "");
            if (expression && !expressionOwnedBy(expression, instanceId, propertyIds[i])) {
                throw new Error(layer.name + " already has a user expression on " + propertyDef(propertyIds[i]).label + ".");
            }
        }
        if (arrayIndexOf(propertyIds, "position") !== -1 && !parentScaleIsInvertible(layer, time)) {
            throw new Error(layer.name + " has a parent with 0% Scale, so its Position cannot be solved safely.");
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
        for (var i = 1; i <= comp.numLayers; i++) comp.layer(i).selected = false;
        for (i = 0; i < layers.length; i++) {
            try { layers[i].selected = true; } catch (error) {}
        }
    }

    function selectController(comp, controller) {
        selectLayers(comp, [controller]);
    }

    // ========== CREATE / UPDATE ==========

    function createRig(comp, drivers, targets, propertyIds) {
        validateDrivers(comp, drivers);
        if (!targets || targets.length === 0) throw new Error("Select at least one target layer after setting the drivers.");
        if (!propertyIds || propertyIds.length === 0) throw new Error("Choose at least one reaction.");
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
                for (i = 0; i < targets.length; i++) {
                    var offset = twoDVisibleCenterOffset(targets[i], comp.time);
                    var linkName = ensureTargetLink(targets[i], controller, null, addedLinks);
                    for (p = 0; p < propertyIds.length; p++) {
                        var definition = propertyDef(propertyIds[p]);
                        var property = targetProperty(targets[i], propertyIds[p]);
                        var dimensions = property.value.length === 3 ? 3 : 2;
                        setAndValidateExpression(property, buildExpression({
                            instanceId: instanceId,
                            kind: propertyIds[p],
                            linkName: linkName,
                            amountName: definition.effectName,
                            defaultAmount: definition.defaultAmount,
                            driverCount: drivers.length,
                            dimensions: dimensions,
                            offset: offset
                        }));
                    }
                    writeRigData(targets[i], {
                        id: instanceId,
                        role: "target",
                        linkName: linkName,
                        props: propertyIds,
                        offset: offset
                    });
                }
                selectController(comp, controller);
            } catch (error) {
                for (var s = snapshots.length - 1; s >= 0; s--) restorePropertySnapshot(snapshots[s]);
                for (var c = 0; c < originalComments.length; c++) {
                    try { originalComments[c].layer.comment = originalComments[c].comment; } catch (commentError) {}
                }
                for (var a = 0; a < addedLinks.length; a++) removeEffect(findEffect(addedLinks[a].layer, addedLinks[a].name, "ADBE Layer Control"));
                try { if (controller) controller.remove(); } catch (controllerError) {}
                throw error;
            }
        });
        return { id: instanceId, controller: controller, count: targets.length };
    }

    function updateRig(comp, instanceId, drivers, propertyIds) {
        var controllerCopies = findControllers(comp, instanceId);
        if (controllerCopies.length > 1) {
            throw new Error(
                "This ProxRig reaction has duplicate guide layers. " +
                "Use Remove to detach the ambiguous copies safely."
            );
        }
        var controller = controllerCopies.length === 1 ?
            controllerCopies[0] : null;
        var members = findRigMembers(comp, instanceId);
        if (!controller) throw new Error("The ProxRig guide is missing. This reaction cannot be updated.");
        if (members.length === 0) throw new Error("No targets remain in this ProxRig reaction.");
        validateDrivers(comp, drivers);
        validateDriverControls(controller);
        validateUpdateControlIdentity(controller, members, instanceId);
        if (!propertyIds || propertyIds.length === 0) throw new Error("Choose at least one reaction.");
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
                for (i = 0; i < members.length; i++) {
                    var data = parseRigLine(members[i].comment);
                    if (!data) {
                        var recoveredLink = linkNameFromOwnedExpression(members[i], instanceId);
                        if (recoveredLink) data = { link: recoveredLink };
                    }
                    var offset = twoDVisibleCenterOffset(members[i], comp.time);
                    var linkName = ensureTargetLink(members[i], controller, data, addedLinks);
                    for (p = 0; p < PROPERTY_DEFS.length; p++) {
                        var id = PROPERTY_DEFS[p].id;
                        var property = targetProperty(members[i], id);
                        if (!property) continue;
                        if (arrayIndexOf(propertyIds, id) !== -1) {
                            setAndValidateExpression(property, buildExpression({
                                instanceId: instanceId,
                                kind: id,
                                linkName: linkName,
                                amountName: PROPERTY_DEFS[p].effectName,
                                defaultAmount: PROPERTY_DEFS[p].defaultAmount,
                                driverCount: drivers.length,
                                dimensions: property.value.length === 3 ? 3 : 2,
                                offset: offset
                            }));
                        } else if (expressionOwnedBy(property.expression, instanceId, id)) {
                            property.expression = "";
                        }
                    }
                    writeRigData(members[i], {
                        id: instanceId,
                        role: "target",
                        linkName: linkName,
                        props: propertyIds,
                        offset: offset
                    });
                }
                writeRigData(controller, { id: instanceId, role: "controller", props: propertyIds });
                for (p = 0; p < PROPERTY_DEFS.length; p++) {
                    if (arrayIndexOf(propertyIds, PROPERTY_DEFS[p].id) === -1) {
                        removeEffect(findEffect(controller, PROPERTY_DEFS[p].effectName, PROPERTY_DEFS[p].effectMatchName));
                    }
                }
                selectController(comp, controller);
            } catch (error) {
                for (var s = snapshots.length - 1; s >= 0; s--) restorePropertySnapshot(snapshots[s]);
                for (var c = 0; c < originalComments.length; c++) {
                    try { originalComments[c].layer.comment = originalComments[c].comment; } catch (commentError) {}
                }
                try { controller.comment = controllerComment; } catch (controllerCommentError) {}
                for (var a = 0; a < addedLinks.length; a++) removeEffect(findEffect(addedLinks[a].layer, addedLinks[a].name, "ADBE Layer Control"));
                for (a = 0; a < addedControls.length; a++) removeEffect(findEffect(controller, addedControls[a], null));
                try { restoreDriverControls(controller, oldDriverControls); } catch (driverRestoreError) {}
                try { restoreEffectOrder(controller, oldEffectOrder); } catch (orderRestoreError) {}
                throw error;
            } finally {
                try { controller.locked = wasLocked; } catch (lockError) {}
            }
        });
        return { controller: controller, count: members.length };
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

    function linkNameFromOwnedExpression(layer, instanceId) {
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

    function removeOwnedLink(layer, data, fallbackName, controller) {
        var name = data && data.link ? data.link : fallbackName;
        if (!name) return 0;
        var matchCount = effectMatchCount(
            layer,
            name,
            "ADBE Layer Control"
        );
        if (matchCount === 0) return 0;
        if (matchCount !== 1 || !controller) return 1;
        var effect = findUniqueEffect(layer, name, "ADBE Layer Control");
        if (!effect) return 1;
        var property = effect.property(1);
        if (property.numKeys > 0 || String(property.expression || "") !== "") {
            return 1;
        }
        var linkedLayer = layerFromControl(effect, layer.containingComp);
        if (!sameLayer(linkedLayer, controller)) return 1;
        try {
            effect.remove();
            return 0;
        } catch (removeError) {}
        return 1;
    }

    function removeRig(comp, instanceId) {
        var controllers = findControllers(comp, instanceId);
        var controller = controllers.length === 1 ? controllers[0] : null;
        var members = findRigMembers(comp, instanceId);
        var removed = 0;
        var linksKept = 0;
        for (var i = 0; i < members.length; i++) {
            var wasLocked = members[i].locked;
            try {
                if (wasLocked) members[i].locked = false;
                var data = parseRigLine(members[i].comment);
                var fallbackLink = linkNameFromOwnedExpression(members[i], instanceId);
                removed += clearOwnedExpressions(members[i], instanceId);
                linksKept += removeOwnedLink(
                    members[i],
                    data,
                    fallbackLink,
                    controller
                );
                clearRigData(members[i]);
            } finally {
                try { members[i].locked = wasLocked; } catch (lockError) {}
            }
        }
        var controlsKept = 0;
        for (var controllerIndex = 0;
                controllerIndex < controllers.length;
                controllerIndex++) {
            var currentController = controllers[controllerIndex];
            var controllerLocked = currentController.locked;
            var keptThisController = false;
            try {
                if (controllerLocked) currentController.locked = false;
                if (controllers.length > 1 ||
                        controllerHasUserContent(currentController)) {
                    clearRigData(currentController);
                    controlsKept++;
                    keptThisController = true;
                } else {
                    currentController.remove();
                }
            } catch (controllerError) {
                try {
                    clearRigData(currentController);
                    controlsKept++;
                    keptThisController = true;
                } catch (detachError) {}
            } finally {
                if (keptThisController) {
                    try { currentController.locked = controllerLocked; }
                    catch (lockError) {}
                }
            }
        }
        if (members.length > 0) selectLayers(comp, members);
        return {
            layers: members.length,
            expressions: removed,
            controlsKept: controlsKept,
            linksKept: linksKept
        };
    }

    // ========== SMART BAKE ==========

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
                var expected = interpolateValue(values[start], values[end], fraction);
                var error = valueDistance(values[sample], expected);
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
        if (count + 1 > MAX_BAKE_SAMPLES) throw new Error("The work area is too long to Keep safely. Shorten it and try again.");
        for (var i = 0; i <= count; i++) times.push(start + i * frame);
        if (times[times.length - 1] < end - 0.0001) times.push(end);
        return times;
    }

    function bakeCandidate(property, id, times) {
        if (propertyHasKeyInRange(property, times[0], times[times.length - 1])) {
            throw new Error(propertyDef(id).label + " has user keys inside the work area.");
        }
        var values = [];
        for (var i = 0; i < times.length; i++) values.push(copyValue(property.valueAtTime(times[i], false)));
        return {
            property: property,
            id: id,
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

    function selectedSamples(plan, indexes) {
        var times = [];
        var values = [];
        for (var i = 0; i < indexes.length; i++) {
            times.push(plan.times[indexes[i]]);
            values.push(plan.values[indexes[i]]);
        }
        return { times: times, values: values };
    }

    function writeBakeCandidate(plan, indexes) {
        var property = plan.property;
        property.expression = "";
        if (indexes.length === 1 && plan.originalKeyCount === 0) {
            property.setValue(plan.values[indexes[0]]);
            return 0;
        }
        if (indexes.length === 1) indexes = [0, plan.times.length - 1];
        var samples = selectedSamples(plan, indexes);
        property.setValuesAtTimes(samples.times, samples.values);
        configureLinearKeys(property, samples.times, samples.values);
        return samples.times.length;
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
        if (plans.length === 0) throw new Error("No live ProxRig properties were found.");
        return plans;
    }

    function bakePlans(plans) {
        var applied = [];
        var keys = 0;
        try {
            for (var i = 0; i < plans.length; i++) {
                var plan = plans[i];
                var indexes = reducedSampleIndexes(plan.times, plan.values, plan.tolerance);
                applied.push(plan);
                var written = writeBakeCandidate(plan, indexes);
                keys += written;
                if (!bakedValuesMatch(plan)) {
                    removeKeysInRange(plan.property, plan.times[0], plan.times[plan.times.length - 1]);
                    if (plan.originalKeyCount === 0) plan.property.setValue(plan.originalValue);
                    var dense = [];
                    for (var d = 0; d < plan.times.length; d++) dense.push(d);
                    keys += writeBakeCandidate(plan, dense) - written;
                    if (!bakedValuesMatch(plan)) throw new Error("After Effects could not reproduce the reaction safely.");
                }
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

    function samePropertyIds(first, second) {
        if (first.length !== second.length) return false;
        for (var i = 0; i < first.length; i++) {
            if (first[i] !== second[i]) return false;
        }
        return true;
    }

    function controllerDriverCount(controller) {
        var count = 0;
        for (var i = 1; ; i++) {
            if (!findEffect(controller, DRIVER_PREFIX + i, "ADBE Layer Control")) break;
            count++;
        }
        return count;
    }

    function rigStructureIsComplete(comp, instanceId) {
        var controllers = findControllers(comp, instanceId);
        var members = findRigMembers(comp, instanceId);
        if (controllers.length !== 1 || members.length === 0) return false;
        var controller = controllers[0];
        var controllerData = parseRigLine(controller.comment);
        var propertyIds = propertyIdsFromData(controllerData);
        if (propertyIds.length === 0 || !driverControlSequenceIsSafe(controller) ||
                controllerDriverCount(controller) === 0) return false;
        if (effectMatchCount(controller, RANGE_NAME, "ADBE Slider Control") !== 1) return false;
        var i;
        var p;
        for (p = 0; p < propertyIds.length; p++) {
            var definition = propertyDef(propertyIds[p]);
            if (effectMatchCount(controller, definition.effectName, definition.effectMatchName) !== 1) return false;
        }
        for (i = 0; i < members.length; i++) {
            var data = parseRigLine(members[i].comment);
            if (!data || data.id !== instanceId || data.role !== "target" ||
                    !samePropertyIds(propertyIdsFromData(data), propertyIds)) return false;
            if (!data.link || effectMatchCount(members[i], data.link, "ADBE Layer Control") !== 1) return false;
            var link = findUniqueEffect(members[i], data.link, "ADBE Layer Control");
            if (!link || !sameLayer(layerFromControl(link, comp), controller)) return false;
            try {
                if (link.property(1).numKeys > 0 || String(link.property(1).expression || "") !== "") return false;
            } catch (linkError) { return false; }
            for (p = 0; p < PROPERTY_DEFS.length; p++) {
                var property = targetProperty(members[i], PROPERTY_DEFS[p].id);
                var expected = arrayIndexOf(propertyIds, PROPERTY_DEFS[p].id) !== -1;
                var owned = property && expressionOwnedBy(property.expression, instanceId, PROPERTY_DEFS[p].id);
                if (expected !== !!owned) return false;
            }
        }
        return true;
    }

    if (typeof $ !== "undefined" && $.global && $.global.__PROXRIG_TEST_MODE__) {
        $.global.__PROXRIG_TEST_API__ = {
            createRig: createRig,
            updateRig: updateRig,
            removeRig: removeRig,
            findController: findController,
            findRigMembers: findRigMembers,
            layerRigId: layerRigId,
            parseRigLine: parseRigLine,
            selectionContext: selectionContext,
            rigStructureIsComplete: rigStructureIsComplete,
            controllerDrivers: controllerDrivers,
            targetProperty: targetProperty,
            findEffect: findEffect,
            workAreaTimes: workAreaTimes,
            bakePlansForRig: bakePlansForRig,
            bakePlans: bakePlans,
            withLayersUnlocked: withLayersUnlocked,
            reducedSampleIndexes: reducedSampleIndexes,
            buildExpression: buildExpression,
            expressionOwnedBy: expressionOwnedBy,
            expressionIsOurs: expressionIsOurs,
            twoDVisibleCenterOffset: twoDVisibleCenterOffset,
            controllerHasUserContent: controllerHasUserContent
        };
        return;
    }

    // ========== COMPACT SCRIPTUI ==========

    try {
        var win = thisObj instanceof Panel ? thisObj : new Window("palette", PANEL_NAME, undefined, { resizeable: true });
        win.orientation = "column";
        win.alignChildren = ["fill", "top"];
        win.margins = 8;
        win.spacing = 6;

        var setDriversButton = win.add("button", undefined, "Set drivers");

        var reactionGroup = win.add("group");
        reactionGroup.orientation = "column";
        reactionGroup.alignChildren = ["left", "top"];
        reactionGroup.spacing = 3;
        var reactionRows = [reactionGroup.add("group"), reactionGroup.add("group")];
        for (var rowIndex = 0; rowIndex < reactionRows.length; rowIndex++) {
            reactionRows[rowIndex].orientation = "row";
            reactionRows[rowIndex].alignChildren = ["left", "center"];
            reactionRows[rowIndex].spacing = 10;
        }
        var propertyChecks = [];
        for (var propertyIndex = 0; propertyIndex < PROPERTY_DEFS.length; propertyIndex++) {
            var propertyCheck = reactionRows[Math.floor(propertyIndex / 2)].add(
                "checkbox",
                undefined,
                PROPERTY_DEFS[propertyIndex].label
            );
            propertyCheck.value = propertyIndex === 1;
            propertyChecks.push(propertyCheck);
        }
        propertyChecks[0].helpTip = "Moves targets toward the nearest driver.";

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

        var status = win.add("statictext", undefined, "Select drivers.");
        status.alignment = ["fill", "top"];
        status.helpTip = "Results and errors appear here.";

        var storedDrivers = [];
        var driversPending = false;
        var storedCompId = "";
        var currentContext = { mode: "new", id: "" };
        var contextSignature = "";

        function setStatus(message, details) {
            status.text = message;
            status.helpTip = details || message;
        }

        function driverCountText(count) {
            return count + " driver" + (count === 1 ? "" : "s");
        }

        function layerNames(layers) {
            var names = [];
            for (var i = 0; i < layers.length; i++) names.push(layers[i].name);
            return names.join(", ");
        }

        function setSecondaryState(visible, enabled) {
            var changed = secondaryRow.visible !== visible;
            secondaryRow.visible = visible;
            bakeButton.enabled = enabled;
            removeButton.enabled = enabled;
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
            if (valid.length !== storedDrivers.length) {
                throw new Error("A saved driver was deleted or belongs to another composition. Set the drivers again.");
            }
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

        function contextKey(comp, layers) {
            if (!comp) return "none";
            var key = String(comp.id) + ":";
            for (var i = 0; i < layers.length; i++) key += layers[i].index + "," + layerRigId(layers[i]) + ";";
            var ids = selectionRigIds(layers);
            if (ids.length === 1) {
                var controller = findController(comp, ids[0]);
                key += controller ? "guide:" + controller.index + ":" + effectParade(controller).numProperties : "guide:none";
                if (controller) {
                    for (i = 1; ; i++) {
                        var effect = findEffect(controller, DRIVER_PREFIX + i, "ADBE Layer Control");
                        if (!effect) break;
                        var driver = layerFromControl(effect, comp);
                        key += ":d" + i + "=" + (driver ? driver.index : 0);
                    }
                }
            }
            return key;
        }

        function syncChecksFromRig(controller) {
            var data = parseRigLine(controller.comment);
            var ids = propertyIdsFromData(data);
            for (var i = 0; i < PROPERTY_DEFS.length; i++) propertyChecks[i].value = arrayIndexOf(ids, PROPERTY_DEFS[i].id) !== -1;
        }

        function refreshContext(force) {
            var comp = activeComp();
            if (!comp) {
                currentContext = { mode: "none", id: "" };
                applyButton.text = "Create";
                applyButton.enabled = false;
                setSecondaryState(false, false);
                setStatus("Open a composition.",
                    "Open a composition, then select one or more drivers.");
                return;
            }
            var activeCompId = String(comp.id);
            if (storedCompId && storedCompId !== activeCompId) {
                storedDrivers = [];
                driversPending = false;
            }
            storedCompId = activeCompId;
            var layers = selectedLayersCopy(comp);
            var signature = contextKey(comp, layers);
            if (!force && signature === contextSignature) return;
            contextSignature = signature;
            currentContext = selectionContext(comp, layers);
            if (currentContext.mode === "rig") {
                var controller = findController(comp, currentContext.id);
                var complete = controller && rigStructureIsComplete(comp, currentContext.id);
                applyButton.text = "Update";
                setSecondaryState(true, !!complete);
                if (complete) {
                    syncChecksFromRig(controller);
                    var rigDrivers = controllerDrivers(controller, comp);
                    if (!driversPending) {
                        storedDrivers = rigDrivers;
                        storedCompId = activeCompId;
                    }
                    applyButton.enabled = driversPending ? validStoredDrivers(comp).length > 0 :
                        rigDrivers.length > 0 && rigDrivers.length === controllerDriverCount(controller);
                    var members = findRigMembers(comp, currentContext.id);
                    setStatus(
                        members.length + " target" + (members.length === 1 ? "" : "s") +
                            " \u00b7 " + controllerDriverCount(controller) + " driver" +
                            (controllerDriverCount(controller) === 1 ? "" : "s") + ".",
                        "Targets: " + layerNames(members) + ". Drivers: " +
                            (rigDrivers.length > 0 ? layerNames(rigDrivers) : "none currently linked") + "."
                    );
                } else {
                    applyButton.enabled = false;
                    setStatus("Damaged reaction selected.",
                        "This v9 reaction is incomplete or ambiguous, so ProxRig will not modify it.");
                }
            } else if (currentContext.mode === "old") {
                applyButton.text = "Create";
                applyButton.enabled = false;
                setSecondaryState(false, false);
                setStatus("Old reaction found.",
                    "ProxRig v9 leaves reactions made by earlier versions untouched.");
            } else if (currentContext.mode === "mixed") {
                applyButton.text = "Update";
                applyButton.enabled = false;
                setSecondaryState(false, false);
                setStatus("Mixed reactions selected.",
                    "Select targets from one complete v9 reaction only.");
            } else {
                applyButton.text = "Create";
                setSecondaryState(false, false);
                var validDrivers = validStoredDrivers(comp);
                var targets = selectedTargets(comp, validDrivers);
                applyButton.enabled = validDrivers.length > 0;
                if (validDrivers.length === 0) {
                    setStatus("Select drivers.", "Select one or more visual layers, then click Set drivers.");
                } else if (targets.length === 0) {
                    setStatus(driverCountText(validDrivers.length) + " set.",
                        "Drivers: " + layerNames(validDrivers) + ". Select the target layers next.");
                } else {
                    setStatus(driverCountText(validDrivers.length) + " \u00b7 " + targets.length +
                        " target" + (targets.length === 1 ? "" : "s") + " ready.",
                        "Drivers: " + layerNames(validDrivers) + ". Targets: " + layerNames(targets) + ".");
                }
            }
        }

        setDriversButton.onClick = function () {
            try {
                var comp = activeComp();
                if (!comp) throw new Error("Open a composition first.");
                var selected = selectedLayersCopy(comp);
                if (selected.length === 0) throw new Error("Select one or more driver layers.");
                validateDrivers(comp, selected);
                storedDrivers = selected;
                driversPending = true;
                storedCompId = String(comp.id);
                contextSignature = "";
                refreshContext(true);
            } catch (error) {
                setStatus("Drivers not set.", errorText(error));
                alert(errorText(error));
            }
        };

        applyButton.onClick = function () {
            try {
                var comp = activeComp();
                if (!comp) throw new Error("Open a composition first.");
                var ids = selectedPropertyIds(propertyChecks);
                var result;
                var actionStatus;
                var actionDetails;
                if (currentContext.mode === "rig") {
                    var controller = findController(comp, currentContext.id);
                    if (!controller || !rigStructureIsComplete(comp, currentContext.id)) {
                        throw new Error("Select one complete v9 reaction.");
                    }
                    var drivers = driversPending ? requiredStoredDrivers(comp) : controllerDrivers(controller, comp);
                    if (!driversPending && drivers.length !== controllerDriverCount(controller)) {
                        throw new Error("A driver is missing. Set the complete driver list before updating.");
                    }
                    result = updateRig(comp, currentContext.id, drivers, ids);
                    driversPending = false;
                    storedDrivers = controllerDrivers(result.controller, comp);
                    actionStatus = "Reaction updated.";
                    actionDetails = result.count + " target" +
                        (result.count === 1 ? "" : "s") + " updated with " +
                        driverCountText(storedDrivers.length) + ".";
                } else {
                    var createDrivers = requiredStoredDrivers(comp);
                    var targets = selectedTargets(comp, createDrivers);
                    result = createRig(comp, createDrivers, targets, ids);
                    driversPending = false;
                    storedDrivers = controllerDrivers(result.controller, comp);
                    actionStatus = "Reaction created.";
                    actionDetails = result.count + " target" +
                        (result.count === 1 ? "" : "s") + " connected to " +
                        driverCountText(storedDrivers.length) + ".";
                }
                contextSignature = "";
                refreshContext(true);
                setStatus(actionStatus, actionDetails);
            } catch (error) {
                setStatus("Nothing changed.", errorText(error));
                alert(errorText(error));
            }
        };

        bakeButton.onClick = function () {
            try {
                var comp = activeComp();
                if (!comp) throw new Error("Open a composition first.");
                var context = selectionContext(comp, selectedLayersCopy(comp));
                if (context.mode !== "rig" || !rigStructureIsComplete(comp, context.id)) {
                    throw new Error("Select one complete v9 reaction.");
                }
                var times = workAreaTimes(comp);
                var plans = bakePlansForRig(comp, context.id, times);
                if (!confirm("Bake this reaction over the work area?")) {
                    setStatus("Bake cancelled.");
                    return;
                }
                var keys = 0;
                var cleanup = null;
                withUndoGroup("Bake ProxRig reaction", function () {
                    var members = findRigMembers(comp, context.id);
                    withLayersUnlocked(members, function () {
                        keys = bakePlans(plans);
                        cleanup = removeRig(comp, context.id);
                    });
                });
                var details = plans.length + " propert" +
                    (plans.length === 1 ? "y" : "ies") + " with " +
                    keys + " keyframe" + (keys === 1 ? "" : "s") + ".";
                if (cleanup && cleanup.controlsKept > 0) {
                    details += " " + cleanup.controlsKept + " edited guide" +
                        (cleanup.controlsKept === 1 ? " was" : "s were") + " detached.";
                }
                if (cleanup && cleanup.linksKept > 0) {
                    details += " " + cleanup.linksKept + " edited connection" +
                        (cleanup.linksKept === 1 ? " remains." : "s remain.");
                }
                contextSignature = "";
                refreshContext(true);
                setStatus("Reaction baked.", details);
            } catch (error) {
                setStatus("Reaction not baked.", errorText(error));
                alert(errorText(error));
            }
        };

        removeButton.onClick = function () {
            try {
                var comp = activeComp();
                if (!comp) throw new Error("Open a composition first.");
                var context = selectionContext(comp, selectedLayersCopy(comp));
                if (context.mode !== "rig" || !rigStructureIsComplete(comp, context.id)) {
                    throw new Error("Select one complete v9 reaction.");
                }
                var result = null;
                withUndoGroup("Remove ProxRig reaction", function () {
                    result = removeRig(comp, context.id);
                });
                var details = result.expressions + " expression" +
                    (result.expressions === 1 ? "" : "s") + " removed from " +
                    result.layers + " target" + (result.layers === 1 ? "" : "s") + ".";
                if (result.controlsKept > 0) {
                    details += " " + result.controlsKept + " edited guide" +
                        (result.controlsKept === 1 ? " was" : "s were") + " detached.";
                }
                if (result.linksKept > 0) {
                    details += " " + result.linksKept + " edited connection" +
                        (result.linksKept === 1 ? " remains." : "s remain.");
                }
                contextSignature = "";
                refreshContext(true);
                setStatus("Reaction removed.", details);
            } catch (error) {
                setStatus("Reaction not removed.", errorText(error));
                alert(errorText(error));
            }
        };

        function refreshFromMouseDown() {
            try { refreshContext(false); } catch (error) {}
        }

        try { win.addEventListener("mousedown", refreshFromMouseDown, true); } catch (listenerError) {}

        win.onResizing = win.onResize = function () {
            try { this.layout.resize(); } catch (error) {}
        };

        win.minimumSize = [190, 180];
        refreshContext(true);
        win.layout.layout(true);
        win.layout.resize();
        if (!(win instanceof Panel)) {
            win.center();
            win.show();
        }
    } catch (uiError) {
        alert(PANEL_NAME + ": " + errorText(uiError));
    }

})(this);
