import { Redirect, useLocalSearchParams } from 'expo-router';

/** Deep links and shortcuts still arrive at /record. Recording itself lives on home. */
export default function RecordRedirect() {
  const params = useLocalSearchParams<{ autostart?: string | string[] }>();
  const autostart = Array.isArray(params.autostart) ? params.autostart[0] : params.autostart;
  return <Redirect href={autostart === '1' ? '/home?autostart=1' : '/home'} />;
}
