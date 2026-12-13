import { useEffect, useState } from 'react';

export interface OverlayState {
  visible: boolean;
  clickThrough: boolean;
  opacity: number;
  layout: 'h' | 'v';
  expanded: boolean;
  keys: { toggle: string; through: string };
  keysOk: { toggle: boolean; through: boolean };
}

export interface DesktopBridge {
  overlay?: {
    state: () => Promise<OverlayState>;
    show: (show?: boolean) => Promise<OverlayState>;
    clickThrough: (on?: boolean) => Promise<OverlayState>;
    opacity: (v: number) => Promise<OverlayState>;
    layout: (l: 'h' | 'v') => Promise<OverlayState>;
    expand: (on?: boolean) => Promise<OverlayState>;
    onState: (cb: (s: OverlayState) => void) => () => void;
  };
  focusMain?: (hash?: string) => Promise<boolean>;
  copy?: (text: string) => Promise<boolean>;
  update?: {
    state: () => Promise<UpdateState>;
    check: () => Promise<UpdateState>;
    install: () => Promise<boolean>;
    onState: (cb: (s: UpdateState) => void) => () => void;
  };
}

export interface UpdateState {
  status: 'idle' | 'checking' | 'latest' | 'downloading' | 'ready' | 'error';
  version: string;
  percent: number;
  error: string;
  current: string;
}

export const desktop: DesktopBridge | undefined = (window as unknown as { tftDesktop?: DesktopBridge }).tftDesktop;

export function useOverlayState(): OverlayState | null {
  const [s, setS] = useState<OverlayState | null>(null);
  useEffect(() => {
    const o = desktop?.overlay;
    if (!o) return;
    o.state().then(setS);
    return o.onState(setS);
  }, []);
  return s;
}

export function useUpdateState(): UpdateState | null {
  const [s, setS] = useState<UpdateState | null>(null);
  useEffect(() => {
    const u = desktop?.update;
    if (!u) return;
    u.state().then(setS);
    return u.onState(setS);
  }, []);
  return s;
}

export const OVERLAY_COMP_KEY = 'tft-toolkit:overlay-comp';

export const DOWNLOAD_URL = 'https://github.com/tft-toolkit/tft-toolkit.github.io/releases/latest';
export const SITE_URL = 'https://tft-toolkit.github.io/';

export function shareUrl(route: string): string {
  const web = /^https?:$/.test(location.protocol) && !desktop;
  return `${web ? location.origin + location.pathname : SITE_URL}#${route}`;
}
