import Hammer from "hammerjs";
import { Quaternion } from "@babylonjs/core/Maths/math.vector";
import { Axis } from "@babylonjs/core/Maths/math.axis";

let target = null;

// Two-finger pinch scales and twist spins the current target around its up axis
export function initGestures(canvas) {
    const hammer = new Hammer.Manager(canvas);
    const pinch = new Hammer.Pinch({ threshold: 0, pointers: 2 });
    const rotate = new Hammer.Rotate({ threshold: 0, pointers: 2 });
    hammer.add([pinch, rotate]);
    pinch.recognizeWith(rotate);
    rotate.recognizeWith(pinch);

    let startScale = null;
    let startQuat = null;
    let startAngle = 0;

    hammer.on("pinchstart", () => {
        if (target) startScale = target.scaling.clone();
    });
    hammer.on("pinchmove", ev => {
        if (!target || !startScale) return;
        const k = Math.min(Math.max(ev.scale, 0.2), 5);
        target.scaling = startScale.scale(k);
    });

    hammer.on("rotatestart", ev => {
        if (!target) return;
        target.rotationQuaternion ??= Quaternion.Identity();
        startQuat = target.rotationQuaternion.clone();
        startAngle = ev.rotation;
    });
    hammer.on("rotatemove", ev => {
        if (!target || !startQuat) return;
        const delta = Quaternion.RotationAxis(Axis.Y, -(ev.rotation - startAngle) * Math.PI / 180);
        target.rotationQuaternion = startQuat.multiply(delta);
    });
}

export function setGestureTarget(node) {
    target = node;
}

export function clearGestureTarget() {
    target = null;
}
