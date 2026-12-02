// splash drops and bubbles, adapted from the lecture 1 particle system (AI-written)
class Particle {
  constructor(x, y, vx, vy, kind) {
    this.position = createVector(x, y);
    this.velocity = createVector(vx, vy);
    this.acceleration = createVector(0, 0);
    this.radius = random(2, 4);
    this.kind = kind; // "splash" or "bubble"
  }

  applyForce(_force) {
    this.acceleration.add(_force);
  }

  move() {
    this.velocity.add(this.acceleration);
    this.position.add(this.velocity);
    this.acceleration.mult(0);
  }

  display() {
    if (this.kind === "splash") {
      noStroke();
      fill(3.5, 0.25, 1, 0.9);           // white-blue droplet
    } else {
      noFill();
      stroke(3.4, 0.2, 1, 0.8);          // bubble outline
      strokeWeight(1);
    }
    circle(this.position.x, this.position.y, this.radius * 2);
  }

  // finished = splash fell back into the water, or bubble reached the surface
  isDone() {
    let surface = surfaceY(this.position.x);
    if (this.kind === "splash") return this.velocity.y > 0 && this.position.y > surface;
    return this.position.y < surface;
  }
}