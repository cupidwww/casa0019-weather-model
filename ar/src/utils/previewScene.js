import { Engine } from "@babylonjs/core/Engines/engine";
import { Scene } from "@babylonjs/core/scene";
import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";

import { createContent } from "./createContent.js";
import { createWeatherLink } from "./weatherLink.js";

// Desktop / no-AR view of the same content, for testing without a phone or image target
export async function startPreview() {
    const canvas = document.getElementById("renderCanvas");
    const engine = new Engine(canvas, true);
    const scene = new Scene(engine);
    scene.clearColor = new Color4(0.07, 0.08, 0.09, 1);

    const content = await createContent(scene);

    // No image target here: the model simply stands on a table at the origin
    content.originModel.setEnabled(true);

    const table = MeshBuilder.CreateDisc("table", { radius: 0.3, tessellation: 64 }, scene);
    table.rotation.x = Math.PI / 2;
    table.position.y = -0.001;
    const tableMat = new StandardMaterial("tableMat", scene);
    tableMat.diffuseColor = new Color3(0.16, 0.17, 0.19);
    tableMat.specularColor = Color3.Black();
    table.material = tableMat;

    const camera = new ArcRotateCamera("previewCamera", Math.PI / 3, Math.PI / 2.8, 0.65,
        new Vector3(0, content.modelHeight * 0.55, 0), scene);
    camera.minZ = 0.005;
    camera.lowerRadiusLimit = 0.2;
    camera.upperRadiusLimit = 2;
    camera.wheelDeltaPercentage = 0.02;
    camera.pinchDeltaPercentage = 0.01;
    camera.panningSensibility = 4000;
    camera.radius *= Math.max(1, 0.8 / engine.getAspectRatio(camera));  // back off on portrait phones
    camera.attachControl(canvas, true);

    const weather = createWeatherLink(content);

    engine.runRenderLoop(() => scene.render());
    window.addEventListener("resize", () => engine.resize());

    return { engine, scene, content, weather };
}
