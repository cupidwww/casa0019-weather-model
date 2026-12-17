import { Vector3, Quaternion } from "@babylonjs/core/Maths/math.vector";
import { Axis } from "@babylonjs/core/Maths/math.axis";
import { Tools } from "@babylonjs/core/Misc/tools";

import { createScene } from "./createScene.js";
import { createContent } from "./createContent.js";
import { createWeatherLink } from "./weatherLink.js";
import { initGestures, setGestureTarget, clearGestureTarget } from "./gestures.js";
import { initPlacement } from "./placement.js";
import { TARGET_WIDTH_M } from "../config.js";

export function createImageTargetPipeline({ imageTargets }) {
    let app = null;
    let started = false;
    let gesturesEnabled = false;

    // The first target in image-targets.json anchors the city
    const mainTarget = imageTargets[0].name;

    // 8th Wall reports the printed width as scaledWidth * scale; match it to the real size when known
    const targetScale = event => {
        if (!TARGET_WIDTH_M || !event.scaledWidth) return 1;
        return (event.scaledWidth * event.scale) / TARGET_WIDTH_M;
    };

    async function startScene() {
        const canvas = document.getElementById("renderCanvas");
        if (!canvas) throw new Error('Canvas "renderCanvas" not found');

        app = await createScene({ canvas, imageTargets });
        const { scene } = app;

        const content = await createContent(scene);
        const { originModel, cityRoot } = content;

        // Phone's up direction from the motion sensor (device axes), smoothed against hand shake
        let gravity = null;
        window.addEventListener("devicemotion", e => {
            const g = e.accelerationIncludingGravity;
            if (g?.x == null) return;
            const sample = new Vector3(g.x, g.y, g.z);
            gravity = gravity ? Vector3.Lerp(gravity, sample, 0.2) : sample;
        });
        // iOS only sends motion after a tap grants it
        window.addEventListener("touchend", () => DeviceMotionEvent.requestPermission?.().catch(() => {}), { once: true });

        // World up seen from the camera: screen axes, with z into the scene
        const upInCamera = () => {
            if (!gravity) return Axis.Y;  // no sensor: assume the phone is held upright
            const a = Tools.ToRadians(screen.orientation?.angle ?? 0);
            return new Vector3(
                gravity.x * Math.cos(a) - gravity.y * Math.sin(a),
                gravity.x * Math.sin(a) + gravity.y * Math.cos(a),
                -gravity.z
            ).normalize();
        };

        // Where the phone is and which way is up, in the card's own axes (used to stand the city up facing the viewer)
        const viewOnCard = () => {
            if (!originModel.isEnabled()) return null;
            const toCard = originModel.computeWorldMatrix(true).clone().invert();
            const viewer = Vector3.TransformCoordinates(app.camera.globalPosition, toCard);
            const upCam = upInCamera();
            const up = Vector3.TransformNormal(app.camera.getDirection(upCam), toCard).normalize();
            // iOS reports the opposite sign: the phone's top is above its bottom, and the viewer is above a flat card
            const flip = upCam.y + Vector3.Dot(up, viewer.normalizeToNew()) < 0;
            return { viewer, up: flip ? up.scale(-1) : up };
        };
        const placement = initPlacement(content.placeNode, viewOnCard);

        const setPose = event => {
            originModel.position.set(event.position.x, event.position.y, event.position.z);
            originModel.rotationQuaternion ??= new Quaternion();
            originModel.rotationQuaternion.set(event.rotation.x, event.rotation.y, event.rotation.z, event.rotation.w);
            originModel.scaling.setAll(targetScale(event));
            if (!placement.isOriented()) placement.faceViewer(viewOnCard());
        };

        // Subscribe only while the city is on screen
        const weather = createWeatherLink(content, { subscribeNow: false });

        initGestures(canvas);
        document.getElementById("gestures-toggle").addEventListener("change", e => {
            gesturesEnabled = e.target.checked;
            if (gesturesEnabled && originModel.isEnabled()) setGestureTarget(cityRoot);
            else clearGestureTarget();
        });

        scene.onXrImageFoundObservable.add(event => {
            console.log("[AR] target found:", event.name, event);
            if (event.name !== mainTarget) return;

            originModel.setEnabled(true);
            if (event.position) setPose(event);
            weather.resume();
            if (gesturesEnabled) setGestureTarget(cityRoot);
            document.getElementById("onboarding-panel").classList.add("hidden");
        });

        scene.onXrImageUpdatedObservable.add(event => {
            if (event.name !== mainTarget) return;
            setPose(event);
        });

        scene.onXrImageLostObservable.add(event => {
            console.log("[AR] target lost:", event.name);
            if (event.name !== mainTarget) return;

            originModel.setEnabled(false);
            weather.pause();
            clearGestureTarget();
            document.getElementById("onboarding-panel").classList.remove("hidden");
        });
    }

    // 8th Wall calls this once the camera pipeline is running
    async function onStart() {
        if (started) return;
        started = true;

        try {
            await startScene();
            ["onboarding-panel", "top-bar", "menu-button", "menu-panel"]
                .forEach(id => document.getElementById(id).classList.remove("hidden"));
            document.getElementById("loading").classList.add("hidden");
        } catch (error) {
            console.error("Failed to create the AR scene:", error);
            XRExtras?.RuntimeError?.showRuntimeError?.();
        }
    }

    return {
        name: "city-image-target",
        onStart
    };
}
