let waterLevel = 250;
let buoy; // my boy buoy added
let gravity; // God stay keeping my boy down
let density = 1.2; // we bringing my boy back up (how much the water pushes back)
let dragAmount = 0.1; // when my boy moving too fast they always throw more at him (drag faster object moves through the water the harder it becomes) — was 0.3, too harsh after testing
let waveHeight = 10; // its never a smooth road to achievement
let ceilingY = 0; // the glass ceiling: an invisible limit on how high he's "allowed" to go
let dragging = false; //when we help they cant throw stuff at him (negates drag while clicking)
let arrowsBox; // to reveal how Buoy is getting affected
let particles = []; // splash drops and bubbles (AI-written part)
let wasAbove = true; // was he above the water last frame? (for the splash)

// UI elements so we can help my boy out
let densitySlider, waveSlider, dragSlider; // didnt know you could call all in one line
let densityLabel, waveLabel, dragLabel;

function setup() {
  let canvas = createCanvas(600, 460);
  canvas.parent("sketch-window"); // put my boy's world inside the window on the doc page
  colorMode(HSB, TWO_PI, 1, 1, 1); // setting color scheme of full canvas, hue 0–2π, sat/bright/alpha 0–1
  buoy = new Buoy(width / 2, 120); // create my boy buoy up in the sky
  gravity = createVector(0, 0.3);  // 0 sideways, 0.3 down

  // Our UI controls to help the boy out
  // createSlider(min, max, starting value, step)
  // .parent() puts each label + slider in its own box under the window (instead of .position)
  densityLabel = createDiv();
  densityLabel.parent("c-density");
  densitySlider = createSlider(0.6, 2.5, density, 0.01);
  densitySlider.parent("c-density");

  waveLabel = createDiv();
  waveLabel.parent("c-wave");
  waveSlider = createSlider(0, 30, waveHeight, 1);
  waveSlider.parent("c-wave");

  dragLabel = createDiv();
  dragLabel.parent("c-drag");
  dragSlider = createSlider(0, 0.15, dragAmount, 0.01);
  dragSlider.parent("c-drag");

  arrowsBox = createCheckbox(" Show force arrows", true);
  arrowsBox.parent("c-arrows");
}

function draw() {
  background(3.6, 0.3, 0.97); // sky-lighter blue

  // read the UI every frame so changes apply right away
  density = densitySlider.value();
  waveHeight = waveSlider.value();
  dragAmount = dragSlider.value();

  // Display the UI slider labels
  densityLabel.html("Water push: " + density.toFixed(2));
  waveLabel.html("Wave height: " + waveHeight + " px");
  dragLabel.html("Water drag: " + dragAmount.toFixed(2));

  // forces start at zero out here so the arrows can see them later
  let buoyancy = createVector(0, 0);
  let drag = createVector(0, 0);
  let wavePush = createVector(0, 0);

  if (dragging) {
    buoy.position.set(mouseX, mouseY);
    buoy.velocity.set(mouseX - pmouseX, mouseY - pmouseY);
    buoy.velocity.limit(15); // no super speed throws
  } else {
    let sub = buoy.submerged();
    buoyancy = createVector(0, -0.6 * density * sub); // negative y = going up
    drag = buoy.velocity.copy().mult(-(0.01 + dragAmount * sub));

    let x = buoy.position.x;
    let slope = (surfaceY(x + 5) - surfaceY(x - 5)) / 10;
    wavePush = createVector(-slope * 0.2 * sub, 0);

    // making sure their laws are executed not just talked about to keep my boy down
    buoy.applyForce(gravity);
    buoy.applyForce(buoyancy);
    buoy.applyForce(drag);
    buoy.applyForce(wavePush);
    buoy.move();
  }

  buoy.bounce();

  // ---- splash and bubbles (AI-written part) ----
  // splash: he was above the water last frame, now he's in, and falling fast
  let bottomAbove = buoy.position.y + buoy.radius < surfaceY(buoy.position.x);
  if (wasAbove && !bottomAbove && buoy.velocity.y > 2.5) {
    for (let i = 0; i < 18; i++) {
      particles.push(new Particle(buoy.position.x + random(-25, 25), surfaceY(buoy.position.x),
                                  random(-3, 3), random(-7, -2), "splash"));
    }
  }
  wasAbove = bottomAbove;

  // bubbles: fully underwater and moving
  if (buoy.submerged() >= 1 && buoy.velocity.mag() > 1.5 && random() < 0.5) {
    particles.push(new Particle(buoy.position.x + random(-20, 20), buoy.position.y + random(-10, 20),
                                random(-0.5, 0.5), random(-1, 0), "bubble"));
  }

  // drawing the canvas objects
  buoy.display();
  drawWater();

  // update particles, removing finished ones (backwards loop from lecture 1)
  for (let i = particles.length - 1; i >= 0; i--) {
    let p = particles[i];
    if (p.kind === "splash") p.applyForce(gravity);
    else p.applyForce(createVector(random(-0.05, 0.05), -0.08)); // bubbles float up and wobble
    p.move();
    p.display();
    if (p.isDone()) particles.splice(i, 1);
  }

  // show the forces acting on my boy
  if (arrowsBox.checked() && !dragging) {
    let s = 80; // forces are tiny, so scale them up to see them
    drawArrow(buoy.position, p5.Vector.mult(gravity, s), "red");
    drawArrow(buoy.position, p5.Vector.mult(buoyancy, s), "limegreen");
    drawArrow(buoy.position, p5.Vector.mult(drag, s * 3), "blue");
    drawArrow(buoy.position, p5.Vector.mult(wavePush, s * 4), "gold");
    drawLegend();
  }
}

// creating rough a road to navigate for my boy (water height at any x position: a sine wave that slides over time)
function surfaceY(x) {
  return waterLevel + waveHeight * sin(x * 0.02 + frameCount * 0.05);
  //                                   ^ wave width   ^ wave speed
}

function drawWater() {
  noStroke();
  fill(3.55, 0.75, 0.7, 0.72); // transparent ocean blue
  beginShape();
  vertex(0, height);                        // bottom-left corner
  for (let x = 0; x <= width; x += 10) {
    vertex(x, surfaceY(x));                 // trace the wave across
  }
  vertex(width, height);                    // bottom-right corner
  endShape(CLOSE);
}

// arrow helper (from the p5 reference, like in lecture 2)
function drawArrow(base, vec, myColor) {
    vec = vec.copy().limit(100); // cap arrows at 100px so extremes don't stretch across the screen
  if (vec.mag() < 2) return; // skip arrows too small to see
  push();
  stroke(myColor);
  strokeWeight(3);
  fill(myColor);
  translate(base.x, base.y);       // start at the buoy
  line(0, 0, vec.x, vec.y);        // shaft
  rotate(vec.heading());           // turn to face the vector's direction
  let arrowSize = 8;
  translate(vec.mag() - arrowSize, 0);
  triangle(0, arrowSize / 2, 0, -arrowSize / 2, arrowSize, 0); // arrowhead
  pop();
}

// small color key in the bottom-left corner
function drawLegend() {
  push();
  noStroke();
  textSize(12);
  let labels = ["Gravity", "Buoyancy", "Drag", "Wave push"];
  let colors = ["red", "limegreen", "blue", "gold"];
  for (let i = 0; i < labels.length; i++) {
    fill(colors[i]);
    rect(10, height - 80 + i * 18, 12, 12);
    fill(0, 0, 1);
    text(labels[i], 28, height - 70 + i * 18);
  }
  pop();
}

// grab him only if the click lands on his body
function mousePressed() {
  let d = dist(mouseX, mouseY, buoy.position.x, buoy.position.y);
  if (d < buoy.radius * 1.3) {
    dragging = true;
    cursor('grabbing');
  }
}

// let go: forces take over from here
function mouseReleased() {
  dragging = false;
  cursor(ARROW);
}