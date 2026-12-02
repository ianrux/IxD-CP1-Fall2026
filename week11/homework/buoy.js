class Buoy {
  constructor(x, y) {
    this.position = createVector(x, y);
    this.velocity = createVector(0, 0);
    this.acceleration = createVector(0, 0);
    this.radius = 30; // half the body's height, used for physics later
  }

  applyForce(_force) {
    this.acceleration.add(_force); // forces add up into acceleration
  }

  move() {
    this.velocity.add(this.acceleration); // acceleration changes velocity
    this.position.add(this.velocity);     // velocity changes position
    this.acceleration.mult(0);            // clear forces so they don't pile up forever
  }

  // how much of the buoy is underwater: 0 = all above, 1 = fully under
  submerged() {
    let bottom = this.position.y + this.radius;           // lowest point of the body
    let under = (bottom - surfaceY(this.position.x)) / (this.radius * 2); // keeping my boy touching the water even with waves (surfaceY(x) is the placement for wave dependency)
    return constrain(under, 0, 1); // keep it between 0 and 1
  }

  // keep him inside the world; the top is an invisible glass ceiling
  bounce() {
    let halfW = this.radius * 1.3;       // body is 2.6 × radius wide
    let topOfLight = this.radius + 60;   // from center up to the top of the light

    // left wall
    if (this.position.x - halfW < 0) {
      this.position.x = halfW;           // clamp back inside
      this.velocity.x *= -0.6;           // flip and lose some energy
    }
    // right wall
    if (this.position.x + halfW > width) {
      this.position.x = width - halfW;
      this.velocity.x *= -0.6;
    }
    // sea floor
    if (this.position.y + this.radius > height) {
      this.position.y = height - this.radius;
      this.velocity.y *= -0.4;
    }
    // glass ceiling: an invisible limit he can't pass
    if (this.position.y - topOfLight < ceilingY) {
      this.position.y = ceilingY + topOfLight;
      this.velocity.y *= -0.5;
    }
  }

  display() {
    let x = this.position.x;
    let y = this.position.y;
    let r = this.radius;
    let apex = createVector(x, y - r - 45); // top of the A-frame

    // A-frame tower
    stroke(0.52, 0.8, 0.95); // orange
    strokeWeight(4);
    line(x - r * 0.9, y - r * 0.6, apex.x, apex.y);
    line(x + r * 0.9, y - r * 0.6, apex.x, apex.y);

    // blinking light: on for half a second, off for half a second
    let lightOn = frameCount % 60 < 30;
    noStroke();
    fill(0.87, 0.9, lightOn ? 1 : 0.55); // yellow, dimmer when off
    circle(apex.x, apex.y - 7, 16);

    // body: a wide orange oval
    noStroke();
    fill(0.52, 0.8, 0.95);
    ellipse(x, y, r * 2.6, r * 2);
  }
}