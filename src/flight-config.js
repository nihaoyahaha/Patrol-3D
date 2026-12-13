export const flightConfig = {
  invertPitch: false,
  // Angles and angular speeds are in radians and radians per second.
  turnSpeed: 2.72,
  overheadTurnSpeed: 4.18,
  pitchSpeed: 6.4,
  pitchReverseSpeed: 8.3,
  rollSpeed: 8.4,
  pitchLimit: .87,
  bankLimit: .79,
  // Response and damping are exponential rates per second.
  turnResponse: 24,
  turnReverseResponse: 52,
  turnDamping: 42,
  overheadHeadingGain: 13,
  pitchResponse: 24,
  pitchDamping: 28,
  rollResponse: 24,
  rollDamping: 29,
  turnRoll: {
    duration: .92,
    settle: .28,
    clearance: 12,
    touchThreshold: .62
  },
  wingTrail: {sampleInterval:1/60,lifetime:2.25},
  chaseCameraResponse: 28,
  cameraPitch: {
    chaseResponse: 9.5,
    cockpitResponse: 18,
    verticalFollow: .72,
    heightResponse: 12
  },
  chaseTarget: {
    range: 2350,
    yawLimit: .28,
    closeYawLimit: .59,
    pitchLimit: .19,
    lensGain: .13,
    lensResponse: 7
  },
  lockReacquireDelay: .32,
  missileAssist: {
    range: 880,
    holdRange: 1010,
    minRange: 90,
    acquireYaw: 1.13,
    holdYaw: 1.31,
    acquirePitch: .43,
    holdPitch: .52,
    response: 14,
    release: 20,
    scanInterval: .065
  },
  missileCooldown: 6,
  missileDamage: 14,
  gunDamage: .60,
  cruiseDelay: 2.45,
  routeDelay: 2.65,
  boost: {
    engage: 6.5,
    release: 4.5,
    accelerate: 2.1,
    coast: 1.65,
    turnLoss: .05
  },
  takeoff: {
    steerSpeed: 1.8,
    controlAfter: .68,
    controlHeight: 10
  },
  terrain: {
    clearance: 7.6,
    descentLookAhead: .215,
    riseLookAhead: .49,
    pullUpSpeed: 8.6,
    pullUpResponse: 36
  }
};

export const flightBoostKey = "Space";
export const flightGunKey = "KeyA";
export const flightMissileKey = "KeyS";
export const flightKeyCodes = new Set(["ArrowLeft","ArrowRight","ArrowUp","ArrowDown",flightBoostKey]);

export function readFlightKeys(keys) {
  const left=keys.has("ArrowLeft"),right=keys.has("ArrowRight"),up=keys.has("ArrowUp"),down=keys.has("ArrowDown");
  return {
    steering: left||right||up||down,
    lateral: Number(right)-Number(left),
    vertical: Number(up)-Number(down)
  };
}
