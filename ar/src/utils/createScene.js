import { Engine } from "@babylonjs/core/Engines/engine";
import { Scene } from "@babylonjs/core/scene";
import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { Vector3, Quaternion, Matrix } from "@babylonjs/core/Maths/math.vector";
import { Observable } from "@babylonjs/core/Misc/observable";

// 8th Wall looks these classes up on window.BABYLON
window.BABYLON = { Engine, Scene, FreeCamera, Vector3, Quaternion, Matrix, Observable };

export async function createScene({ canvas, imageTargets }) {
    const engine = new Engine(canvas, true);
    const scene = new Scene(engine);
    const camera = new FreeCamera("camera", Vector3.Zero(), scene);
    camera.minZ = 0.01;

    // Hand the camera to 8th Wall so it follows the phone and reports image targets
    const xrBehaviour = XR8.Babylonjs.xrCameraBehavior({
        cameraConfig: XR8.XrConfig.camera().BACK,
        allowedDevices: XR8.XrConfig.device().ANY,
        imageTargetData: imageTargets,
        scale: "absolute",  // metres, matches the GLB units
        verbose: import.meta.env.DEV
    });
    camera.addBehavior(xrBehaviour);

    engine.runRenderLoop(() => scene.render());
    const onResize = () => engine.resize();
    window.addEventListener("resize", onResize);

    return {
        engine,
        scene,
        camera,
        dispose() {
            window.removeEventListener("resize", onResize);
            scene.dispose();
            engine.dispose();
        }
    };
}
