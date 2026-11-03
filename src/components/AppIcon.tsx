import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Image, View } from 'react-native';
import type { ShortcutApp } from '@/lib/app-shortcuts';
import { loadAppIcon } from '@/services/installed-apps';

/** The phone's own icon for a package, once it has loaded. Null while loading or when unavailable. */
function useAppIconUri(pkg: string | undefined, enabled: boolean): string | null {
  const [loaded, setLoaded] = useState<{ pkg: string; uri: string } | null>(null);
  useEffect(() => {
    if (!pkg || !enabled) return;
    let alive = true;
    loadAppIcon(pkg).then((png) => {
      if (alive && png) setLoaded({ pkg, uri: `data:image/png;base64,${png}` });
    });
    return () => {
      alive = false;
    };
  }, [pkg, enabled]);
  return loaded && loaded.pkg === pkg ? loaded.uri : null;
}

/**
 * An app's glyph. Built-in apps keep their brand line icon so the row looks consistent;
 * apps picked from the installed list show the phone's own icon (a work app has no
 * line icon to borrow), falling back to a generic one until it loads.
 */
export function AppIcon({ app, size }: { app: ShortcutApp; size: number }) {
  const uri = useAppIconUri(app.pkg, !!app.custom);
  if (app.custom && uri) {
    return <Image source={{ uri }} accessibilityIgnoresInvertColors style={{ width: size, height: size, borderRadius: size * 0.22 }} />;
  }
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name={app.icon} size={size} color={app.color} />
    </View>
  );
}
