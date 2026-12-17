import mqtt from "mqtt";

// One MQTT connection over WebSockets; onStatus gets "connecting" | "connected" | "disconnected"
export function connectMqtt(broker, { username, password, onStatus } = {}) {
    const secure = location.protocol === "https:";
    const authed = Boolean(username && password);
    const port = authed ? (secure ? 8091 : 8090) : (secure ? 8081 : 8080);
    const url = `${secure ? "wss" : "ws"}://${broker}:${port}`;

    const client = mqtt.connect(url, {
        username: authed ? username : undefined,
        password: authed ? password : undefined,
        keepalive: 60,
        reconnectPeriod: 3000,
        connectTimeout: 20_000,
        clean: true
    });

    // topic prefix -> callback(topic, payload)
    const listeners = new Map();

    onStatus?.("connecting");
    client.on("connect", () => {
        console.log(`[MQTT] connected to ${url}`);
        onStatus?.("connected");
    });
    client.on("reconnect", () => onStatus?.("connecting"));
    client.on("offline", () => onStatus?.("disconnected"));
    client.on("error", err => {
        console.error("[MQTT] error", err.message);
        onStatus?.("disconnected");
    });
    client.on("message", (topic, payload) => {
        listeners.forEach((callback, prefix) => {
            if (topic.startsWith(prefix)) callback(topic, payload.toString());
        });
    });

    return {
        subscribe(prefix, callback) {
            listeners.set(prefix, callback);
            client.subscribe(`${prefix}/#`, err => err && console.error("[MQTT] subscribe error", err));
        },
        unsubscribe(prefix) {
            listeners.delete(prefix);
            client.unsubscribe(`${prefix}/#`);
        },
        publish(topic, data) {
            if (!client.connected) {
                console.warn("[MQTT] not connected, nothing published");
                return false;
            }
            client.publish(topic, typeof data === "string" ? data : JSON.stringify(data));
            return true;
        },
        isConnected: () => client.connected,
        end() {
            client.end(true);
            onStatus?.("disconnected");
        }
    };
}
