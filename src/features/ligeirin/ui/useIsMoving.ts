import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { getLastLocation } from '../../../core/device/location';
import { isMoving } from '../domain/movement';

const POLL_MS = 5_000;

export function useIsMoving(): boolean {
  const [moving, setMoving] = useState(false);

  useEffect(() => {
    let alive = true;
    let busy = false;

    const check = async () => {
      if (busy || AppState.currentState !== 'active') {
        return;
      }
      busy = true;
      try {
        const location = await getLastLocation();
        if (alive) {
          setMoving(isMoving(location, Date.now()));
        }
      } finally {
        busy = false;
      }
    };

    check();
    const timer = setInterval(check, POLL_MS);
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') {
        check();
      }
    });

    return () => {
      alive = false;
      clearInterval(timer);
      subscription.remove();
    };
  }, []);

  return moving;
}
