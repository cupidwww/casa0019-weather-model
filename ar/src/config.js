// Data source (same broker and station as city.ino)
export const BROKER = "mqtt.cetools.org";
export const STATION_TOPIC = "UCL/N10/Allotment/WST/dvp2";
export const DEMO_TOPIC = "student/CASA0019/city-weather/demo";

// Display ranges, kept in step with city.ino
export const TEMP_MIN = -5;
export const TEMP_MAX = 30;
export const RAIN_MAX = 1.0;     // cm/h that lights the whole rain strip
export const LEDS_PER_STRIP = 7;
export const TEMP_SLOT = "upper";  // which front slot holds the temperature strip; rain uses the other

// Extra mappings for the motors that the AR twin animates
export const WIND_MAX = 40;      // kph at which the rotor reaches top speed
export const ROTOR_MAX_SPEED = 4 * Math.PI;  // rad/s
export const SUNNY_RATIO = 0.6;  // radiation / clear-sky radiation above this = sunny
export const NIGHT_RADIATION = 20;
export const BACK_BEARING_DEG = 0;  // compass bearing the model's back (indicator side) faces; 0 = map north at the back

// Placement: the A4 BreezePark sheet lies flat in front of the city/turbine side, title edge toward the model
export const MODEL_URL = "./models/city.glb";
export const TARGETS_URL = "./targets/image-targets.json";
export const TARGET_WIDTH_M = 0.21;  // printed width of the tracked area (full A4 width, middle 280 mm of the page)
export const MODEL_SCALE = 1;
export const MODEL_DISTANCE_M = 0.2375;  // sheet centre -> model centre, away from the viewer: 148.5 + 89 mm
