// Run via File > Scripts > Run Script File...
// Or place in Support Files/Scripts/ScriptUI Panels and restart After Effects.
// ProxRig v8

(function ProxRig(thisObj) {

    // ========== CONSTANTS ==========

    var PANEL_NAME = "ProxRig";
    var EXPRESSION_PREFIX = "// ProxRig:";
    var EXPRESSION_TAG = "// ProxRig:v8";
    var LEGACY_EXPRESSION_PREFIX = "// ProximityField:";
    var RIG_LINE_PREFIX = "ProxRig:v8;";
    var DRIVER_LINE_PREFIX = "ProxRigDriver:v8;";
    var LEGACY_CONTROL_PREFIX = "ProxRig Controls:";
    var OLDER_CONTROL_PREFIX = "ProximityField Controls:";
    var CONTROL_NAME = "ProxRig Controls";
    var LINK_NAME = "ProxRig Link";
    var RANGE_NAME = "Range";
    var RESPONSE_NAME = "Response";
    var DRIVER_PREFIX = "Driver ";
    var DRIVER_IDENTITY_NAME = "ProxRig driver link";
    var MAX_BAKE_SAMPLES = 20000;
    var instanceCounter = 0;

    var PROPERTY_DEFS = [
        {
            id: "position",
            label: "Position",
            effectName: "Pull distance",
            effectMatchName: "ADBE Slider Control",
            propertyMatchName: "ADBE Position",
            defaultAmount: 50,
            tolerance: 0.1
        },
        {
            id: "scale",
            label: "Scale",
            effectName: "Scale amount",
            effectMatchName: "ADBE Slider Control",
            propertyMatchName: "ADBE Scale",
            defaultAmount: 30,
            tolerance: 0.05
        },
        {
            id: "rotation",
            label: "Rotation",
            effectName: "Rotation amount",
            effectMatchName: "ADBE Angle Control",
            propertyMatchName: "ADBE Rotate Z",
            defaultAmount: 15,
            tolerance: 0.1
        },
        {
            id: "opacity",
            label: "Opacity",
            effectName: "Opacity amount",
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

    function parseDriverIdentity(comment, instanceId) {
        var lines = splitCommentLines(comment);
        for (var i = 0; i < lines.length; i++) {
            if (lines[i].indexOf(DRIVER_LINE_PREFIX) !== 0) continue;
            var data = {};
            var parts = lines[i].substring(DRIVER_LINE_PREFIX.length).split(";");
            for (var p = 0; p < parts.length; p++) {
                var equal = parts[p].indexOf("=");
                if (equal > 0) data[parts[p].substring(0, equal)] = parts[p].substring(equal + 1);
            }
            if (data.id === instanceId && data.effect && data.token) return data;
        }
        return null;
    }

    function stripDriverIdentity(comment, instanceId) {
        var lines = splitCommentLines(comment);
        var kept = [];
        for (var i = 0; i < lines.length; i++) {
            var line = lines[i];
            var data = line.indexOf(DRIVER_LINE_PREFIX) === 0 ? parseDriverIdentity(line, instanceId) : null;
            if (!data) kept.push(line);
        }
        return kept.join("\n");
    }

    function writeDriverIdentity(layer, instanceId, effectName, token) {
        var userComment = stripDriverIdentity(layer.comment, instanceId);
        var line = DRIVER_LINE_PREFIX + "id=" + instanceId + ";effect=" + effectName + ";token=" + token + ";";
        layer.comment = userComment === "" ? line : userComment + "\n" + line;
    }

    function driverIdentityToken(instanceId, slot) {
        var text = String(instanceId) + ":" + slot;
        var hash = 17;
        for (var i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) % 900000;
        return hash + 1;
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
            return expression.indexOf(EXPRESSION_PREFIX) === 0 ||
                expression.indexOf(LEGACY_EXPRESSION_PREFIX) === 0;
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

    function layerHasLegacyExpression(layer) {
        var found = false;
        forEachProperty(layer, function (property) {
            if (expressionIsOurs(property) && expressionInstanceId(property.expression) === "") found = true;
        });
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
        var legacy = false;
        for (var i = 0; i < layers.length; i++) {
            if (layerHasLegacyExpression(layers[i])) legacy = true;
        }
        if (ids.length === 1 && !legacy) return { mode: "rig", id: ids[0] };
        if (ids.length === 0 && legacy) return { mode: "legacy", id: "" };
        if (ids.length > 1 || (ids.length > 0 && legacy)) return { mode: "mixed", id: "" };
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
        if (effect.name === RESPONSE_NAME &&
                effect.matchName === "ADBE Slider Control") return RESPONSE_NAME;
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
        try {
            if (kind !== RESPONSE_NAME && property.numKeys > 0) return true;
            if (kind === RESPONSE_NAME && property.numKeys > 2) return true;
        } catch (keyError) {}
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

    function ensureDriverIdentity(layer, instanceId, slot, added) {
        var existing = parseDriverIdentity(layer.comment, instanceId);
        if (existing) {
            var existingEffect = findUniqueEffect(
                layer,
                existing.effect,
                "ADBE Slider Control"
            );
            if (existingEffect) {
                try {
                    var existingProperty = existingEffect.property(1);
                    if (existingProperty.numKeys === 0 &&
                            String(existingProperty.expression || "") === "" &&
                            Math.abs(existingProperty.value -
                                Number(existing.token)) < 0.0001) {
                        return { name: existing.effect, token: Number(existing.token) };
                    }
                } catch (existingError) {}
            }
        }
        var originalComment = String(layer.comment || "");
        var name = uniqueEffectName(layer, DRIVER_IDENTITY_NAME);
        var token = driverIdentityToken(instanceId, slot);
        var effect = addNamedEffect(layer, "ADBE Slider Control", name);
        if (added) added.push({
            layer: layer,
            name: name,
            originalComment: originalComment
        });
        effect.property(1).setValue(token);
        writeDriverIdentity(layer, instanceId, name, token);
        return { name: name, token: token };
    }

    function ensureDriverIdentities(drivers, instanceId, added) {
        var identities = [];
        withLayersUnlocked(drivers, function () {
            for (var i = 0; i < drivers.length; i++) {
                identities.push(ensureDriverIdentity(drivers[i], instanceId, i + 1, added));
            }
        });
        return identities;
    }

    function rollbackAddedDriverIdentities(added) {
        for (var i = added.length - 1; i >= 0; i--) {
            var record = added[i];
            var wasLocked = record.layer.locked;
            try {
                if (wasLocked) record.layer.locked = false;
                removeEffect(findEffect(record.layer, record.name, "ADBE Slider Control"));
                record.layer.comment = record.originalComment;
            } catch (error) {
            } finally {
                try { record.layer.locked = wasLocked; } catch (lockError) {}
            }
        }
    }

    function removeDriverIdentity(layer, instanceId) {
        var data = parseDriverIdentity(layer.comment, instanceId);
        if (!data) return;
        var effect = findUniqueEffect(
            layer,
            data.effect,
            "ADBE Slider Control"
        );
        var removeOwnedEffect = false;
        if (effect) {
            try {
                var property = effect.property(1);
                removeOwnedEffect = property.numKeys === 0 &&
                    String(property.expression || "") === "" &&
                    Math.abs(property.value - Number(data.token)) < 0.0001;
            } catch (effectError) {}
        }
        if (removeOwnedEffect) removeEffect(effect);
        layer.comment = stripDriverIdentity(layer.comment, instanceId);
    }

    function cleanupDriverIdentities(comp, instanceId, keepDrivers) {
        for (var i = 1; i <= comp.numLayers; i++) {
            var layer = comp.layer(i);
            if (!parseDriverIdentity(layer.comment, instanceId)) continue;
            if (keepDrivers && layerInArray(keepDrivers, layer)) continue;
            var wasLocked = layer.locked;
            try {
                if (wasLocked) layer.locked = false;
                removeDriverIdentity(layer, instanceId);
            } finally {
                try { layer.locked = wasLocked; } catch (lockError) {}
            }
        }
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
        var names = [RANGE_NAME, RESPONSE_NAME];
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

    function responseProperty(controller) {
        var effect = findEffect(controller, RESPONSE_NAME, "ADBE Slider Control");
        return effect ? effect.property(1) : null;
    }

    function createResponseKeys(property, time) {
        property.setValueAtTime(time, 0);
        property.setValueAtTime(time + 1, 100);
        try {
            var ease = new KeyframeEase(0, 66.6667);
            property.setTemporalEaseAtKey(1, [ease], [ease]);
            property.setTemporalEaseAtKey(2, [ease], [ease]);
        } catch (error) {}
    }

    function controllerDrivers(controller, comp) {
        var drivers = [];
        var instanceId = layerRigId(controller);
        for (var i = 1; ; i++) {
            var effect = findEffect(controller, DRIVER_PREFIX + i, "ADBE Layer Control");
            if (!effect) break;
            var layer = layerFromControl(effect, comp);
            if (layer && parseDriverIdentity(layer.comment, instanceId)) drivers.push(layer);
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

    function ensureControllerEffects(controller, drivers, propertyIds, compTime, addedNames) {
        ensureEffect(controller, RANGE_NAME, "ADBE Slider Control", 500, addedNames);
        var response = findEffect(controller, RESPONSE_NAME, "ADBE Slider Control");
        if (!response) {
            response = ensureEffect(controller, RESPONSE_NAME, "ADBE Slider Control", undefined, addedNames);
            createResponseKeys(response.property(1), compTime);
        }
        var i;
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
        lines.push("function center(L){try{var r=L.sourceRectAtTime(time,false),a=L.anchorPoint,c=[r.left+r.width/2,r.top+r.height/2,a.length>2?a[2]:0];return xyz(L.toWorld(c));}catch(e){try{return xyz(L.toWorld(L.anchorPoint));}catch(x){try{return xyz(L.toWorld([0,0,0]));}catch(y){return null;}}}}");
        lines.push("function response(t){t=cl(t,0,1);try{var p=C.effect(\"" + RESPONSE_NAME + "\")(1),n=p.numKeys;if(n>1){var a=p.key(1),b=p.key(n),span=b.value-a.value;if(Math.abs(span)>0.000001)return cl((p.valueAtTime(a.time+(b.time-a.time)*t)-a.value)/span,0,1);}}catch(e){}return t*t*(3-2*t);}");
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
        lines.push("var nearest=null,best=1e100;");
        var driverNames = [];
        var driverTokens = [];
        for (var driverIndex = 0; driverIndex < config.driverIdentities.length; driverIndex++) {
            driverNames.push('"' + escapeExpressionString(config.driverIdentities[driverIndex].name) + '"');
            driverTokens.push(numberLiteral(config.driverIdentities[driverIndex].token));
        }
        lines.push("var driverNames=[" + driverNames.join(",") + "],driverTokens=[" + driverTokens.join(",") + "];");
        lines.push("if(me){for(var i=1;i<=" + config.driverCount + ";i++){try{var L=C.effect(\"" + DRIVER_PREFIX + "\"+i)(1);if(L&&!L.toWorld)L=thisComp.layer(L);try{if(Math.abs(L.effect(driverNames[i-1])(1)-driverTokens[i-1])>0.0001)continue;}catch(identityError){continue;}var p=center(L);if(p){var x=p[0]-me[0],y=p[1]-me[1],z=p[2]-me[2],d=Math.sqrt(x*x+y*y+z*z);if(d<best){best=d;nearest=p;}}}catch(e){}}}");
        lines.push("if(!nearest){base;}else{");
        lines.push("var strength=response(1-best/R);");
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
            var parade = effectParade(drivers[i]);
            var canAdd = false;
            try { canAdd = parade && parade.canAddProperty("ADBE Slider Control"); } catch (effectError) {}
            if (!canAdd) {
                throw new Error(drivers[i].name + " cannot hold the driver connection needed by ProxRig.");
            }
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

    function selectControllerAndResponse(comp, controller) {
        selectLayers(comp, [controller]);
        var response = responseProperty(controller);
        if (response) {
            try { response.selected = true; } catch (error) {}
        }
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
        var addedDriverIdentities = [];
        withUndoGroup("Create ProxRig reaction", function () {
            try {
                controller = comp.layers.addShape();
                controller.name = uniqueLayerName(comp, CONTROL_NAME);
                controller.guideLayer = true;
                controller.comment = buildRigLine({ id: instanceId, role: "controller", props: propertyIds });
                var driverIdentities = ensureDriverIdentities(drivers, instanceId, addedDriverIdentities);
                ensureControllerEffects(controller, drivers, propertyIds, comp.time, null);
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
                            driverIdentities: driverIdentities,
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
                selectControllerAndResponse(comp, controller);
            } catch (error) {
                for (var s = snapshots.length - 1; s >= 0; s--) restorePropertySnapshot(snapshots[s]);
                for (var c = 0; c < originalComments.length; c++) {
                    try { originalComments[c].layer.comment = originalComments[c].comment; } catch (commentError) {}
                }
                for (var a = 0; a < addedLinks.length; a++) removeEffect(findEffect(addedLinks[a].layer, addedLinks[a].name, "ADBE Layer Control"));
                rollbackAddedDriverIdentities(addedDriverIdentities);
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
                "Use Remove reaction to detach the ambiguous copies safely."
            );
        }
        var controller = controllerCopies.length === 1 ?
            controllerCopies[0] : null;
        var members = findRigMembers(comp, instanceId);
        if (!controller) throw new Error("The ProxRig guide is missing. Use Remove reaction to clean up this damaged rig.");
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
        var addedDriverIdentities = [];
        var controllerComment = String(controller.comment || "");
        var oldDriverControls = driverControlSnapshot(controller);
        for (i = 0; i < members.length; i++) {
            originalComments.push({ layer: members[i], comment: String(members[i].comment || "") });
            for (p = 0; p < PROPERTY_DEFS.length; p++) snapshots.push(propertySnapshot(members[i], PROPERTY_DEFS[p].id));
        }
        withUndoGroup("Update ProxRig reaction", function () {
            var wasLocked = controller.locked;
            try {
                if (wasLocked) controller.locked = false;
                var driverIdentities = ensureDriverIdentities(drivers, instanceId, addedDriverIdentities);
                ensureControllerEffects(controller, drivers, propertyIds, comp.time, addedControls);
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
                                driverIdentities: driverIdentities,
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
                cleanupDriverIdentities(comp, instanceId, drivers);
                selectControllerAndResponse(comp, controller);
            } catch (error) {
                for (var s = snapshots.length - 1; s >= 0; s--) restorePropertySnapshot(snapshots[s]);
                for (var c = 0; c < originalComments.length; c++) {
                    try { originalComments[c].layer.comment = originalComments[c].comment; } catch (commentError) {}
                }
                try { controller.comment = controllerComment; } catch (controllerCommentError) {}
                for (var a = 0; a < addedLinks.length; a++) removeEffect(findEffect(addedLinks[a].layer, addedLinks[a].name, "ADBE Layer Control"));
                for (a = 0; a < addedControls.length; a++) removeEffect(findEffect(controller, addedControls[a], null));
                rollbackAddedDriverIdentities(addedDriverIdentities);
                try { restoreDriverControls(controller, oldDriverControls); } catch (driverRestoreError) {}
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
        cleanupDriverIdentities(comp, instanceId, null);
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

    function removeLegacy(layers) {
        var removed = 0;
        for (var i = 0; i < layers.length; i++) {
            var wasLocked = layers[i].locked;
            try {
                if (wasLocked) layers[i].locked = false;
                for (var p = 0; p < PROPERTY_DEFS.length; p++) {
                    var property = targetProperty(layers[i], PROPERTY_DEFS[p].id);
                    if (property && expressionIsOurs(property) && expressionInstanceId(property.expression) === "") {
                        property.expression = "";
                        removed++;
                    }
                }
            } finally {
                try { layers[i].locked = wasLocked; } catch (lockError) {}
            }
        }
        return removed;
    }

    function anyLegacyExpressions(comp) {
        for (var i = 1; i <= comp.numLayers; i++) {
            if (layerHasLegacyExpression(comp.layer(i))) return true;
        }
        return false;
    }

    function stripLegacyControlTags(comment) {
        var lines = splitCommentLines(comment);
        var kept = [];
        for (var i = 0; i < lines.length; i++) {
            if (lines[i].indexOf(LEGACY_CONTROL_PREFIX) !== 0 &&
                    lines[i].indexOf(OLDER_CONTROL_PREFIX) !== 0) {
                kept.push(lines[i]);
            }
        }
        return kept.join("\n");
    }

    function legacyDriverInfo(effect) {
        if (!effect || effect.matchName !== "ADBE Layer Control") return null;
        var prefixes = ["ProxRig Driver ", "PF Driver "];
        for (var i = 0; i < prefixes.length; i++) {
            if (effect.name.indexOf(prefixes[i]) === 0) {
                var suffix = effect.name.substring(prefixes[i].length);
                var number = parseInt(suffix, 10);
                if (number > 0 && String(number) === suffix) {
                    return {prefix: prefixes[i], number: number};
                }
            }
        }
        return null;
    }

    function legacyDriverSequenceIsSafe(effects) {
        if (!effects) return true;
        var activePrefix = "";
        var counts = [];
        var maximum = 0;
        for (var i = 1; i <= effects.numProperties; i++) {
            var info = legacyDriverInfo(effects.property(i));
            if (!info) continue;
            if (activePrefix && activePrefix !== info.prefix) return false;
            activePrefix = info.prefix;
            counts[info.number] = (counts[info.number] || 0) + 1;
            maximum = Math.max(maximum, info.number);
        }
        for (var slot = 1; slot <= maximum; slot++) {
            if (counts[slot] !== 1) return false;
        }
        return true;
    }

    function legacyControlEffectKind(effect) {
        if (!effect) return "";
        var sliderNames = [
            "ProxRig Influence Radius",
            "ProxRig Move Strength",
            "ProxRig Scale Strength",
            "ProxRig Rotate Strength",
            "ProxRig Opacity Strength",
            "PF Influence Radius",
            "PF Move Strength",
            "PF Scale Strength",
            "PF Rotate Strength",
            "PF Opacity Strength"
        ];
        for (var i = 0; i < sliderNames.length; i++) {
            if (effect.name === sliderNames[i] &&
                    effect.matchName === "ADBE Slider Control") {
                return effect.name;
            }
        }
        if ((effect.name === "ProxRig Falloff Curve" ||
                effect.name === "PF Falloff Curve") &&
                effect.matchName === "ADBE Dropdown Control") {
            return effect.name;
        }
        if ((effect.name === "ProxRig Combine Drivers" ||
                effect.name === "PF Combine Drivers") &&
                effect.matchName === "ADBE Checkbox Control") {
            return effect.name;
        }
        if (legacyDriverInfo(effect)) return effect.name;
        return "";
    }

    function legacyControlHasUserContent(layer) {
        if (stripLegacyControlTags(layer.comment)
                .replace(/^\s+|\s+$/g, "") !== "") {
            return true;
        }
        try {
            var markers = layer.property("ADBE Marker");
            if (markers && markers.numKeys > 0) return true;
        } catch (markerError) {}
        try {
            var vectors = layer.property("ADBE Root Vectors Group");
            if (vectors && vectors.numProperties > 0) return true;
        } catch (vectorError) {}
        try {
            var masks = layer.property("ADBE Mask Parade");
            if (masks && masks.numProperties > 0) return true;
        } catch (maskError) {}
        var effects = effectParade(layer);
        var seenKinds = {};
        if (effects) {
            if (!legacyDriverSequenceIsSafe(effects)) return true;
            for (var effectIndex = 1;
                    effectIndex <= effects.numProperties;
                    effectIndex++) {
                var kind = legacyControlEffectKind(
                    effects.property(effectIndex)
                );
                if (!kind || seenKinds[kind]) return true;
                seenKinds[kind] = true;
            }
        }
        return propertyTreeHasUserAnimation(
            layer.property("ADBE Transform Group")
        );
    }

    function cleanupLegacyControls(comp) {
        if (anyLegacyExpressions(comp)) return;
        for (var i = comp.numLayers; i >= 1; i--) {
            var layer = comp.layer(i);
            var comment = String(layer.comment || "");
            if (comment.indexOf(LEGACY_CONTROL_PREFIX) === 0 || comment.indexOf(OLDER_CONTROL_PREFIX) === 0) {
                if (legacyControlHasUserContent(layer)) {
                    try {
                        layer.comment = stripLegacyControlTags(layer.comment);
                    } catch (detachError) {}
                } else {
                    try { layer.remove(); } catch (error) {}
                }
            }
        }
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

    function legacyBakePlans(layers, times) {
        var plans = [];
        for (var i = 0; i < layers.length; i++) {
            for (var p = 0; p < PROPERTY_DEFS.length; p++) {
                var property = targetProperty(layers[i], PROPERTY_DEFS[p].id);
                if (property && expressionIsOurs(property) && expressionInstanceId(property.expression) === "") {
                    plans.push(bakeCandidate(property, PROPERTY_DEFS[p].id, times));
                }
            }
        }
        if (plans.length === 0) throw new Error("No older ProxRig properties were found on the selected layers.");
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

    if (typeof $ !== "undefined" && $.global && $.global.__PROXRIG_TEST_MODE__) {
        $.global.__PROXRIG_TEST_API__ = {
            createRig: createRig,
            updateRig: updateRig,
            removeRig: removeRig,
            removeLegacy: removeLegacy,
            findController: findController,
            findRigMembers: findRigMembers,
            layerRigId: layerRigId,
            parseRigLine: parseRigLine,
            parseDriverIdentity: parseDriverIdentity,
            selectionContext: selectionContext,
            controllerDrivers: controllerDrivers,
            targetProperty: targetProperty,
            findEffect: findEffect,
            workAreaTimes: workAreaTimes,
            bakePlansForRig: bakePlansForRig,
            legacyBakePlans: legacyBakePlans,
            bakePlans: bakePlans,
            withLayersUnlocked: withLayersUnlocked,
            reducedSampleIndexes: reducedSampleIndexes,
            buildExpression: buildExpression,
            expressionOwnedBy: expressionOwnedBy,
            expressionIsOurs: expressionIsOurs,
            twoDVisibleCenterOffset: twoDVisibleCenterOffset,
            controllerHasUserContent: controllerHasUserContent,
            legacyControlHasUserContent: legacyControlHasUserContent,
            cleanupLegacyControls: cleanupLegacyControls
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

        var instruction = win.add("statictext", undefined, "Select one or more driver layers.");
        var setDriversButton = win.add("button", undefined, "Set drivers");
        var driverStatus = win.add("statictext", undefined, "No drivers set");

        var reactionLabel = win.add("statictext", undefined, "React with");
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

        var applyButton = win.add("button", undefined, "Create reaction");
        var secondaryRow = win.add("group");
        secondaryRow.orientation = "row";
        secondaryRow.alignChildren = ["fill", "center"];
        secondaryRow.alignment = ["fill", "top"];
        secondaryRow.spacing = 6;
        var keepButton = secondaryRow.add("button", undefined, "Keep result");
        var removeButton = secondaryRow.add("button", undefined, "Remove reaction");
        keepButton.alignment = ["fill", "center"];
        removeButton.alignment = ["fill", "center"];

        var status = win.add("statictext", undefined, "Set drivers, then select the targets.", { multiline: true });
        status.alignment = ["fill", "top"];
        status.preferredSize.height = 34;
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
            return count === 0 ? "No drivers set" : count + " driver" + (count === 1 ? " set" : "s set");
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
                applyButton.text = "Create reaction";
                applyButton.enabled = false;
                keepButton.enabled = false;
                removeButton.enabled = false;
                instruction.text = "Open a composition to begin.";
                driverStatus.text = driverCountText(storedDrivers.length);
                setStatus("Open a composition.",
                    "Open a composition, then set one or more drivers.");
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
                instruction.text = "Edit this reaction or choose new drivers.";
                applyButton.text = "Update reaction";
                applyButton.enabled = controller !== null;
                keepButton.enabled = true;
                removeButton.enabled = true;
                if (controller) {
                    syncChecksFromRig(controller);
                    if (!driversPending) {
                        storedDrivers = controllerDrivers(controller, comp);
                        storedCompId = activeCompId;
                    }
                }
            } else if (currentContext.mode === "legacy") {
                instruction.text = "Older reaction selected. Keep or remove it.";
                applyButton.text = "Recreate reaction";
                applyButton.enabled = false;
                keepButton.enabled = true;
                removeButton.enabled = true;
            } else if (currentContext.mode === "mixed") {
                instruction.text = "Select layers from one reaction only.";
                applyButton.text = "Update reaction";
                applyButton.enabled = false;
                keepButton.enabled = false;
                removeButton.enabled = false;
            } else {
                instruction.text = "Select targets after setting the drivers.";
                applyButton.text = "Create reaction";
                applyButton.enabled = storedDrivers.length > 0 &&
                    selectedTargets(comp, validStoredDrivers(comp)).length > 0;
                keepButton.enabled = false;
                removeButton.enabled = false;
            }
            driverStatus.text = driverCountText(storedDrivers.length);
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
                driverStatus.text = driverCountText(storedDrivers.length);
                setStatus(driverCountText(storedDrivers.length) + ". Select the targets next.");
                contextSignature = "";
                refreshContext(true);
            } catch (error) {
                setStatus("Drivers were not set. " + errorText(error));
                alert(errorText(error));
            }
        };

        applyButton.onClick = function () {
            try {
                var comp = activeComp();
                if (!comp) throw new Error("Open a composition first.");
                var ids = selectedPropertyIds(propertyChecks);
                var result;
                if (currentContext.mode === "rig") {
                    var controller = findController(comp, currentContext.id);
                    var drivers = driversPending ? requiredStoredDrivers(comp) : controllerDrivers(controller, comp);
                    result = updateRig(comp, currentContext.id, drivers, ids);
                    driversPending = false;
                    storedDrivers = controllerDrivers(result.controller, comp);
                    setStatus("Updated " + result.count + " target" + (result.count === 1 ? "" : "s") + ". Adjust the guide controls or Response keys next.");
                } else {
                    var createDrivers = requiredStoredDrivers(comp);
                    var targets = selectedTargets(comp, createDrivers);
                    result = createRig(comp, createDrivers, targets, ids);
                    driversPending = false;
                    storedDrivers = controllerDrivers(result.controller, comp);
                    setStatus("Created a reaction for " + result.count + " target" + (result.count === 1 ? "" : "s") + ". Adjust the guide controls or Response keys next.");
                }
                contextSignature = "";
                refreshContext(true);
            } catch (error) {
                setStatus("Nothing changed. " + errorText(error));
                alert(errorText(error));
            }
        };

        keepButton.onClick = function () {
            try {
                var comp = activeComp();
                if (!comp) throw new Error("Open a composition first.");
                var layers = selectedLayersCopy(comp);
                var context = selectionContext(comp, layers);
                if (context.mode !== "rig" && context.mode !== "legacy") throw new Error("Select one ProxRig reaction.");
                var times = workAreaTimes(comp);
                var plans = context.mode === "rig" ? bakePlansForRig(comp, context.id, times) : legacyBakePlans(layers, times);
                if (!confirm(
                    "Keep the current result over the work area?\n\n" +
                    "ProxRig will replace its live expressions with the fewest safe keyframes. " +
                    "Static results stay as values. User keys inside the work area stop the operation."
                )) {
                    setStatus("Keep result cancelled. Nothing changed.");
                    return;
                }
                var keys = 0;
                var keepCleanup = null;
                withUndoGroup("Keep ProxRig result", function () {
                    var members = context.mode === "rig" ? findRigMembers(comp, context.id) : layers;
                    withLayersUnlocked(members, function () {
                        keys = bakePlans(plans);
                        if (context.mode === "rig") {
                            keepCleanup = removeRig(comp, context.id);
                        }
                        else {
                            for (var i = 0; i < members.length; i++) clearRigData(members[i]);
                            cleanupLegacyControls(comp);
                        }
                    });
                });
                var keepStatus = "Kept " + plans.length + " propert" +
                    (plans.length === 1 ? "y" : "ies") + " with " +
                    keys + " keyframe" + (keys === 1 ? "" : "s") +
                    ". The result is now independent of ProxRig.";
                if (keepCleanup && keepCleanup.controlsKept > 0) {
                    keepStatus += keepCleanup.controlsKept === 1 ?
                        " ProxRig Controls remains as a detached layer " +
                            "to preserve its contents." :
                        " " + keepCleanup.controlsKept +
                            " ambiguous ProxRig Controls layers remain " +
                            "detached for safety.";
                }
                if (keepCleanup && keepCleanup.linksKept > 0) {
                    keepStatus += " " + keepCleanup.linksKept +
                        " edited or unverified connection " +
                        (keepCleanup.linksKept === 1 ? "control remains." :
                            "controls remain.");
                }
                setStatus(keepStatus);
                contextSignature = "";
                refreshContext(true);
            } catch (error) {
                setStatus("Result was not kept. " + errorText(error));
                alert(errorText(error));
            }
        };

        removeButton.onClick = function () {
            try {
                var comp = activeComp();
                if (!comp) throw new Error("Open a composition first.");
                var layers = selectedLayersCopy(comp);
                var context = selectionContext(comp, layers);
                if (context.mode !== "rig" && context.mode !== "legacy") throw new Error("Select one ProxRig reaction.");
                if (!confirm(
                    "Remove this reaction?\n\n" +
                    "This deletes only ProxRig expressions, connections, and its guide. " +
                    "The current animated reaction will no longer play. Use Keep result instead if you want to preserve it."
                )) {
                    setStatus("Remove cancelled. Nothing changed.");
                    return;
                }
                var removed = 0;
                var count = 0;
                var controlsKept = 0;
                var linksKept = 0;
                withUndoGroup("Remove ProxRig reaction", function () {
                    if (context.mode === "rig") {
                        var result = removeRig(comp, context.id);
                        removed = result.expressions;
                        count = result.layers;
                        controlsKept = result.controlsKept;
                        linksKept = result.linksKept;
                    } else {
                        removed = removeLegacy(layers);
                        count = layers.length;
                        cleanupLegacyControls(comp);
                        selectLayers(comp, layers);
                    }
                });
                var removeStatus = "Removed the reaction from " + count +
                    " target" + (count === 1 ? "" : "s") +
                    ". The original layer values remain.";
                if (controlsKept > 0) {
                    removeStatus += controlsKept === 1 ?
                        " ProxRig Controls remains as a detached layer " +
                            "to preserve its contents." :
                        " " + controlsKept +
                            " ambiguous ProxRig Controls layers remain " +
                            "detached for safety.";
                }
                if (linksKept > 0) {
                    removeStatus += " " + linksKept +
                        " edited or unverified connection " +
                        (linksKept === 1 ? "control remains." :
                            "controls remain.");
                }
                setStatus(removeStatus);
                contextSignature = "";
                refreshContext(true);
            } catch (error) {
                setStatus("Reaction was not removed. " + errorText(error));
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

        win.minimumSize = [190, 255];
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
