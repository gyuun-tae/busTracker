import { ScrollViewStyleReset, useServerDocumentContext } from 'expo-router/html';
import type { PropsWithChildren } from 'react';

// Web-only root document (static export). Makes the app installable on iPhone via
// Safari → 공유 → "홈 화면에 추가" and launch standalone.
// SDK 58: headNodes / bodyNodes carry the injected CSS + JS bundles and must be rendered.
export default function Root({ children }: PropsWithChildren) {
  const { htmlAttributes, bodyAttributes, headNodes, bodyNodes } = useServerDocumentContext();
  return (
    <html lang="ko" {...htmlAttributes}>
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no, viewport-fit=cover" />
        <title>busTracker</title>
        <meta name="description" content="광주 시내버스 빠름·정시·늦음 추적" />
        <meta name="theme-color" content="#2563EB" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        {/* black-translucent: the app covers the whole screen and the safe-area insets are exact.
            With "default", iOS home-screen apps report the screen taller than what is visible (by about the
            status bar height), so the bottom of the app ran off-screen. */}
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <meta name="apple-mobile-web-app-title" content="busTracker" />
        <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
        <link rel="manifest" href="/manifest.json" />
        <ScrollViewStyleReset />
        <style dangerouslySetInnerHTML={{ __html: css }} />
        {headNodes}
      </head>
      <body {...bodyAttributes}>
        {children}
        {bodyNodes}
      </body>
    </html>
  );
}

// The header and tab bar already pad themselves by env(safe-area-inset-*) (react-native-safe-area-context).
// The strip below paints the area under the iPhone status bar so its white clock/battery stay readable;
// its height is 0 everywhere except an installed iPhone app.
const css = `
html, body, #root { height: 100%; }
body { background-color: #F3F4F6; overscroll-behavior: none; }
body::before {
  content: ''; position: fixed; top: 0; left: 0; right: 0; height: env(safe-area-inset-top, 0px);
  background: #2563EB; z-index: 2147483647; pointer-events: none;
}
@media (prefers-color-scheme: dark) {
  body { background-color: #0B0F17; }
  body::before { background: #161B26; }
}
`;
