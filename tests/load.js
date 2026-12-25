// Loads the game's plain browser scripts into Node so their logic can be tested.
const fs = require('fs');
const path = require('path');
const files = ['clock', 'random', 'terrain', 'track', 'forest', 'airport', 'steering', 'shifter', 'vehicles', 'choices', 'car', 'gearbox', 'autopilot', 'input', 'rescue', 'driver', 'swarm', 'boulders', 'traffic', 'sky', 'world', 'ocean', 'carModel', 'mirrors', 'sound', 'audio'];
for (const f of files) {
  const file = path.join(__dirname, '..', 'src', f + '.js');
  if (fs.existsSync(file)) require(file);
}
module.exports = globalThis.EndlessDrive;
