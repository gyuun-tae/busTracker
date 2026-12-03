// Native (Android / iOS): Leaflet document inside react-native-webview.
import { useEffect, useRef, type ComponentType, type Ref } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView as RNWebView, type WebViewMessageEvent } from 'react-native-webview';
import type { WebViewProps } from 'react-native-webview/lib/WebView';

type WebViewHandle = { injectJavaScript: (js: string) => void };
// react-native-webview's types declare a FunctionComponent without `ref`, but it forwards one.
const WebView = RNWebView as unknown as ComponentType<WebViewProps & { ref?: Ref<WebViewHandle> }>;

import { MAP_HTML } from './mapHtml';
import { liveMessage, parseFromMap, routeMessage, type BusMapProps, type ToMap } from './protocol';

export type { BusMapProps } from './protocol';

export default function BusMap(props: BusMapProps) {
  const ref = useRef<WebViewHandle>(null);
  const ready = useRef(false);
  const propsRef = useRef(props);
  propsRef.current = props;

  const post = (msg: ToMap) => {
    if (!ready.current) return;
    ref.current?.injectJavaScript(`window.__busmap && window.__busmap(${JSON.stringify(msg)}); true;`);
  };

  const { routeKey, stops, turnOrd, focusOrd, dark, buses, congested, selected } = props;
  useEffect(() => {
    post(routeMessage(propsRef.current));
    post(liveMessage(propsRef.current));
  }, [routeKey, stops, turnOrd, focusOrd, dark]);
  useEffect(() => {
    post(liveMessage(propsRef.current));
  }, [buses, congested, selected]);

  const onMessage = (e: WebViewMessageEvent) => {
    const msg = parseFromMap(e.nativeEvent.data);
    if (!msg) return;
    if (msg.type === 'ready') {
      ready.current = true;
      post(routeMessage(propsRef.current));
      post(liveMessage(propsRef.current));
    } else if (msg.type === 'busTap') propsRef.current.onBusPress(msg.id);
    else if (msg.type === 'mapTap') propsRef.current.onMapPress?.();
  };

  return (
    <View style={styles.fill}>
      <WebView
        ref={ref}
        style={styles.fill}
        originWhitelist={['*']}
        source={{ html: MAP_HTML, baseUrl: 'https://bustracker.local/' }}
        onMessage={onMessage}
        onLoadStart={() => {
          ready.current = false;
        }}
        javaScriptEnabled
        domStorageEnabled
        setSupportMultipleWindows={false}
        overScrollMode="never"
        bounces={false}
      />
    </View>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
