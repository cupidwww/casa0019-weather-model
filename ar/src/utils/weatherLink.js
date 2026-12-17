import { connectMqtt } from "./mqttClient.js";
import { compassName } from "./createContent.js";
import {
    BROKER,
    STATION_TOPIC,
    DEMO_TOPIC,
    SUNNY_RATIO,
    NIGHT_RADIATION
} from "../config.js";

// Station sub-topic -> field name
const FIELDS = {
    outTemp_C: "temp",
    rainRate_cm_per_hour: "rain",
    windSpeed_kph: "wind",
    windDir: "windDir",  // degrees the wind blows FROM
    radiation_Wpm2: "radiation",
    maxSolarRad_Wpm2: "clearSky"
};

const SKY_NAMES = { sunny: "Sunny", cloudy: "Cloudy", rainy: "Rainy" };

// Rain wins; otherwise sunny when radiation is close to the clear-sky value (night counts as cloudy)
function skyFrom(w) {
    if (w.rain > 0) return "rainy";
    if (Number.isNaN(w.radiation) || Number.isNaN(w.clearSky)) return null;
    if (w.clearSky < NIGHT_RADIATION) return "cloudy";
    return w.radiation / w.clearSky >= SUNNY_RATIO ? "sunny" : "cloudy";
}

function setStatus(id, status) {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.remove("connected", "connecting", "disconnected");
    el.classList.add(status);
    const label = el.querySelector(".mqtt-label");
    if (label) label.textContent = status[0].toUpperCase() + status.slice(1);
}

// Connects the live station + demo controls + publisher form to content.showWeather()
export function createWeatherLink(content, { subscribeNow = true } = {}) {
    const $ = id => document.getElementById(id);

    const live = { temp: NaN, rain: NaN, wind: NaN, windDir: NaN, radiation: NaN, clearSky: NaN, updated: null };
    let source = "live";
    let subscribed = false;
    let renderTimer = null;

    const station = connectMqtt(BROKER, {
        onStatus: status => {
            setStatus("station-status", status);
            $("top-status").className = `status-dot ${status}`;
        }
    });

    function readDemo() {
        const rain = Number($("demo-rain").value);
        return {
            temp: Number($("demo-temp").value),
            rain,
            wind: Number($("demo-wind").value),
            windDir: Number($("demo-dir").value),
            sky: rain > 0 ? "rainy" : $("demo-sky").value,
            source: "demo"
        };
    }

    function render() {
        const w = source === "live"
            ? { temp: live.temp, rain: live.rain, wind: live.wind, windDir: live.windDir, sky: skyFrom(live), source: "live" }
            : readDemo();
        content.showWeather(w);

        $("read-temp").textContent = Number.isNaN(w.temp) ? "--" : `${w.temp.toFixed(1)} °C`;
        $("read-rain").textContent = Number.isNaN(w.rain) ? "--" : `${w.rain.toFixed(2)} cm/h`;
        const toward = Number.isNaN(w.windDir) ? "" : ` → ${compassName(w.windDir + 180)}`;
        $("read-wind").textContent = Number.isNaN(w.wind) ? "--" : `${w.wind.toFixed(1)} kph${toward}`;
        $("read-sky").textContent = SKY_NAMES[w.sky] ?? "--";
        $("read-updated").textContent = source === "demo"
            ? "Showing demo values"
            : live.updated ? `Station update ${live.updated.toLocaleTimeString()}` : "Waiting for the weather station…";
    }

    // The station sends ~60 topics in a burst, so redraw once the burst settles
    const scheduleRender = () => {
        clearTimeout(renderTimer);
        renderTimer = setTimeout(render, 300);
    };

    function onStationMessage(topic, payload) {
        const field = FIELDS[topic.slice(STATION_TOPIC.length + 1)];
        if (!field) return;
        const value = parseFloat(payload);
        if (Number.isNaN(value)) return;
        live[field] = value;
        live.updated = new Date();
        if (source === "live") scheduleRender();
    }

    function resume() {
        if (subscribed) return;
        station.subscribe(STATION_TOPIC, onStationMessage);
        subscribed = true;
    }

    function pause() {
        if (!subscribed) return;
        station.unsubscribe(STATION_TOPIC);
        subscribed = false;
    }

    // Display toggles
    $("rain-toggle").addEventListener("change", e => content.setRainVisible(e.target.checked));
    $("label-toggle").addEventListener("change", e => content.setLabelVisible(e.target.checked));
    $("reset-transform").addEventListener("click", () => content.resetTransform());

    // Data source + demo sliders
    let publisher = null;
    let publishTimer = null;

    function publishDemo() {
        if (!publisher?.isConnected()) return;
        const { source: _, ...values } = readDemo();
        publisher.publish($("mqtt-topic").value.trim() || DEMO_TOPIC, values);
    }

    document.querySelectorAll("input[name=source]").forEach(radio =>
        radio.addEventListener("change", e => {
            source = e.target.value;
            $("demo-controls").classList.toggle("disabled", source !== "demo");
            render();
        })
    );

    const demoOutputs = {
        "demo-temp": v => `${Number(v).toFixed(1)} °C`,
        "demo-rain": v => `${Number(v).toFixed(2)} cm/h`,
        "demo-wind": v => `${v} kph`,
        "demo-dir": v => `${compassName(Number(v))} (${v}°)`
    };
    ["demo-temp", "demo-rain", "demo-wind", "demo-dir", "demo-sky"].forEach(id =>
        $(id).addEventListener("input", () => {
            if (demoOutputs[id]) $(`${id}-out`).textContent = demoOutputs[id]($(id).value);
            render();
            clearTimeout(publishTimer);
            publishTimer = setTimeout(publishDemo, 250);
        })
    );

    // Authenticated publisher, details typed by the user (never stored in the code)
    $("mqtt-broker").value = BROKER;
    $("mqtt-topic").value = DEMO_TOPIC;

    $("mqtt-connect").addEventListener("click", () => {
        publisher?.end();
        publisher = connectMqtt($("mqtt-broker").value.trim() || BROKER, {
            username: $("mqtt-user").value.trim(),
            password: $("mqtt-password").value,
            onStatus: status => setStatus("mqtt-status", status)
        });
    });
    $("mqtt-disconnect").addEventListener("click", () => {
        publisher?.end();
        publisher = null;
    });
    $("mqtt-publish").addEventListener("click", publishDemo);

    if (subscribeNow) resume();
    render();

    return { pause, resume, render };
}
