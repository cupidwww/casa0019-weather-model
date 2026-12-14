# UCL One Pool Street Weather Station Model

UCL CASA0019 Group 4

## Description

Weather data from the weather services are easy to visualise but not accurate, while the data from a weather station can be very accurate but hard to visualise because all data are just numbers.
This project builds a physical model for places around the UCL One Pool Street and uses multiple types of elements(e.g. motors, LEDs, ...) to represent the raw data from the UCL One Pool Street Weather Station.
It also contains a digital counterpart for immersive user experience of exploring the weather data.
We builds an Augmented Reality(AR) website that you can use any mobile device to explore the weather data and the model in an interactive way.

## Installation

### Physical Device (Arduino)

Clone this repository, and open in a terminal.
If you are using Arduino IDE, search and install following libraries:

- Adafruit NeoPixel
- ArduinoMqttClient

Click "Upload" after installation.

### Digital Counterpart (AR)

Go to `/ar`, and simply run:
```
npm ci && npm run dev
```

If you are testing this on a local machine, run:
```
npm ci && npm run dev:http
```

The browser might ask for permission to use the camera.
It might take a few minutes to load for the first time.
If nothing happens while loading, try refreshing the website.

## Usage

The physical device will run by itself.
After opening the AR website, it will open the camera and use it to scan the target image.
The model will appear slightly above the target image, and after it appears, different parts of the model, which represents different data sources, will be clickable.
A small data panel will pop up after you click on an element.

## Credit

Physical model construction:
- Kai Liu([github](https://github.com/terrylliukkai-spec))
- Zhebing Xia([github](https://github.com/Ice-Zhebing))

AR/Digital Counterpart:
- Jason Luo([github](https://github.com/cupidwww))
- Shuoyan Li([github](https://github.com/LeiSekjin))

## License

[LICENSE](./LICENSE)

