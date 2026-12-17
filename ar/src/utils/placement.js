import { Vector3, Quaternion } from "@babylonjs/core/Maths/math.vector";
import { Axis } from "@babylonjs/core/Maths/math.axis";
import { Tools } from "@babylonjs/core/Misc/tools";

import { MODEL_SCALE, MODEL_DISTANCE_M } from "../config.js";

// v4: A4 BreezePark sheet, older saves (made for the 15 cm card) are dropped
const STORAGE_KEY = "city-ar-placement-v4";

// Sliders work in the viewer's terms: x = right, y = up, z = away (toward the model)
const SLIDERS = {
    "place-side": "x",
    "place-height": "y",
    "place-toward": "z",
    "place-scale": "scale"
};

// Model front = the city/turbine side (+Z), the weather indicator is on the back
const FRONT_TURN = Quaternion.RotationAxis(Axis.Y, Math.PI);

// The card may lie flat or stand up, so its axes say nothing about "up": snap to whichever is nearest
const CARD_AXES = [Axis.X, Axis.Y, Axis.Z].flatMap(a => [a, a.scale(-1)]);
const nearestAxis = (dir, among = CARD_AXES) =>
    among.reduce((best, a) => (Vector3.Dot(a, dir) > Vector3.Dot(best, dir) ? a : best));

// Card-frame turn that gives the viewer's right, up and away; viewer and up are in card axes
export function viewTurn(viewer, up) {
    const upAxis = nearestAxis(up);
    const level = CARD_AXES.filter(a => Math.abs(Vector3.Dot(a, upAxis)) < 0.5);
    const flat = viewer.subtract(upAxis.scale(Vector3.Dot(viewer, upAxis)));
    const away = nearestAxis(flat, level).scale(-1);
    return Quaternion.RotationQuaternionFromAxis(Vector3.Cross(upAxis, away), upAxis, away);
}

// Places the city behind the card as seen from the phone, facing it, with on-device fine tuning
export function initPlacement(placeNode, getViewOnCard) {
    const $ = id => document.getElementById(id);
    const defaults = { x: 0, y: 0, z: MODEL_DISTANCE_M, turn: 0, scale: MODEL_SCALE };
    let place = { ...defaults, ...JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") };
    let base = null;  // card-frame turn to the viewer's right, up and away

    function apply() {
        if (base) {
            const turn = Quaternion.RotationAxis(Axis.Y, Tools.ToRadians(place.turn));
            placeNode.rotationQuaternion = base.multiply(FRONT_TURN).multiply(turn);

            // Offset is in the viewer's terms (right, up, away), base maps it onto the card axes
            const offset = new Vector3(place.x, place.y, place.z);
            offset.rotateByQuaternionToRef(base, placeNode.position);
            placeNode.scaling.setAll(place.scale);
        }

        Object.entries(SLIDERS).forEach(([id, key]) => ($(id).value = place[key]));
        $("place-readout").textContent =
            `away ${place.z.toFixed(3)} · right ${place.x.toFixed(3)} · up ${place.y.toFixed(3)} m · ` +
            `turn ${place.turn}° · scale ${place.scale.toFixed(2)}`;
        localStorage.setItem(STORAGE_KEY, JSON.stringify(place));
    }

    // view = { viewer, up }: phone position and world up, both in the card's local frame
    function faceViewer({ viewer, up }) {
        base = viewTurn(viewer, up);
        console.log("[AR] viewer", viewer.asArray().map(v => v.toFixed(3)), "up", up.asArray().map(v => v.toFixed(2)));
        apply();
    }

    Object.entries(SLIDERS).forEach(([id, key]) =>
        $(id).addEventListener("input", e => {
            place[key] = Number(e.target.value);
            apply();
        })
    );
    $("place-turn").addEventListener("click", () => {
        place.turn = (place.turn + 90) % 360;
        apply();
    });
    $("place-face").addEventListener("click", () => {
        const view = getViewOnCard();
        if (view) faceViewer(view);
    });
    // Demo without the printed model: stand the city on the card itself
    $("place-on-card").addEventListener("click", () => {
        place = { ...defaults, z: 0 };
        apply();
    });
    $("place-reset").addEventListener("click", () => {
        place = { ...defaults };
        apply();
    });

    $("placement-section").hidden = false;
    apply();

    return {
        isOriented: () => base !== null,
        faceViewer
    };
}
