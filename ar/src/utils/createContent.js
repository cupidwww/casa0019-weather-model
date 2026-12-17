import { Vector3, Quaternion } from "@babylonjs/core/Maths/math.vector";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Axis } from "@babylonjs/core/Maths/math.axis";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { ParticleSystem } from "@babylonjs/core/Particles/particleSystem";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { Animation } from "@babylonjs/core/Animations/animation";
import { SineEase, EasingFunction } from "@babylonjs/core/Animations/easing";
import { LoadAssetContainerAsync } from "@babylonjs/core/Loading/sceneLoader";
import { GlowLayer } from "@babylonjs/core/Layers/glowLayer";
import { Constants } from "@babylonjs/core/Engines/constants";
import { PointerEventTypes } from "@babylonjs/core/Events/pointerEvents";
import "@babylonjs/core/Layers/effectLayerSceneComponent";   // lets the glow layer render
import "@babylonjs/core/Culling/ray";                      // adds scene.pick for tapping parts
import "@babylonjs/core/Animations/animatable";            // lets Animation start on the scene
import "@babylonjs/core/Particles/particleSystemComponent"; // registers particles with the scene
import "@babylonjs/loaders/glTF";

import {
    MODEL_URL,
    TEMP_MIN,
    TEMP_MAX,
    RAIN_MAX,
    LEDS_PER_STRIP,
    TEMP_SLOT,
    WIND_MAX,
    BACK_BEARING_DEG,
    ROTOR_MAX_SPEED
} from "../config.js";

// Rotor hub in the rotor mesh's own units, measured from city.glb (3 blades, so not the bbox centre)
const ROTOR_HUB_LOCAL = new Vector3(8.45, 15.48, -10.27);

// The two LED slots in the shell's front wall, in shell mesh units (1 = 10 mm): x 5..16, 10 mm deep
const SLOT_X = [5.0, 16.0];
const SLOT_Y = { upper: [2.3, 3.3], lower: [0.9, 1.9] };

const RAIN_COLOR = new Color3(0, 120 / 255, 1);  // same blue as city.ino
const DATA_GREEN = new Color3(0.16, 0.72, 0.36);

const SKY_NAMES = { sunny: "Sunny", cloudy: "Cloudy", rainy: "Rainy" };

const clamp01 = v => Math.min(Math.max(v, 0), 1);

const COMPASS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
export const compassName = deg => COMPASS[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];

// Beaufort scale: upper kph limit of each force, then its name
const BEAUFORT = [
    [1, "Calm"], [6, "Light air"], [12, "Light breeze"], [20, "Gentle breeze"], [29, "Moderate breeze"],
    [39, "Fresh breeze"], [50, "Strong breeze"], [62, "Near gale"], [75, "Gale"], [89, "Strong gale"],
    [103, "Storm"], [118, "Violent storm"], [Infinity, "Hurricane"]
];
const windLevel = kph => {
    const force = BEAUFORT.findIndex(([max]) => kph < max);
    return `${BEAUFORT[force][1]} · force ${force}`;
};

// Same blue -> red blend as showTemperature() in city.ino
export function temperatureColor(temp) {
    if (Number.isNaN(temp)) return new Color3(0, 0, 0);
    const k = clamp01((temp - TEMP_MIN) / (TEMP_MAX - TEMP_MIN));
    return new Color3(k, 0, 1 - k);
}

// Same rule as showRain() in city.ino: off when dry, at least one LED when raining
export function rainLedCount(rate) {
    if (Number.isNaN(rate) || rate <= 0) return 0;
    return Math.max(1, Math.ceil(clamp01(rate / RAIN_MAX) * LEDS_PER_STRIP));
}

export async function createContent(scene) {
    // Anchors: target -> fixed placement -> gesture node -> model
    const originModel = new TransformNode("anchorModel", scene);
    originModel.setEnabled(false);

    const placeNode = new TransformNode("placeNode", scene);
    placeNode.parent = originModel;

    const cityRoot = new TransformNode("cityRoot", scene);
    cityRoot.parent = placeNode;
    cityRoot.rotationQuaternion = Quaternion.Identity();

    // City model
    const container = await LoadAssetContainerAsync(MODEL_URL, scene);
    const instance = container.instantiateModelsToScene(name => name);
    const modelRoot = instance.rootNodes[0];
    if (!modelRoot) throw new Error("city.glb has no root node");

    // The Fusion export stands along +Z once loaded; tip it so the model's up is +Y
    const modelFix = new TransformNode("modelFix", scene);
    modelFix.parent = cityRoot;
    modelFix.rotation.x = -Math.PI / 2;
    modelRoot.parent = modelFix;

    const nodes = modelRoot.getDescendants(false);
    const findNode = name => nodes.find(n => n.name === name);
    const refresh = () => [modelFix, modelRoot, ...nodes].forEach(n => n.computeWorldMatrix(true));

    const boundsOf = meshes => {
        let min = new Vector3(Infinity, Infinity, Infinity);
        let max = new Vector3(-Infinity, -Infinity, -Infinity);
        meshes.forEach(m => {
            m.computeWorldMatrix(true);
            const box = m.getBoundingInfo().boundingBox;
            min = Vector3.Minimize(min, box.minimumWorld);
            max = Vector3.Maximize(max, box.maximumWorld);
        });
        return { min, max, size: max.subtract(min) };
    };

    // Put the centre of the base box on the anchor, with the base at y = 0
    refresh();
    const baseBox = boundsOf(findNode("Park_Bottom_210mm_LED v1").getChildMeshes());
    modelFix.position.set(
        -(baseBox.min.x + baseBox.max.x) / 2,
        -baseBox.min.y,
        -(baseBox.min.z + baseBox.max.z) / 2
    );
    refresh();
    const shellBox = boundsOf(findNode("Park_Shell_210mm_LED Copy v1").getChildMeshes());
    const fullBox = boundsOf(modelRoot.getChildMeshes());
    console.log(
        "[Model] shell size (m):", shellBox.size.asArray().map(v => v.toFixed(3)).join(" x "),
        "| overall:", fullBox.size.asArray().map(v => v.toFixed(3)).join(" x ")
    );

    // Pivot node at a world point, inside `parent` so it keeps the parent's axes
    const pivotAt = (parent, worldPoint, name) => {
        const pivot = new TransformNode(name, scene);
        pivot.parent = parent;
        const toLocal = parent.getWorldMatrix().clone().invert();
        pivot.position = Vector3.TransformCoordinates(worldPoint, toLocal);
        return pivot;
    };

    // Colours: black base, white city, green for the parts that show data (the indicator keeps its own)
    const meshesOf = node => [node, ...node.getChildMeshes()].filter(m => m.getTotalVertices?.() > 0);
    const paint = (nodeNames, name, color, specular) => {
        const mat = new StandardMaterial(name, scene);
        mat.diffuseColor = color;
        mat.specularColor = new Color3(specular, specular, specular);
        nodeNames.flatMap(n => meshesOf(findNode(n))).forEach(m => (m.material = mat));
    };
    paint(["Park_Shell_210mm_LED Copy v1", "Park_Top_Cap_210mm_LED v1", "Park_Bottom_210mm_LED v1"],
        "baseBlack", new Color3(0.05, 0.05, 0.055), 0.15);
    paint(["01_Park_Map_210mm"], "cityWhite", new Color3(0.95, 0.95, 0.93), 0.05);
    paint(["00_Turbine_Assembly:1", "N20_Nacelle_3_holes_filled:1"], "dataGreen", DATA_GREEN, 0.1);

    // LED strips (temperature + rain) sit 3 mm inside the two front slots, 7 LEDs each like city.ino
    const shellMesh = meshesOf(findNode("Park_Shell_210mm_LED Copy v1"))[0];
    const ledMaterial = (name, color) => {
        const mat = new StandardMaterial(name, scene);
        mat.diffuseColor = Color3.Black();
        mat.emissiveColor = color;
        mat.disableLighting = true;
        return mat;
    };
    const ledOff = ledMaterial("ledOff", new Color3(0.05, 0.05, 0.05));
    const tempLedMat = ledMaterial("tempLed", Color3.Black());
    const rainLedMat = ledMaterial("rainLed", RAIN_COLOR);

    const makeStrip = (name, [y0, y1]) => {
        const pitch = (SLOT_X[1] - SLOT_X[0]) / LEDS_PER_STRIP;
        const leds = Array.from({ length: LEDS_PER_STRIP }, (_, i) => {
            const local = new Vector3(SLOT_X[0] + (i + 0.5) * pitch, (y0 + y1) / 2, -0.3);
            const led = MeshBuilder.CreateBox(`${name}${i}`, { width: 0.009, height: 0.006, depth: 0.002 }, scene);
            led.parent = cityRoot;
            led.position = Vector3.TransformCoordinates(local, shellMesh.getWorldMatrix());
            led.material = ledOff;
            led.isPickable = false;
            return led;
        });
        return leds.sort((a, b) => b.position.x - a.position.x);  // pixel 0 on the left, seen from the front
    };
    const tempStrip = makeStrip("tempLed", SLOT_Y[TEMP_SLOT]);
    const rainStrip = makeStrip("rainLed", SLOT_Y[TEMP_SLOT === "upper" ? "lower" : "upper"]);
    tempStrip.forEach(led => (led.material = tempLedMat));

    const glow = new GlowLayer("ledGlow", scene, { blurKernelSize: 24 });
    glow.intensity = 0.9;
    [...tempStrip, ...rainStrip].forEach(led => glow.addIncludedOnlyMesh(led));

    // Wind: turbine rotor (N20 motor) spins around its hub
    const rotorMesh = findNode("04_Long_Rotor_Positioned").getChildMeshes()[0];
    const hubWorld = Vector3.TransformCoordinates(ROTOR_HUB_LOCAL, rotorMesh.getWorldMatrix());
    const rotorPivot = pivotAt(rotorMesh.parent, hubWorld, "rotorPivot");
    rotorMesh.setParent(rotorPivot);

    // Wind direction: the whole turbine yaws about its tower to point where the wind blows TO
    const towerBox = boundsOf(meshesOf(findNode("01_Tower_Integrated_Shaft:1")));
    const yawPivot = new TransformNode("yawPivot", scene);
    yawPivot.parent = cityRoot;
    yawPivot.position.set((towerBox.min.x + towerBox.max.x) / 2, 0, (towerBox.min.z + towerBox.max.z) / 2);
    ["00_Turbine_Assembly:1", "N20_Nacelle_3_holes_filled:1"].forEach(name => findNode(name).setParent(yawPivot));

    // Model frame: north = back (-Z), east = the viewer's right (-X); bearing the rotor faces as modelled
    const restFacing = hubWorld.subtract(yawPivot.position);
    const restBearing = Math.atan2(-restFacing.x, -restFacing.z) * 180 / Math.PI;

    let rotorSpeed = 0;
    let rotorTarget = 0;
    let yawNow = 0;
    let yawTarget = 0;
    scene.onBeforeRenderObservable.add(() => {
        const dt = Math.min(scene.getEngine().getDeltaTime() / 1000, 0.1);
        rotorSpeed += (rotorTarget - rotorSpeed) * Math.min(1, dt * 1.5);  // spin up / down gently
        rotorPivot.rotation.x += rotorSpeed * dt;

        const turn = ((((yawTarget - yawNow) % 360) + 540) % 360) - 180;  // shortest way round
        yawNow += turn * Math.min(1, dt * 1.2);
        yawPivot.rotation.y = yawNow * Math.PI / 180;
    });

    // Sky: weather indicator (stepper) turns the current icon to the top
    const indicator = findNode("00_Weather_Indicator_Positioned v1");
    const meshOf = name => findNode(name).getChildMeshes()[0];
    const skyHub = meshOf("02_Shaft_Coupler:1").getBoundingInfo().boundingBox.centerWorld;
    const skyPivot = pivotAt(indicator, skyHub, "skyPivot");
    skyPivot.rotationQuaternion = Quaternion.Identity();

    const toIndicator = indicator.getWorldMatrix().clone().invert();
    const iconAngles = {};
    [["sunny", "04_Sunny:1"], ["cloudy", "05_Cloudy:1"], ["rainy", "06_Rainy:1"]].forEach(([key, name]) => {
        const c = Vector3.TransformCoordinates(meshOf(name).getBoundingInfo().boundingBox.centerWorld, toIndicator);
        const angle = Math.atan2(c.y - skyPivot.position.y, c.x - skyPivot.position.x);
        iconAngles[key] = Math.PI / 2 - angle;  // turn needed to bring this icon to 12 o'clock
    });
    ["02_Shaft_Coupler:1", "03_Three_Arm_Carrier:1", "04_Sunny:1", "05_Cloudy:1", "06_Rainy:1"]
        .forEach(name => findNode(name).setParent(skyPivot));

    // Rain: particles fall onto the park while it rains
    const dropTexture = new DynamicTexture("dropTexture", { width: 32, height: 32 }, scene, false);
    const dropCtx = dropTexture.getContext();
    const grad = dropCtx.createRadialGradient(16, 16, 0, 16, 16, 16);
    grad.addColorStop(0, "rgba(255,255,255,1)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    dropCtx.fillStyle = grad;
    dropCtx.fillRect(0, 0, 32, 32);
    dropTexture.hasAlpha = true;
    dropTexture.update();

    const rainTop = fullBox.size.y + 0.04;
    const rainEmitter = new Mesh("rainEmitter", scene);
    rainEmitter.parent = cityRoot;
    rainEmitter.position.y = rainTop;

    const halfW = shellBox.size.x / 2 - 0.01;
    const halfD = shellBox.size.z / 2 - 0.01;
    const fallSpeed = 0.35;
    const fallTime = (rainTop - shellBox.size.y) / fallSpeed;

    const rain = new ParticleSystem("rain", 2000, scene);
    rain.particleTexture = dropTexture;
    rain.emitter = rainEmitter;
    rain.isLocal = true;  // follow the tracked model
    rain.createBoxEmitter(new Vector3(0, -1, 0), new Vector3(0, -1, 0), new Vector3(-halfW, 0, -halfD), new Vector3(halfW, 0, halfD));
    rain.minEmitPower = fallSpeed * 0.9;
    rain.maxEmitPower = fallSpeed * 1.1;
    rain.minLifeTime = fallTime * 0.9;
    rain.maxLifeTime = fallTime;
    rain.minSize = 0.0025;
    rain.maxSize = 0.004;
    rain.minScaleY = 3;
    rain.maxScaleY = 5;
    rain.billboardMode = ParticleSystem.BILLBOARDMODE_STRETCHED;
    rain.color1 = new Color4(0.55, 0.78, 1, 0.9);
    rain.color2 = new Color4(0.35, 0.6, 1, 0.8);
    rain.colorDead = new Color4(0.35, 0.6, 1, 0);
    rain.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    rain.emitRate = 0;

    let rainVisible = true;
    const syncRain = () => (originModel.isEnabled() && rainVisible ? rain.start() : rain.stop());
    originModel.onEnabledStateChangedObservable.add(syncRain);

    // Floating panels: a transparent canvas texture on a plane that always faces the camera
    const panelMaterial = (name, texture) => {
        texture.hasAlpha = true;
        const mat = new StandardMaterial(name, scene);
        mat.diffuseTexture = texture;
        mat.emissiveColor = Color3.White();
        mat.disableLighting = true;
        mat.useAlphaFromDiffuseTexture = true;
        mat.backFaceCulling = false;
        return mat;
    };
    let current = { temp: NaN, rain: NaN, wind: NaN, windDir: NaN, sky: null };

    // Summary pill ("Sunny   16 °C") above the back (indicator) edge, behind the city
    const LABEL_W = 512;
    const LABEL_H = 128;
    const labelTexture = new DynamicTexture("labelTexture", { width: LABEL_W, height: LABEL_H }, scene, true);

    const labelAnchor = new TransformNode("labelAnchor", scene);
    labelAnchor.parent = cityRoot;
    labelAnchor.position.set(0, fullBox.size.y + 0.025, -shellBox.size.z / 2);

    // Billboards ignore the parent's rotation for their own offset, so the plane stays at the anchor's origin
    const labelPlane = MeshBuilder.CreatePlane("label", { width: 0.06, height: 0.015 }, scene);
    labelPlane.material = panelMaterial("labelMat", labelTexture);
    labelPlane.parent = labelAnchor;
    labelPlane.billboardMode = Mesh.BILLBOARDMODE_ALL;
    labelPlane.isPickable = false;

    const formatTemp = (t, digits) => (Number.isNaN(t) ? "--" : `${t.toFixed(digits)} °C`);

    function drawLabel(w) {
        const ctx = labelTexture.getContext();
        ctx.clearRect(0, 0, LABEL_W, LABEL_H);

        ctx.fillStyle = "rgba(18, 20, 23, 0.88)";
        ctx.beginPath();
        ctx.roundRect(4, 4, LABEL_W - 8, LABEL_H - 8, (LABEL_H - 8) / 2);
        ctx.fill();
        if (w.source === "demo") {
            ctx.strokeStyle = "#f5b041";  // amber outline = demo values
            ctx.lineWidth = 6;
            ctx.stroke();
        }

        ctx.font = "bold 60px system-ui, sans-serif";
        ctx.textBaseline = "middle";
        ctx.textAlign = "left";
        ctx.fillStyle = "#ffffff";
        ctx.fillText(SKY_NAMES[w.sky] ?? "--", 52, LABEL_H / 2 + 2);

        const tc = temperatureColor(w.temp);
        ctx.textAlign = "right";
        ctx.fillStyle = Number.isNaN(w.temp) ? "#ffffff" : `rgb(${150 + tc.r * 105}, 150, ${150 + tc.b * 105})`;
        ctx.fillText(formatTemp(w.temp, 0), LABEL_W - 52, LABEL_H / 2 + 2);
        labelTexture.update();
    }

    // Tappable parts: the data-driven pieces glow when tapped and explain what they show
    const parts = {
        turbine: {
            meshes: ["00_Turbine_Assembly:1", "N20_Nacelle_3_holes_filled:1"].flatMap(n => meshesOf(findNode(n))),
            title: "Wind turbine",
            stats: w => {
                const to = Math.round((w.windDir + 180) % 360);
                return [
                    [Number.isNaN(w.wind) ? "--" : `${w.wind.toFixed(0)} kph`, "Speed"],
                    [Number.isNaN(w.windDir) ? "--" : `${compassName(to)} ${to}°`, "Blowing to"]
                ];
            },
            notes: w => (Number.isNaN(w.wind) ? [] : [windLevel(w.wind)])
        },
        tempStrip: {
            meshes: tempStrip,
            title: "Temperature LEDs (strip 1)",
            value: w => formatTemp(w.temp, 1),
            notes: () => ["Air temperature", `Blue at ${TEMP_MIN} °C, red at ${TEMP_MAX} °C`]
        },
        rainStrip: {
            meshes: rainStrip,
            title: "Rain LEDs (strip 2)",
            value: w => (Number.isNaN(w.rain) ? "--" : `${w.rain.toFixed(2)} cm/h`),
            notes: w => [`Rain rate · ${rainLedCount(w.rain)} of ${LEDS_PER_STRIP} lit`, `All lit at ${RAIN_MAX} cm/h`]
        },
        indicator: {
            meshes: meshesOf(indicator),
            title: "Weather indicator",
            value: w => SKY_NAMES[w.sky] ?? "--",
            notes: () => ["Sky: sunny, cloudy or rainy", "From sunlight and rain rate"]
        }
    };

    // Invisible hit boxes a bit larger than each part, so small parts are easy to tap
    Object.entries(parts).forEach(([key, part]) => {
        const box = boundsOf(part.meshes);
        const hit = MeshBuilder.CreateBox(`${key}Hit`, {
            width: box.size.x + 0.016,
            height: box.size.y + 0.008,  // the two strips are only 14 mm apart
            depth: box.size.z + 0.016
        }, scene);
        hit.parent = cityRoot;
        hit.position = box.min.add(box.max).scale(0.5);
        hit.isVisible = false;
        hit.metadata = { part: key };
        if (key === "turbine") hit.setParent(yawPivot);  // turns with the turbine
        part.hit = hit;
        part.reach = Math.max(box.size.x, box.size.z) / 2;
    });

    // Tapped part glows through the LED glow layer (AR-safe: no stencil or extra clears over the camera feed)
    const SELECT_GLOW = new Color3(0.3, 1, 0.5);
    const selectedMeshes = new Set();
    let pulse = 1;
    Object.values(parts).forEach(part => part.meshes.forEach(m => glow.addIncludedOnlyMesh(m)));
    glow.customEmissiveColorSelector = (mesh, subMesh, material, result) => {
        const c = selectedMeshes.has(mesh) ? SELECT_GLOW.scale(pulse) : material.emissiveColor ?? Color3.Black();
        result.set(c.r, c.g, c.b, 1);
    };

    // Info card for the tapped part, kept beside it on the viewer's right
    const INFO_W = 512;
    const INFO_H = 272;
    const INFO_SIZE = 0.07;
    const infoTexture = new DynamicTexture("infoTexture", { width: INFO_W, height: INFO_H }, scene, true);
    const infoPlane = MeshBuilder.CreatePlane("info", { width: INFO_SIZE, height: INFO_SIZE * INFO_H / INFO_W }, scene);
    infoPlane.material = panelMaterial("infoMat", infoTexture);
    infoPlane.billboardMode = Mesh.BILLBOARDMODE_ALL;
    infoPlane.isPickable = false;
    infoPlane.material.depthFunction = Constants.ALWAYS;  // never hidden behind the shell
    infoPlane.material.disableDepthWrite = true;
    infoPlane.setEnabled(false);

    let selected = null;

    function drawInfo() {
        if (!selected) return;
        const part = parts[selected];
        const ctx = infoTexture.getContext();
        ctx.clearRect(0, 0, INFO_W, INFO_H);

        ctx.fillStyle = "rgba(18, 20, 23, 0.9)";
        ctx.strokeStyle = "#4cd97b";
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.roundRect(4, 4, INFO_W - 8, INFO_H - 8, 30);
        ctx.fill();
        ctx.stroke();

        ctx.textAlign = "left";
        ctx.textBaseline = "alphabetic";
        ctx.fillStyle = "#4cd97b";
        ctx.font = "bold 30px system-ui, sans-serif";
        ctx.fillText(part.title, 32, 56);
        if (current.source === "demo") {
            ctx.textAlign = "right";
            ctx.fillStyle = "#f5b041";
            ctx.font = "bold 22px system-ui, sans-serif";
            ctx.fillText("DEMO", INFO_W - 32, 54);
            ctx.textAlign = "left";
        }

        let notesY = 194;
        if (part.stats) {
            // Two values side by side, each with a small caption under it
            const colW = (INFO_W - 64) / 2;
            part.stats(current).forEach(([value, caption], i) => {
                const x = 32 + i * (colW + 16);
                let size = 56;
                do ctx.font = `bold ${size--}px system-ui, sans-serif`;
                while (ctx.measureText(value).width > colW - 8 && size > 30);
                ctx.fillStyle = "#ffffff";
                ctx.fillText(value, x, 130);
                ctx.fillStyle = "rgba(255, 255, 255, 0.6)";
                ctx.font = "22px system-ui, sans-serif";
                ctx.fillText(caption, x, 164);
            });
            notesY = 222;
        } else {
            ctx.fillStyle = "#ffffff";
            ctx.font = "bold 68px system-ui, sans-serif";
            ctx.fillText(part.value(current), 32, 138);
        }

        ctx.fillStyle = "rgba(255, 255, 255, 0.72)";
        ctx.font = "26px system-ui, sans-serif";
        part.notes(current).forEach((line, i) => ctx.fillText(line, 32, notesY + i * 38));
        infoTexture.update();
    }

    function select(key) {
        selected = key && key !== selected ? key : null;  // tapping the same part again closes it
        selectedMeshes.clear();
        if (selected) parts[selected].meshes.forEach(m => selectedMeshes.add(m));
        drawInfo();
    }

    scene.onPointerObservable.add(info => {
        if (info.type !== PointerEventTypes.POINTERTAP || !originModel.isEnabled()) return;
        // pointerX is in CSS pixels; the AR canvas may render at device pixels
        const engine = scene.getEngine();
        const k = engine.getRenderWidth() * engine.getHardwareScalingLevel() / engine.getRenderingCanvasClientRect().width;
        const pick = scene.pick(scene.pointerX * k, scene.pointerY * k, m => m.metadata?.part && m.isEnabled());
        select(pick.hit ? pick.pickedMesh.metadata.part : null);
    });

    scene.onBeforeRenderObservable.add(() => {
        const show = !!selected && originModel.isEnabled();
        infoPlane.setEnabled(show);
        if (!show) return;

        pulse = 0.65 + 0.35 * Math.sin(performance.now() / 250);

        // Follow the model's tracked pose and size, offset along the camera's right
        const part = parts[selected];
        const scale = cityRoot.absoluteScaling.x;
        const centre = part.hit.getAbsolutePosition();
        const right = scene.activeCamera.getDirection(Axis.X).scaleInPlace((part.reach + INFO_SIZE / 2 + 0.008) * scale);
        const up = scene.activeCamera.getDirection(Axis.Y).scaleInPlace(0.015 * scale);
        infoPlane.position.copyFrom(centre).addInPlace(right).addInPlace(up);
        infoPlane.scaling.setAll(scale);
    });

    // Lights
    const hemisphericLight = new HemisphericLight("hemisphericLight", new Vector3(0, 1, 0), scene);
    hemisphericLight.intensity = 0.9;
    const directionalLight = new DirectionalLight("directionalLight", new Vector3(0.5, -2, 1), scene);
    directionalLight.intensity = 1.2;

    // Apply a weather reading: { temp, rain, wind, sky, source }
    const easing = new SineEase();
    easing.setEasingMode(EasingFunction.EASINGMODE_EASEINOUT);
    const last = { temp: null, sky: null };

    function showWeather(w) {
        // Temperature strip: all 7 LEDs blend blue -> red, off with no data
        if (w.temp !== last.temp && !(Number.isNaN(w.temp) && Number.isNaN(last.temp))) {
            last.temp = w.temp;
            Animation.CreateAndStartAnimation("tempStrip", tempLedMat, "emissiveColor", 60, 90,
                tempLedMat.emissiveColor.clone(), temperatureColor(w.temp), Animation.ANIMATIONLOOPMODE_CONSTANT, easing);
        }

        // Rain strip: light the first n LEDs
        const lit = rainLedCount(w.rain);
        rainStrip.forEach((led, i) => (led.material = i < lit ? rainLedMat : ledOff));

        rain.emitRate = lit ? 80 + 700 * clamp01(w.rain / RAIN_MAX) : 0;
        rotorTarget = Number.isNaN(w.wind) ? 0 : clamp01(w.wind / WIND_MAX) * ROTOR_MAX_SPEED;
        if (!Number.isNaN(w.windDir)) yawTarget = (w.windDir + 180 - BACK_BEARING_DEG) - restBearing;  // keep the last heading when unknown

        if (w.sky && w.sky !== last.sky) {
            last.sky = w.sky;
            const target = Quaternion.RotationAxis(Axis.Z, iconAngles[w.sky]);
            Animation.CreateAndStartAnimation("skyTurn", skyPivot, "rotationQuaternion", 60, 180,
                skyPivot.rotationQuaternion.clone(), target, Animation.ANIMATIONLOOPMODE_CONSTANT, easing);
        }

        current = w;
        drawLabel(w);
        drawInfo();
    }

    drawLabel(current);

    return {
        originModel,
        placeNode,
        cityRoot,
        modelHeight: fullBox.size.y,
        showWeather,
        setRainVisible(on) {
            rainVisible = on;
            syncRain();
        },
        setLabelVisible(on) {
            labelPlane.setEnabled(on);
        },
        clearSelection() {
            select(null);
        },
        resetTransform() {
            cityRoot.scaling.setAll(1);
            cityRoot.rotationQuaternion = Quaternion.Identity();
        }
    };
}
