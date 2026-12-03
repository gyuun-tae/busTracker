// Web / PWA: the same Leaflet document inside an <iframe srcDoc>.
import { createElement, useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';

import { MAP_HTML } from './mapHtml';
import { liveMessage, parseFromMap, routeMessage, type BusMapProps, type ToMap } from './protocol';

export type { BusMapProps } from './protocol';

export default function BusMap(props: BusMapProps) {
  const frame = useRef<HTMLIFrameElement | null>(null);
  const ready = useRef(false);
  const propsRef = useRef(props);
  propsRef.current = props;

  const post = (msg: ToMap) => {
    const win = frame.current?.contentWindow;
    if (!ready.current || !win) return;
    win.postMessage(JSON.stringify({ target: 'busmap', msg }), '*');
  };

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow) return;
      const msg = parseFromMap(e.data);
      if (!msg) return;
      if (msg.type === 'ready') {
        ready.current = true;
        post(routeMessage(propsRef.current));
        post(liveMessage(propsRef.current));
      } else if (msg.type === 'busTap') propsRef.current.onBusPress(msg.id);
      else if (msg.type === 'mapTap') propsRef.current.onMapPress?.();
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const { routeKey, stops, turnOrd, focusOrd, dark, buses, congested, selected } = props;
  useEffect(() => {
    post(routeMessage(propsRef.current));
    post(liveMessage(propsRef.current));
  }, [routeKey, stops, turnOrd, focusOrd, dark]);
  useEffect(() => {
    post(liveMessage(propsRef.current));
  }, [buses, congested, selected]);

  return (
    <View style={styles.fill}>
      {createElement('iframe', {
        ref: frame,
        srcDoc: MAP_HTML,
        title: '노선 지도',
        style: { border: 0, width: '100%', height: '100%', display: 'block' },
      })}
    </View>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
