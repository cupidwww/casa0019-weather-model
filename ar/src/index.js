import { registerSW } from "virtual:pwa-register";
import "./style.css";
import "./menu.css";

import { loadImageTargets } from "./utils/imageTargets.js";
import { createImageTargetPipeline } from "./utils/imageTargetPipeline.js";
import { startPreview } from "./utils/previewScene.js";
import { TARGETS_URL } from "./config.js";

registerSW({ immediate: true });

const show = id => document.getElementById(id).classList.remove("hidden");

// No image target yet: explain, and point to the 3D preview instead of starting the camera
function showSetupMessage(error) {
    console.warn(error.message);
    document.getElementById("loading").classList.add("hidden");
    document.getElementById("target-preview").classList.add("missing");
    document.getElementById("onboarding-title").textContent = "Image target not set up";
    document.getElementById("onboarding-text").innerHTML =
        'Add the printed card to <code>public/targets</code> (see testing.md).<br>' +
        'Meanwhile, open the <a href="?preview">3D preview</a>.';
    show("onboarding-panel");
    show("top-bar");
}

async function startAR() {
    let imageTargets;
    try {
        imageTargets = await loadImageTargets(TARGETS_URL);
    } catch (error) {
        showSetupMessage(error);
        return;
    }

    // The onboarding card shows the first target as a hint (colour thumbnail when the CLI made one)
    const first = imageTargets[0];
    const preview = document.getElementById("target-preview");
    preview.src = first.resources?.thumbnailImage ? `./targets/${first.resources.thumbnailImage}` : first.imagePath;
    preview.onerror = () => preview.classList.add("missing");

    try {
        XR8.XrController.configure({
            imageTargetData: imageTargets,
            disableWorldTracking: true  // image tracking only, also lets desktops run it
        });

        XR8.addCameraPipelineModules([
            XR8.XrController.pipelineModule(),
            XRExtras.AlmostThere.pipelineModule(),
            XRExtras.FullWindowCanvas.pipelineModule(),
            XRExtras.Loading.pipelineModule(),
            XRExtras.RuntimeError.pipelineModule(),
            createImageTargetPipeline({ imageTargets })
        ]);

        XR8.run({
            canvas: document.getElementById("renderCanvas"),
            allowedDevices: XR8.XrConfig.device().ANY
        });
    } catch (error) {
        console.error("Failed to start AR:", error);
        XRExtras?.RuntimeError?.showRuntimeError?.();
    }
}

if (new URLSearchParams(location.search).has("preview")) {
    document.getElementById("top-title").textContent = "City Model · 3D preview";
    document.getElementById("gestures-row").style.display = "none";
    const link = document.getElementById("mode-link");
    link.textContent = "Back to AR";
    link.href = "./";

    startPreview().then(preview => {
        ["top-bar", "menu-button", "menu-panel"].forEach(show);
        document.getElementById("loading").classList.add("hidden");
        if (import.meta.env.DEV) window.cityPreview = preview;  // console access while developing
    });
} else if (window.XR8) {
    startAR();
} else {
    window.addEventListener("xrloaded", startAR, { once: true });
}
