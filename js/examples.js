/* CircuitLab — example projects (pre-wired schematics + sketches) */
(function (global) {
  'use strict';
  const AC = (global.AC = global.AC || {});

  class Builder {
    constructor(name, code) {
      this.p = { name, code: code || '', parts: [], wires: [] };
    }
    add(type, x, y, props, rot) {
      const def = AC.catalog[type];
      const part = {
        id: AC.uid('p'),
        type,
        x: Math.round(x),
        y: Math.round(y),
        rot: rot || 0,
        props: Object.assign({}, def.defaults || {}, props || {}),
      };
      this.p.parts.push(part);
      return part;
    }
    hole(type, row, col, props) {
      return this.holeAt(type, row, col, 0, props);
    }
    holeAt(type, row, col, pinIndex, props) {
      const def = AC.catalog[type];
      const hole = AC.pinWorld(this.bb, row + col);
      const pin = def.pins[pinIndex];
      return this.add(type, hole.x - pin.x, hole.y - pin.y, props);
    }
    wire(a, ap, b, bp) {
      this.p.wires.push({
        id: AC.uid('w'),
        a: { part: a.id, pin: ap },
        b: { part: b.id, pin: bp },
      });
    }
  }

  /* Nearest power-rail hole to a column. Rails have gaps at 6, 12, 18, 24. */
  const RAIL_COLS = [
    1, 2, 3, 4, 5, 7, 8, 9, 10, 11, 13, 14, 15, 16, 17, 19, 20, 21, 22, 23, 25, 26, 27, 28, 29,
  ];
  function railCol(col) {
    if (RAIL_COLS.indexOf(col) >= 0) return col;
    let best = RAIL_COLS[0];
    let bestDist = Math.abs(best - col);
    for (let i = 1; i < RAIL_COLS.length; i++) {
      const d = Math.abs(RAIL_COLS[i] - col);
      if (d < bestDist || (d === bestDist && RAIL_COLS[i] < best)) {
        best = RAIL_COLS[i];
        bestDist = d;
      }
    }
    return best;
  }

  function base(name, code) {
    const b = new Builder(name, code);
    b.uno = b.add('arduino-uno', 40, 40);
    b.bb = b.add('breadboard', 20, 520);
    /* One continuous bus per rail, so a single jumper powers each one. */
    b.wire(b.uno, '5V', b.bb, 'W1');
    b.wire(b.uno, 'GND', b.bb, 'X1');
    b.wire(b.uno, 'GND', b.bb, 'Y1');
    b.wire(b.uno, '5V', b.bb, 'Z1');
    return b;
  }

  /* resistor row a/f → LED row c/h; the LED cathode returns to the − rail. */
  function ledChain(b, opts) {
    const col = opts.col;
    const bottom = opts.side === 'bottom' || opts.row === 'h';
    const topRow = bottom ? 'f' : 'a';
    const ledRow = bottom ? 'h' : 'c';
    const rail = bottom ? 'Y' : 'X';
    const resistor = b.hole('resistor', topRow, col, { value: opts.resistor || 220 });
    const led = b.holeAt('led', ledRow, col + 4, 0, { color: opts.color || 'red' });
    b.wire(b.uno, opts.pin, resistor, '1');
    b.wire(led, 'C', b.bb, rail + railCol(col + 5));
    return { resistor, led };
  }

  const EXAMPLES = [];

  /* 1. Blink */
  EXAMPLES.push({
    id: 'blink',
    title: 'Blink',
    badge: 'Beginner',
    blurb: 'The classic first sketch. A single LED on pin 13, blinking once per second.',
    build() {
      const b = base(
        'Blink',
        `// Blink — the classic first Arduino sketch
const int ledPin = 13;

void setup() {
  pinMode(ledPin, OUTPUT);
}

void loop() {
  digitalWrite(ledPin, HIGH);   // LED on
  delay(500);
  digitalWrite(ledPin, LOW);    // LED off
  delay(500);
}`
      );
      ledChain(b, { col: 1, pin: 'D13', color: 'red' });
      return b.p;
    },
  });

  /* 2. Traffic light */
  EXAMPLES.push({
    id: 'traffic',
    title: 'Traffic Light',
    badge: 'Beginner',
    blurb: 'Three LEDs sequence like a real traffic light. Practise pinMode and timing.',
    build() {
      const b = base(
        'Traffic Light',
        `// Traffic light on pins 9, 10, 11
const int redPin    = 9;
const int yellowPin = 10;
const int greenPin  = 11;

void setup() {
  pinMode(redPin, OUTPUT);
  pinMode(yellowPin, OUTPUT);
  pinMode(greenPin, OUTPUT);
}

void loop() {
  digitalWrite(greenPin, LOW);
  digitalWrite(redPin, HIGH);
  delay(1500);

  digitalWrite(redPin, LOW);
  digitalWrite(yellowPin, HIGH);
  delay(500);

  digitalWrite(yellowPin, LOW);
  digitalWrite(greenPin, HIGH);
  delay(1500);
}`
      );
      ledChain(b, { col: 1, pin: 'D9', color: 'red' });
      ledChain(b, { col: 7, pin: 'D10', color: 'yellow' });
      ledChain(b, { col: 13, pin: 'D11', color: 'green' });
      return b.p;
    },
  });

  /* 3. Button */
  EXAMPLES.push({
    id: 'button',
    title: 'Push to Light',
    badge: 'Beginner',
    blurb: 'Read a pushbutton with INPUT_PULLUP and light an LED while it is held.',
    build() {
      const b = base(
        'Push to Light',
        `// Hold the button to light the LED
const int buttonPin = 2;
const int ledPin    = 13;

void setup() {
  pinMode(buttonPin, INPUT_PULLUP);  // active LOW
  pinMode(ledPin, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  int pressed = digitalRead(buttonPin) == LOW;

  digitalWrite(ledPin, pressed ? HIGH : LOW);
  Serial.println(pressed ? "pressed" : "released");
  delay(80);
}`
      );
      ledChain(b, { col: 1, pin: 'D13', color: 'green' });
      const btn = b.holeAt('button', 'e', 10, 0);
      b.wire(b.uno, 'D2', btn, '1');
      b.wire(btn, '3', b.bb, 'X10');
      return b.p;
    },
  });

  /* 4. Fade */
  EXAMPLES.push({
    id: 'fade',
    title: 'Fading LED',
    badge: 'Beginner',
    blurb: 'Pulse-width modulation (PWM) fades an LED smoothly up and down.',
    build() {
      const b = base(
        'Fading LED',
        `// Fade an LED using PWM (analogWrite)
const int ledPin = 9;
int brightness = 0;
int step = 5;

void setup() {
  pinMode(ledPin, OUTPUT);
}

void loop() {
  analogWrite(ledPin, brightness);
  brightness += step;

  if (brightness <= 0 || brightness >= 255) {
    step = -step;
  }
  delay(20);
}`
      );
      ledChain(b, { col: 1, pin: 'D9', color: 'blue' });
      return b.p;
    },
  });

  /* 5. Potentiometer */
  EXAMPLES.push({
    id: 'pot',
    title: 'Potentiometer Dimmer',
    badge: 'Intermediate',
    blurb: 'Read a knob with analogRead and use it to control LED brightness.',
    build() {
      const b = base(
        'Potentiometer Dimmer',
        `// Turn the knob to dim the LED
const int potPin = A0;
const int ledPin = 9;

void setup() {
  pinMode(ledPin, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  int reading = analogRead(potPin);          // 0..1023
  int pwm = map(reading, 0, 1023, 0, 255);   // 0..255
  analogWrite(ledPin, pwm);

  Serial.print("analog = ");
  Serial.print(reading);
  Serial.print("   pwm = ");
  Serial.println(pwm);
  delay(60);
}`
      );
      ledChain(b, { col: 1, pin: 'D9', color: 'yellow' });
      const pot = b.holeAt('potentiometer', 'f', 12, 0, { value: 35 });
      /* end 1 to + rail, end 3 to − rail, wiper to A0 */
      b.wire(pot, '1', b.bb, 'W11');
      b.wire(pot, '3', b.bb, 'X11');
      b.wire(pot, '2', b.uno, 'A0');
      return b.p;
    },
  });

  /* 6. Buzzer melody */
  EXAMPLES.push({
    id: 'melody',
    title: 'Buzzer Melody',
    badge: 'Beginner',
    blurb: 'Play a short tune on a piezo buzzer with tone() and an array of notes.',
    build() {
      const b = base(
        'Buzzer Melody',
        `// Play a little melody on a piezo buzzer
const int buzzerPin = 8;

int melody[]    = {262, 294, 330, 349, 392, 440, 494, 523};
int durations[] = {200, 200, 200, 200, 200, 200, 200, 400};
int noteCount = sizeof(melody) / sizeof(melody[0]);

void setup() {
  pinMode(buzzerPin, OUTPUT);
}

void loop() {
  for (int i = 0; i < noteCount; i++) {
    tone(buzzerPin, melody[i], durations[i]);
    delay(durations[i] * 1.3);
    noTone(buzzerPin);
  }
  delay(800);
}`
      );
      const buzz = b.add('buzzer', 760, 300);
      b.wire(buzz, '2', b.uno, 'D8');
      b.wire(buzz, '1', b.uno, 'GND1');
      return b.p;
    },
  });

  /* 7. Servo */
  EXAMPLES.push({
    id: 'servo',
    title: 'Servo Sweep',
    badge: 'Intermediate',
    blurb: 'Attach a Servo object and sweep its arm from 0° to 180° and back.',
    build() {
      const b = base(
        'Servo Sweep',
        `#include <Servo.h>

Servo arm;              // create a servo object
const int servoPin = 9;

void setup() {
  arm.attach(servoPin);
}

void loop() {
  for (int angle = 0; angle <= 180; angle += 3) {
    arm.write(angle);
    delay(15);
  }
  for (int angle = 180; angle >= 0; angle -= 3) {
    arm.write(angle);
    delay(15);
  }
}`
      );
      const servo = b.add('servo', 760, 380);
      b.wire(servo, 'S', b.uno, 'D9');
      b.wire(servo, 'V', b.uno, '5V');
      b.wire(servo, 'G', b.uno, 'GND1');
      return b.p;
    },
  });

  /* 8. LCD */
  EXAMPLES.push({
    id: 'lcd',
    title: 'LCD Hello World',
    badge: 'Intermediate',
    blurb: 'Wire a 16×2 character LCD in 4-bit mode and print two lines of text.',
    build() {
      const b = base(
        'LCD Hello World',
        `#include <LiquidCrystal.h>

// RS, E, D4, D5, D6, D7
LiquidCrystal lcd(12, 11, 5, 4, 3, 2);

void setup() {
  lcd.begin(16, 2);
  lcd.setCursor(0, 0);
  lcd.print("CircuitLab");
  lcd.setCursor(0, 1);
  lcd.print("Hello, Arduino!");
}

void loop() {
  // nothing to do — the display keeps its text
}`
      );
      const lcd = b.add('lcd', 760, 40);
      b.wire(lcd, 'RS', b.uno, 'D12');
      b.wire(lcd, 'E', b.uno, 'D11');
      b.wire(lcd, 'D4', b.uno, 'D5');
      b.wire(lcd, 'D5', b.uno, 'D4');
      b.wire(lcd, 'D6', b.uno, 'D3');
      b.wire(lcd, 'D7', b.uno, 'D2');
      b.wire(lcd, 'VDD', b.uno, '5V');
      b.wire(lcd, 'VSS', b.uno, 'GND');
      b.wire(lcd, 'A', b.uno, '5V');
      b.wire(lcd, 'K', b.uno, 'GND1');
      return b.p;
    },
  });

  /* 9. Night light */
  EXAMPLES.push({
    id: 'nightlight',
    title: 'Night Light',
    badge: 'Intermediate',
    blurb: 'A photoresistor senses light and the Arduino dims an LED automatically.',
    build() {
      const b = base(
        'Night Light',
        `// When it gets dark, the LED turns on
const int ldrPin = A0;
const int ledPin = 9;

void setup() {
  pinMode(ledPin, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  int light = analogRead(ldrPin);              // 0 = dark, 1023 = bright
  int brightness = map(light, 0, 1023, 255, 0); // invert
  analogWrite(ledPin, brightness);

  Serial.print("light = ");
  Serial.print(light);
  Serial.print("   led = ");
  Serial.println(brightness);
  delay(150);
}`
      );
      ledChain(b, { col: 1, pin: 'D9', color: 'white' });
      const ldr = b.holeAt('photoresistor', 'g', 12, 0, { light: 30 });
      const pulldown = b.holeAt('resistor', 'h', 15, 0, { value: 10000 });
      b.wire(ldr, '1', b.bb, 'W' + railCol(12));
      b.wire(ldr, '2', b.uno, 'A0');
      b.wire(pulldown, '2', b.bb, 'Y19');
      return b.p;
    },
  });

  /* 10. Seven segment */
  EXAMPLES.push({
    id: 'seven',
    title: '7-Segment Countdown',
    badge: 'Intermediate',
    blurb: 'Drive a seven-segment display from pins 2–8 and count 9 down to 0.',
    build() {
      const b = base(
        '7-Segment Countdown',
        `// Count 9 → 0 on a 7-segment display
const byte digits[10] = {
  //  abcdefg
  0b1111110, // 0
  0b0110000, // 1
  0b1101101, // 2
  0b1111001, // 3
  0b0110011, // 4
  0b1011011, // 5
  0b1011111, // 6
  0b1110000, // 7
  0b1111111, // 8
  0b1111011  // 9
};

void setup() {
  for (int i = 2; i <= 8; i++) {
    pinMode(i, OUTPUT);
  }
}

void loop() {
  for (int d = 9; d >= 0; d--) {
    for (int seg = 0; seg < 7; seg++) {
      // bit 6 is segment a, bit 0 is segment g
      digitalWrite(2 + seg, bitRead(digits[d], 6 - seg));
    }
    delay(700);
  }
}`
      );
      const seg = b.add('seven-segment', 760, 380);
      seg.rot = 0;
      ['a', 'b', 'c', 'd', 'e', 'f', 'g'].forEach((s, i) => {
        b.wire(seg, s, b.uno, 'D' + (2 + i));
      });
      b.wire(seg, 'com', b.uno, 'GND1');
      return b.p;
    },
  });

  /* 11. RGB */
  EXAMPLES.push({
    id: 'rgb',
    title: 'RGB Colour Mix',
    badge: 'Intermediate',
    blurb: 'Mix red, green and blue channels with three PWM pins.',
    build() {
      const b = base(
        'RGB Colour Mix',
        `// Cross-fade the RGB LED through colours
const int redPin   = 9;
const int greenPin = 10;
const int bluePin  = 11;

void setup() {
  pinMode(redPin, OUTPUT);
  pinMode(greenPin, OUTPUT);
  pinMode(bluePin, OUTPUT);
}

void loop() {
  for (int i = 0; i < 255; i += 5) {
    analogWrite(redPin, i);
    analogWrite(greenPin, 0);
    analogWrite(bluePin, 255 - i);
    delay(30);
  }
  for (int i = 0; i < 255; i += 5) {
    analogWrite(redPin, 255 - i);
    analogWrite(greenPin, i);
    analogWrite(bluePin, 0);
    delay(30);
  }
}`
      );
      const rgb = b.holeAt('rgb-led', 'g', 10, 0);
      const rr = b.holeAt('resistor', 'e', 10, 0, { value: 220 });
      const rg = b.holeAt('resistor', 'e', 11, 0, { value: 220 });
      const rb = b.holeAt('resistor', 'e', 12, 0, { value: 220 });
      b.wire(b.uno, 'D9', rr, '1');
      b.wire(rr, '2', rgb, 'R');
      b.wire(b.uno, 'D10', rg, '1');
      b.wire(rg, '2', rgb, 'G');
      b.wire(b.uno, 'D11', rb, '1');
      b.wire(rb, '2', rgb, 'B');
      b.wire(rgb, 'C', b.bb, 'Y10');
      return b.p;
    },
  });

  /* 12. Ultrasonic */
  EXAMPLES.push({
    id: 'ultrasonic',
    title: 'Parking Sensor',
    badge: 'Advanced',
    blurb: 'Measure distance with HC-SR04, then beep and light an LED when close.',
    build() {
      const b = base(
        'Parking Sensor',
        `// HC-SR04 parking sensor
const int trigPin   = 9;
const int echoPin   = 10;
const int buzzerPin = 8;
const int ledPin    = 7;

void setup() {
  pinMode(trigPin, OUTPUT);
  pinMode(echoPin, INPUT);
  pinMode(buzzerPin, OUTPUT);
  pinMode(ledPin, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  digitalWrite(trigPin, LOW);
  delayMicroseconds(2);
  digitalWrite(trigPin, HIGH);
  delayMicroseconds(10);
  digitalWrite(trigPin, LOW);

  long duration = pulseIn(echoPin, HIGH);
  int distance = duration / 58;      // cm

  Serial.print(distance);
  Serial.println(" cm");

  if (distance > 0 && distance < 25) {
    tone(buzzerPin, 1200);
    digitalWrite(ledPin, HIGH);
  } else {
    noTone(buzzerPin);
    digitalWrite(ledPin, LOW);
  }
  delay(120);
}`
      );
      const sonar = b.add('ultrasonic', 760, 60, { distance: 12 });
      b.wire(sonar, 'VCC', b.uno, '5V');
      b.wire(sonar, 'GND', b.uno, 'GND1');
      b.wire(sonar, 'TRIG', b.uno, 'D9');
      b.wire(sonar, 'ECHO', b.uno, 'D10');
      const buzz = b.add('buzzer', 760, 300);
      b.wire(buzz, '2', b.uno, 'D8');
      b.wire(buzz, '1', b.uno, 'GND1');
      ledChain(b, { col: 1, pin: 'D7', color: 'red' });
      return b.p;
    },
  });

  /* 13. Temperature */
  EXAMPLES.push({
    id: 'temp',
    title: 'Temperature Log',
    badge: 'Intermediate',
    blurb: 'Read a TMP36 sensor, convert the raw value to °C and stream it over Serial.',
    build() {
      const b = base(
        'Temperature Log',
        `// TMP36 temperature sensor
const int sensorPin = A0;

void setup() {
  Serial.begin(9600);
}

void loop() {
  int raw = analogRead(sensorPin);
  float volts = raw * (5.0 / 1023.0);
  float tempC = (volts - 0.5) * 100.0;

  Serial.print("Temperature: ");
  Serial.print(tempC);
  Serial.println(" C");
  delay(500);
}`
      );
      const tmp = b.holeAt('tmp36', 'g', 10, 0, { temp: 24 });
      b.wire(tmp, 'VCC', b.bb, 'W10');
      b.wire(tmp, 'GND', b.bb, 'Y10');
      b.wire(tmp, 'VOUT', b.uno, 'A0');
      return b.p;
    },
  });

  /* 14. Multimeter */
  EXAMPLES.push({
    id: 'meter',
    title: 'Measure with a Multimeter',
    badge: 'Beginner',
    blurb:
      'A 9 V battery, resistor and LED with a digital multimeter. Switch the dial between volts, amps and ohms.',
    build() {
      const b = new Builder(
        'Measure with a Multimeter',
        `// No sketch needed — this circuit is measured with the multimeter.
// Click the yellow dial to cycle Voltage, Current and Resistance.
void setup() {}
void loop() {}`
      );
      const bat = b.add('battery-9v', 40, 80, { voltage: 9 });
      const r = b.add('resistor', 280, 120, { value: 220 });
      const led = b.add('led', 460, 40, { color: 'red' });
      const meter = b.add('multimeter', 640, 40, { mode: 'voltage' });
      b.wire(bat, '+', r, '1');
      b.wire(r, '2', led, 'A');
      b.wire(led, 'C', bat, '-');
      b.wire(meter, 'PROBE', led, 'A');
      b.wire(meter, 'COM', bat, '-');
      return b.p;
    },
  });

  /* 15. Knight rider */
  EXAMPLES.push({
    id: 'knight',
    title: 'Knight Rider',
    badge: 'Beginner',
    blurb: 'Six LEDs chase back and forth. A great exercise with arrays and for loops.',
    build() {
      const b = base(
        'Knight Rider',
        `// Six LEDs chasing back and forth
const int ledCount = 6;
int pins[6] = {2, 3, 4, 5, 6, 7};

void setup() {
  for (int i = 0; i < ledCount; i++) {
    pinMode(pins[i], OUTPUT);
  }
}

void loop() {
  for (int i = 0; i < ledCount; i++) {
    digitalWrite(pins[i], HIGH);
    delay(90);
    digitalWrite(pins[i], LOW);
  }
  for (int i = ledCount - 1; i >= 0; i--) {
    digitalWrite(pins[i], HIGH);
    delay(90);
    digitalWrite(pins[i], LOW);
  }
}`
      );
      const pins = ['D2', 'D3', 'D4', 'D5', 'D6', 'D7'];
      const colors = ['red', 'red', 'yellow', 'green', 'blue', 'white'];
      pins.forEach((pin, i) => {
        if (i < 4) ledChain(b, { col: 1 + i * 6, pin, color: colors[i] });
        else ledChain(b, { col: 1 + (i - 4) * 6, pin, color: colors[i], side: 'bottom' });
      });
      return b.p;
    },
  });

  AC.examples = EXAMPLES;
  AC.createExample = function (id) {
    const ex = EXAMPLES.find((e) => e.id === id) || EXAMPLES[0];
    return { project: ex.build(), example: ex };
  };
})(typeof window !== 'undefined' ? window : globalThis);
