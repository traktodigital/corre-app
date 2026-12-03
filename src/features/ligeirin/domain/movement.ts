export const MOVING_SPEED_KMH = 10;
export const MAX_READING_AGE_MS = 30_000;

const METERS_PER_SECOND_TO_KMH = 3.6;

export type SpeedReading = {
  speed: number | null;
  time: number | null;
};

export function isMoving(reading: SpeedReading | null, now: number): boolean {
  if (!reading || reading.speed === null || reading.time === null) {
    return false;
  }
  if (!Number.isFinite(reading.speed) || !Number.isFinite(reading.time)) {
    return false;
  }
  if (Math.abs(now - reading.time) > MAX_READING_AGE_MS) {
    return false;
  }
  return reading.speed * METERS_PER_SECOND_TO_KMH > MOVING_SPEED_KMH;
}
