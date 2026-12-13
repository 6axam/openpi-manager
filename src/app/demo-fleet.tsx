import { Redirect } from 'expo-router';
import { useEffect, useState } from 'react';

import { useAppStore } from '../lib/store/appStore';

/** pimanager://demo-fleet — adds four simulated boards and returns home. */
export default function DemoFleet() {
  const [done, setDone] = useState(false);
  useEffect(() => {
    useAppStore.getState().addDemoFleet();
    setDone(true);
  }, []);
  return done ? <Redirect href="/" /> : null;
}
